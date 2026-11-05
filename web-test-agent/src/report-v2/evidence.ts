import * as fs from 'fs';
import * as path from 'path';
import type { ConsoleMessage, Page, Request, Response } from 'playwright';
import { StepEvidence } from './model';

// ============================================================
// Evidence recorder – web-test-agent / src/report-v2/evidence.ts
// Watches one page while a test runs and, per step, keeps what is needed
// to explain a failure: console errors and failed network requests seen
// during the step, a short DOM snippet around the target, and a
// screenshot. Screenshots are JPEG, written under
// reports/<runId>/screenshots/, bounded by a byte cap for the whole run;
// by default they are kept for failed steps only (captureOnPass off).
// Recording never fails a test: every capture error is noted instead.
// ============================================================

export interface EvidenceOptions {
  /** Folder of this run's report (reports/<runId>) */
  reportDir: string;
  /** Screenshot of every failed step. Default true */
  captureOnFail?: boolean;
  /** Screenshot of passing steps too. Default false */
  captureOnPass?: boolean;
  /** Screenshot after the last step that ran. Default true */
  captureFinal?: boolean;
  /** Byte cap for all screenshots of the run. Default 4 MB */
  maxTotalScreenshotBytes?: number;
  /** JPEG quality 1-100. Default 60 */
  jpegQuality?: number;
  /** Characters kept of a DOM snippet. Default 800 */
  domSnippetChars?: number;
}

/** Shared by every test of a run so the byte cap spans the run */
export class EvidenceBudget {
  usedBytes = 0;
  shots = 0;
  constructor(readonly maxBytes: number) {}
}

interface Seen<T> {
  at: number;
  item: T;
}

const nowIso = () => new Date().toISOString();

export class EvidenceRecorder {
  private readonly opts: Required<EvidenceOptions>;
  private readonly consoleErrors: Array<Seen<{ text: string; at: string }>> = [];
  private readonly failedRequests: Array<Seen<{ method: string; url: string; status: number | null; failure: string; at: string }>> = [];
  private stepStart = 0;
  private stepUrlBefore: string | null = null;
  private listeners: Array<() => void> = [];

  constructor(
    private readonly page: Page,
    private readonly testKey: string,
    options: EvidenceOptions,
    private readonly budget: EvidenceBudget = new EvidenceBudget(options.maxTotalScreenshotBytes ?? 4 * 1024 * 1024)
  ) {
    this.opts = {
      captureOnFail: true,
      captureOnPass: false,
      captureFinal: true,
      maxTotalScreenshotBytes: 4 * 1024 * 1024,
      jpegQuality: 60,
      domSnippetChars: 800,
      ...options,
    };
  }

  attach(): void {
    const onConsole = (msg: ConsoleMessage) => {
      if (msg.type() === 'error') this.consoleErrors.push({ at: Date.now(), item: { text: msg.text().slice(0, 500), at: nowIso() } });
    };
    const onPageError = (err: Error) => {
      this.consoleErrors.push({ at: Date.now(), item: { text: `Uncaught: ${String(err?.message ?? err).slice(0, 500)}`, at: nowIso() } });
    };
    const onRequestFailed = (req: Request) => {
      const failure = req.failure()?.errorText ?? 'request failed';
      this.failedRequests.push({ at: Date.now(), item: { method: req.method(), url: req.url().slice(0, 300), status: null, failure, at: nowIso() } });
    };
    const onResponse = (res: Response) => {
      if (res.status() >= 400) {
        this.failedRequests.push({
          at: Date.now(),
          item: { method: res.request().method(), url: res.url().slice(0, 300), status: res.status(), failure: `HTTP ${res.status()}`, at: nowIso() },
        });
      }
    };
    this.page.on('console', onConsole);
    this.page.on('pageerror', onPageError);
    this.page.on('requestfailed', onRequestFailed);
    this.page.on('response', onResponse);
    this.listeners = [
      () => this.page.off('console', onConsole),
      () => this.page.off('pageerror', onPageError),
      () => this.page.off('requestfailed', onRequestFailed),
      () => this.page.off('response', onResponse),
    ];
  }

  detach(): void {
    for (const off of this.listeners) off();
    this.listeners = [];
  }

