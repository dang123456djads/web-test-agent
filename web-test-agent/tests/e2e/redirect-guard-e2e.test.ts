/**
 * E2E – shared SafetyGuard closes the redirect hole (no LLM)
 * Two local HTTP servers on 127.0.0.1 with different ports = two origins:
 *   A (allowed)    /server-redirect (302), /meta-redirect, /js-redirect,
 *                  /click-redirect (same-origin link whose target 302s away)
 *   B (disallowed) /form with an input and a button
 * Playwright routes never see redirect hops, so these used to land on B
 * unchecked. Now: no field on B is ever filled or clicked, a safety event
 * is recorded, and the test is UNKNOWN with a Vietnamese reason.
 */

import * as http from 'http';
import type { AddressInfo } from 'net';
import { chromium, Browser } from 'playwright';
import { SafetyGuard } from '../../src/safety/safety-guard';
import { GuardedExecutor } from '../../src/safety/guarded-executor';
import { createRunCollector, runTestCase } from '../../src/server/runner';
import { buildReportV2, decideVerdict, EMPTY_LLM_USAGE } from '../../src/report-v2/builder';
import { TestCase } from '../../src/generator/types';

const listen = (handler: http.RequestListener) =>
  new Promise<{ server: http.Server; origin: string }>((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({ server, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }));
  });