  beginStep(): { startedAt: string; urlBefore: string | null } {
    this.stepStart = Date.now();
    this.stepUrlBefore = this.safeUrl();
    return { startedAt: new Date(this.stepStart).toISOString(), urlBefore: this.stepUrlBefore };
  }

  /** Evidence of the step that began with beginStep(); `target` is a selector or description */
  async endStep(order: number, passed: boolean, target: string | null): Promise<{ urlAfter: string | null; evidence: StepEvidence }> {
    const since = this.stepStart;
    const consoleErrors = this.consoleErrors.filter((c) => c.at >= since).map((c) => c.item);
    const failedRequests = this.failedRequests.filter((r) => r.at >= since).map((r) => r.item);
    const want = passed ? this.opts.captureOnPass : this.opts.captureOnFail;
    const shot = want ? await this.screenshot(`${this.testKey}-step${order}`) : { file: null, skipped: passed ? 'tắt cho bước đạt' : 'tắt cho bước lỗi' };
    const domSnippet = passed ? null : await this.domSnippet(target);
    return {
      urlAfter: this.safeUrl(),
      evidence: { screenshot: shot.file, screenshotSkipped: shot.skipped, domSnippet, consoleErrors, failedRequests },
    };
  }

  async finalScreenshot(): Promise<string | null> {
    if (!this.opts.captureFinal) return null;
    return (await this.screenshot(`${this.testKey}-final`)).file;
  }

  /** All console errors / failed requests seen by this recorder */
  totals(): { consoleErrors: number; failedRequests: number } {
    return { consoleErrors: this.consoleErrors.length, failedRequests: this.failedRequests.length };
  }

  private safeUrl(): string | null {
    try {
      return this.page.url();
    } catch {
      return null;
    }
  }

  private async screenshot(name: string): Promise<{ file: string | null; skipped: string | null }> {
    if (this.budget.usedBytes >= this.budget.maxBytes) return { file: null, skipped: 'vượt giới hạn dung lượng ảnh của lượt chạy' };
    try {
      const buf = await this.page.screenshot({ type: 'jpeg', quality: this.opts.jpegQuality, timeout: 5000 });
      if (this.budget.usedBytes + buf.length > this.budget.maxBytes) return { file: null, skipped: 'vượt giới hạn dung lượng ảnh của lượt chạy' };
      const rel = `screenshots/${name.replace(/[^a-zA-Z0-9_.-]/g, '_')}.jpg`;
      fs.mkdirSync(path.join(this.opts.reportDir, 'screenshots'), { recursive: true });
      fs.writeFileSync(path.join(this.opts.reportDir, rel), buf);
      this.budget.usedBytes += buf.length;
      this.budget.shots++;
      return { file: rel, skipped: null };
    } catch (err) {
      return { file: null, skipped: `không chụp được: ${String((err as Error)?.message ?? err).split('\n')[0].slice(0, 160)}` };
    }
  }

  /** outerHTML of the target's parent (or the target), else a note; never throws */
  private async domSnippet(target: string | null): Promise<string | null> {
    const max = this.opts.domSnippetChars;
    try {
      if (target && looksLikeSelector(target)) {
        const loc = this.page.locator(target).first();
        if ((await loc.count()) > 0) {
          const html = await loc.evaluate((el) => (el.parentElement ?? el).outerHTML, undefined, { timeout: 2000 });
          return truncate(html, max);
        }
        const body = await this.page.evaluate(() => document.body?.innerText ?? '').catch(() => '');
        return `(không tìm thấy phần tử "${target}" trên trang; nội dung trang: ${truncate(body.replace(/\s+/g, ' ').trim(), 300)})`;
      }
      const html = await this.page.evaluate(() => document.activeElement?.outerHTML ?? document.body?.outerHTML ?? '');
      return truncate(html, max);
    } catch (err) {
      return `(không lấy được DOM: ${String((err as Error)?.message ?? err).split('\n')[0].slice(0, 120)})`;
    }
  }
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/** CSS / Playwright selector rather than a prose description */
export function looksLikeSelector(s: string): boolean {
  return /^[#.[]/.test(s) || /^(text=|role=|css=|xpath=|internal:|\/\/)/.test(s) || /^[a-z]+(\[|#|\.|$)/i.test(s.trim()) && !/\s/.test(s.trim());
}