describe('redirect guard (fixture: allowed origin redirecting to a disallowed one)', () => {
  let A: { server: http.Server; origin: string };
  let B: { server: http.Server; origin: string };
  const hitsB: string[] = [];
  let browser: Browser;

  beforeAll(async () => {
    B = await listen((req, res) => {
      hitsB.push(`${req.method} ${req.url}`);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!doctype html><title>B</title><h1>Not allowed origin</h1>
        <form method="post" action="/steal"><input id="name" name="name">
        <button id="submit" type="button" onclick="window.__clicked = true">Gửi</button></form>
        <script>document.getElementById('name').addEventListener('input', () => { window.__filled = true; });</script>`);
    });
    A = await listen((req, res) => {
      const target = `${B.origin}/form`;
      if (req.url === '/server-redirect') {
        res.writeHead(302, { Location: target });
        return res.end();
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      if (req.url === '/meta-redirect') return res.end(`<!doctype html><meta http-equiv="refresh" content="0;url=${target}"><p>meta</p>`);
      if (req.url === '/js-redirect') return res.end(`<!doctype html><p>js</p><script>location.href = ${JSON.stringify(target)};</script>`);
      if (req.url === '/click-redirect') return res.end(`<!doctype html><a id="go" href="/server-redirect">Tiếp tục</a><input id="name">`);
      return res.end('<!doctype html><p>A</p>');
    });
    browser = await chromium.launch({ headless: true });
  });

  afterAll(async () => {
    await browser.close();
    await new Promise((r) => A.server.close(r));
    await new Promise((r) => B.server.close(r));
  });

  it('server 302 (invisible to routes): the page lands on B, the guard records it once and refuses to fill or click there', async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const guard = new SafetyGuard({ startUrl: `${A.origin}/` });
    await guard.attach(page);
    const exec = new GuardedExecutor(guard, { timeoutMs: 3000, retryCount: 1, screenshotOnFailure: false });
    await page.goto(`${A.origin}/server-redirect`);
    expect(page.url()).toBe(`${B.origin}/form`); // the hole: the redirect hop was never routed

    const fill = await exec.execute({ id: 'f', type: 'fill', target_description: '#name', value: 'secret' }, page);
    const click = await exec.execute({ id: 'c', type: 'click', target_description: '#submit' }, page);
    expect(fill.status).toBe('skipped');
    expect(fill.error_message).toBe(`Blocked by safety policy: redirect left allowed origins: ${B.origin}/form`);
    expect(click.status).toBe('skipped');
    const state = await page.evaluate(() => ({
      value: (document.getElementById('name') as HTMLInputElement | null)?.value ?? null,
      filled: (window as any).__filled ?? false,
      clicked: (window as any).__clicked ?? false,
    }));
    expect(state).toEqual({ value: '', filled: false, clicked: false });
    expect(hitsB.some((h) => h.startsWith('POST'))).toBe(false);

    const v = guard.report().violations.filter((x) => /redirect left allowed origins/.test(x.detail));
    expect(v).toHaveLength(1); // recorded once, not per refused action
    expect(v[0].kind).toBe('blocked_navigation');
    expect(guard.report().usage.actions).toBe(0); // no budget spent on refused actions
    await guard.detach(page);
    await context.close();
  });

  for (const kind of ['meta-redirect', 'js-redirect']) {
    it(`${kind}: the redirect is a routable navigation, aborted before B is ever requested; nothing on B is filled or clicked`, async () => {
      const before = hitsB.length;
      const context = await browser.newContext();
      const page = await context.newPage();
      const guard = new SafetyGuard({ startUrl: `${A.origin}/` });
      await guard.attach(page);
      const exec = new GuardedExecutor(guard, { timeoutMs: 1500, retryCount: 1, screenshotOnFailure: false });
      const failed = page.waitForEvent('requestfailed', { predicate: (r) => r.url().startsWith(B.origin), timeout: 10_000 });
      await page.goto(`${A.origin}/${kind}`).catch(() => {});
      expect((await failed).failure()?.errorText).toBe('net::ERR_BLOCKED_BY_CLIENT');
      expect(page.url().startsWith(B.origin)).toBe(false);
      const fill = await exec.execute({ id: 'f', type: 'fill', target_description: '#name', value: 'secret' }, page);
      expect(fill.status).not.toBe('passed');
      expect(hitsB.length).toBe(before); // B never received a single request
      expect(guard.report().violations.some((x) => x.kind === 'blocked_navigation' && x.detail === `navigation outside allowed origins: ${B.origin}/form`)).toBe(true);
      await guard.detach(page);
      await context.close();
    });
  }

  const tc = (startUrl: string, steps: Array<[string, string, string?]>): TestCase =>
    ({
      id: `tc-${startUrl}`,
      name: `redirect ${startUrl}`,
      description: '',
      startUrl,
      steps: steps.map(([type, locator, value], i) => ({
        order: i + 1,
        action: { id: `s${i}`, type, target_description: locator, value },
        locator,
        value,
        targetDescription: locator,
      })),
      assertions: [{ type: 'url_contains', expected: '/form', description: 'đã tới form' }],
    }) as unknown as TestCase;

  it('library/generated run: start URL redirecting away -> run aborted, UNKNOWN with a Vietnamese reason, redirect-guard event', async () => {
    const collector = createRunCollector(null);
    const guard = new SafetyGuard({ startUrl: `${A.origin}/` });
    await expect(
      runTestCase('redirect-run-1', tc(`${A.origin}/server-redirect`, [['fill', '#name', 'secret'], ['click', '#submit']]), 1, 1, 'library', guard, {
        report: collector,
        resetSite: false,
      })
    ).rejects.toThrow(/redirect left allowed origins/);
    const t = collector.tests[0];
    const d = decideVerdict(t);
    expect(d.verdict).toBe('UNKNOWN');
    expect(d.failureKind).toBe('blocked_by_safety');
    expect(d.reason).toBe(
      `Test bị lớp an toàn dừng lại vì trang đã bị chuyển hướng (redirect) ra origin không được phép: ${B.origin}/form. Không kết luận được về ứng dụng.`
    );
    expect(t.steps).toHaveLength(0); // no step ran on B
    const report = buildReportV2({
      runId: 'redirect-run-1', url: `${A.origin}/server-redirect`, command: 'x', source: 'library', mode: 'library',
      startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), tests: collector.tests,
      safety: guard.report(), llm: EMPTY_LLM_USAGE, commitHash: null, browserVersion: null, readOnlyNetwork: false,
    } as any);
    expect(report.safety.events.map((e) => e.rule)).toContain('redirect-guard');
    expect(hitsB.some((h) => h.startsWith('POST'))).toBe(false);
  });

  it('a click on an allowed same-origin link that redirects away stops the test at that step (UNKNOWN), the next fill never runs', async () => {
    const collector = createRunCollector(null);
    const guard = new SafetyGuard({ startUrl: `${A.origin}/` });
    await runTestCase('redirect-run-2', tc(`${A.origin}/click-redirect`, [['click', '#go'], ['fill', '#name', 'secret'], ['click', '#submit']]), 1, 1, 'library', guard, {
      report: collector,
      resetSite: false,
    });
    const t = collector.tests[0];
    expect(t.steps.map((s) => s.outcome)).toEqual(['blocked', 'not_run', 'not_run']);
    const d = decideVerdict(t);
    expect(d.verdict).toBe('UNKNOWN');
    expect(d.reason).toContain('đã bị chuyển hướng (redirect) ra origin không được phép');
    expect(guard.report().violations.some((v) => v.kind === 'blocked_navigation' && v.detail.endsWith(`${B.origin}/form`))).toBe(true);
    expect(hitsB.some((h) => h.startsWith('POST'))).toBe(false);
  });
});
