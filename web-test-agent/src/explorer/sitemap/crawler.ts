import { createHash } from 'crypto';
import type { Page } from 'playwright';
import { PageManager } from '../../executor/page-manager';
import { GuardedExecutor } from '../../safety/guarded-executor';
import { SafetyGuard } from '../../safety/safety-guard';
import { classifyElement } from '../../safety/action-classifier';
import { checkTargetUrl, LoadedOriginPolicy, loadOriginPolicy } from '../../safety/origin-policy';
import { computeStateHash } from '../state-hash';
import { classifyForm } from './classify';
import { extractPage, RawControl, RawPage } from './extract';
import { ExploreBudgets, FormInfo, PageState, SITE_MAP_VERSION, SiteMap, SkippedItem, SkipReason } from './model';
import { computeCoverage } from './planner';

// ============================================================
// Site-map crawl – web-test-agent / src/explorer/sitemap/crawler.ts
// BFS over same-origin pages (links) and in-page states (clicks on
// buttons, tabs, toggles, #hash links), next to the existing BfsExplorer
// (whose public behaviour is unchanged). Hard budgets: pages, depth,
// actions, seconds; a polite delay before every navigation and click.
// Safety:
//  - only origins the allowlist (docs/origin-allowlist.json) allows, and
//    only the start origin: other origins are recorded, never followed;
//  - robots.txt Disallow rules of the start origin are respected;
//  - every click goes through GuardedExecutor / SafetyGuard (risky controls
//    refused, cross-origin navigation blocked, read-only network unless the
//    start URL is one of the project's own sites);
//  - dangerous controls (action classifier) are skipped, never clicked;
//  - form submit controls are only clicked on the project's own sites;
//  - nothing is ever typed: forms are read, not filled.
// Every skipped link / control is recorded with the reason.
// ============================================================

export const DEFAULT_BUDGETS: ExploreBudgets = { maxPages: 10, maxDepth: 2, maxActions: 40, maxSeconds: 60, delayMs: 300 };
export const BUDGET_LIMITS: ExploreBudgets = { maxPages: 50, maxDepth: 5, maxActions: 200, maxSeconds: 300, delayMs: 5000 };

export function clampBudgets(b: Partial<ExploreBudgets> = {}): ExploreBudgets {
  const pick = (k: keyof ExploreBudgets, min: number) => {
    const v = Number(b[k] ?? DEFAULT_BUDGETS[k]);
    return Math.min(BUDGET_LIMITS[k], Math.max(min, Number.isFinite(v) ? Math.floor(v) : DEFAULT_BUDGETS[k]));
  };
  return { maxPages: pick('maxPages', 1), maxDepth: pick('maxDepth', 0), maxActions: pick('maxActions', 0), maxSeconds: pick('maxSeconds', 5), delayMs: pick('delayMs', 0) };
}

export class OriginNotAllowedError extends Error {}

export interface ExploreProgress {
  type: 'info' | 'page' | 'state' | 'skip' | 'done';
  msg: string;
  used: { pages: number; states: number; actions: number; seconds: number };
}

export interface CrawlOptions {
  budgets?: Partial<ExploreBudgets>;
  policy?: LoadedOriginPolicy;
  onProgress?: (p: ExploreProgress) => void;
  /** Fetch robots.txt of http(s) origins. Default true */
  robots?: boolean;
  headless?: boolean;
}

/** Parse robots.txt: Disallow prefixes for "User-agent: *" */
export function parseRobots(text: string): string[] {
  const out: string[] = [];
  let applies = false;
  let sawAgentLine = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = /^([a-zA-Z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      if (!sawAgentLine) applies = false;
      applies = applies || val === '*';
      sawAgentLine = true;
    } else {
      sawAgentLine = false;
      if (key === 'disallow' && applies && val) out.push(val);
    }
  }
  return out;
}

export function robotsDisallows(rules: string[], url: string): string | null {
  let p: string;
  try {
    const u = new URL(url);
    p = u.pathname + u.search;
  } catch {
    return null;
  }
  return rules.find((r) => p.startsWith(r.replace(/\*.*$/, ''))) ?? null;
}

const stripHash = (u: string) => u.split('#')[0];
const shortHash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface QueueItem {
  url: string;
  depth: number;
  /** Clicks from the loaded URL to reach this state (empty for a page) */
  path: string[];
  via: PageState['via'];
  /** Already recorded when it was found (click states) */
  stateId?: string;
}

/** Why a link is not followed, or null to follow it */
export function linkDecision(
  href: string,
  startUrl: string,
  policy: LoadedOriginPolicy,
  robots: string[]
): { reason: SkipReason; detail: string } | null {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return { reason: 'non_http_scheme', detail: 'không phải URL hợp lệ' };
  }
  if (!['http:', 'https:', 'file:'].includes(u.protocol)) return { reason: 'non_http_scheme', detail: `giao thức ${u.protocol} không được khám phá` };
  const start = new URL(startUrl);
  const decision = checkTargetUrl(href, policy);
  if (!decision.allowed) return { reason: 'not_allowed_origin', detail: `origin ${decision.origin} không có trong docs/origin-allowlist.json` };
  if (u.protocol !== start.protocol || (u.protocol !== 'file:' && u.origin !== start.origin)) {
    return { reason: 'off_origin', detail: `origin ${decision.origin} được phép nhưng khác origin bắt đầu; chỉ khám phá cùng origin` };
  }
  const rule = u.protocol === 'file:' ? null : robotsDisallows(robots, href);
  if (rule) return { reason: 'robots_disallow', detail: `robots.txt cấm "${rule}"` };
  return null;
}

export async function crawlSiteMap(startUrl: string, options: CrawlOptions = {}): Promise<SiteMap> {
  const policy = options.policy ?? loadOriginPolicy();
  const decision = checkTargetUrl(startUrl, policy);
  if (!decision.allowed) throw new OriginNotAllowedError(decision.message ?? `Origin not allowed: ${startUrl}`);
  const budgets = clampBudgets(options.budgets);
  const ownSite = decision.ownSite;
  const started = Date.now();
  const startedAt = new Date(started).toISOString();
  const guard = new SafetyGuard({
    startUrl: decision.url,
    readOnlyNetwork: !ownSite,
    maxActions: budgets.maxActions,
    maxLlmCalls: 0,
    maxDurationMs: budgets.maxSeconds * 1000,
  });

  const states: PageState[] = [];
  const forms = new Map<string, FormInfo>();
  const skipped: SkippedItem[] = [];
  const skippedKeys = new Set<string>();
  const seenStates = new Set<string>();
  const seenUrls = new Set<string>();
  const requests = { total: 0, byMethod: {} as Record<string, number>, blocked: 0, robotsTxt: 'not_applicable' as SiteMap['requests']['robotsTxt'] };
  let pages = 0;
  let actions = 0;
  let duplicateStates = 0;
  let maxDepthReached = 0;
  let stopReason: SiteMap['stopReason'] = 'frontier_exhausted';

  /** The first budget that ran out is the stop reason */
  const hit = (r: SiteMap['stopReason']) => {
    if (stopReason === 'frontier_exhausted') stopReason = r;
  };
  const used = () => ({ pages, states: states.length, actions, seconds: Math.round((Date.now() - started) / 100) / 10 });
  const progress = (type: ExploreProgress['type'], msg: string) => options.onProgress?.({ type, msg, used: used() });
  const skip = (item: SkippedItem) => {
    const key = `${item.kind}|${item.target}|${item.reason}`;
    if (skippedKeys.has(key)) return;
    skippedKeys.add(key);
    skipped.push(item);
    progress('skip', `Bỏ qua ${item.kind === 'link' ? 'liên kết' : item.kind === 'control' ? 'nút' : 'trang'} "${item.target}": ${item.detail}`);
  };
  const timeLeft = () => Date.now() - started < budgets.maxSeconds * 1000 && guard.checkTime();

  const pm = new PageManager({ headless: options.headless ?? true });
  let page: Page;
  try {
    page = await pm.launch();
    page.setDefaultTimeout(8000);
    page.on('request', (r) => {
      requests.total++;
      requests.byMethod[r.method()] = (requests.byMethod[r.method()] ?? 0) + 1;
    });
    await guard.attach(page);
    const executor = new GuardedExecutor(guard, { timeoutMs: 5000, retryCount: 1, screenshotOnFailure: false });

    // robots.txt of the start origin (one polite GET)
    let robots: string[] = [];
    const startU = new URL(decision.url);
    if ((options.robots ?? true) && (startU.protocol === 'http:' || startU.protocol === 'https:')) {
      try {
        requests.total++;
        requests.byMethod['GET'] = (requests.byMethod['GET'] ?? 0) + 1;
        const res = await page.request.get(`${startU.origin}/robots.txt`, { timeout: 8000, failOnStatusCode: false });
        if (res.ok()) {
          robots = parseRobots(await res.text());
          requests.robotsTxt = 'fetched';
        } else requests.robotsTxt = 'absent';
      } catch {
        requests.robotsTxt = 'error';
      }
    }

    const sameStart = (u: string) => {
      try {
        const x = new URL(u);
        return startU.protocol === 'file:' ? x.protocol === 'file:' : x.origin === startU.origin;
      } catch {
        return false;
      }
    };
    /** Server-side redirect to another origin? Playwright routes (and so SafetyGuard) do not see redirect hops */
    const redirectsAway = async (url: string): Promise<string | null> => {
      if (!/^https?:/.test(url)) return null;
      try {
        requests.total++;
        requests.byMethod['HEAD'] = (requests.byMethod['HEAD'] ?? 0) + 1;
        const r = await page.request.fetch(url, { method: 'HEAD', maxRedirects: 0, timeout: 15000, failOnStatusCode: false });
        const loc = r.status() >= 300 && r.status() < 400 ? r.headers()['location'] : undefined;
        if (loc) {
          const to = new URL(loc, url).href;
          if (!sameStart(to)) return to;
        }
      } catch {
        /* no answer to HEAD: the load itself will tell */
      }
      return null;
    };

    const load = async (item: QueueItem): Promise<boolean> => {
      if (budgets.delayMs) await sleep(budgets.delayMs);
      if (item.via.kind === 'link' && item.path.length === 0) {
        const away = await redirectsAway(item.url);
        if (away) {
          skip({ kind: 'link', target: item.url, reason: 'off_origin', detail: `chuyển hướng ra origin khác (${away}); không theo`, stateId: item.via.fromStateId });
          return false;
        }
      }
      try {
        // one retry: slow first loads (cold DNS / TLS) are common on real sites
        await page.goto(item.url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(async () => {
          if (!timeLeft()) throw new Error('time budget exhausted');
          progress('info', `Tải lại (lần 2): ${item.url}`);
          return page.goto(item.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        });
        await page.waitForLoadState('load', { timeout: 5000 }).catch(() => {});
        if (!sameStart(page.url())) {
          skip({ kind: 'page', target: item.url, reason: 'off_origin', detail: `trang đã chuyển sang ${page.url()}; không ghi nhận, không khám phá tiếp`, stateId: item.via.fromStateId });
          return false;
        }
      } catch (err) {
        skip({ kind: 'page', target: item.url, reason: 'navigation_error', detail: `không tải được: ${String((err as Error).message).split('\n')[0].slice(0, 140)}`, stateId: item.via.fromStateId });
        return false;
      }
      for (const sel of item.path) {
        if (!(await click(sel))) return false;
      }
      return true;
    };

    const click = async (selector: string): Promise<boolean> => {
      if (actions >= budgets.maxActions || guard.halted) return false;
      if (budgets.delayMs) await sleep(budgets.delayMs);
      actions++;
      const res = await executor.execute({ id: crypto.randomUUID(), type: 'click', target_description: selector } as any, page, 'explore');
      await page.waitForLoadState('load', { timeout: 3000 }).catch(() => {});
      await sleep(150);
      if (res.status === 'skipped') {
        skip({ kind: 'control', target: selector, reason: 'blocked_by_guard', detail: res.error_message ?? 'bị lớp an toàn chặn', stateId: null });
      }
      return res.status === 'passed';
    };

    const record = (raw: RawPage, item: QueueItem): PageState | null => {
      const stateId = computeStateHash(raw.url, raw.signature, raw.title);
      if (seenStates.has(stateId)) {
        duplicateStates++;
        return null;
      }
      seenStates.add(stateId);
      const formIds: string[] = [];
      for (const f of raw.forms) {
        const formId = shortHash(`${stripHash(raw.url)}|${f.selector}|${f.fields.map((x) => `${x.selector}:${x.type}`).join(',')}`);
        formIds.push(formId);
        if (!forms.has(formId)) {
          const base = { ...f, formId, stateId, url: raw.url };
          forms.set(formId, { ...base, classification: classifyForm(base) });
        }
      }
      const start = new URL(decision.url);
      const st: PageState = {
        stateId,
        url: raw.url,
        title: raw.title,
        depth: item.depth,
        via: item.via,
        headings: raw.headings,
        links: raw.links.map((l) => {
          let sameOrigin = false;
          let inPage = false;
          try {
            const u = new URL(l.href);
            sameOrigin = u.protocol === 'file:' ? start.protocol === 'file:' && checkTargetUrl(l.href, policy).allowed : u.origin === start.origin;
            inPage = stripHash(l.href) === stripHash(raw.url) && l.href.includes('#');
          } catch {
            /* not a URL */
          }
          return { href: l.href, text: l.text, selector: l.selector, sameOrigin, inPage };
        }),
        buttons: raw.controls.map(({ facts: _f, visible: _v, ...c }) => c),
        formIds,
        feedback: raw.feedback,
        displayed: raw.displayed,
        elementCount: raw.elementCount,
      };
      states.push(st);
      maxDepthReached = Math.max(maxDepthReached, item.depth);
      return st;
    };

    const queue: QueueItem[] = [{ url: decision.url, depth: 0, path: [], via: { kind: 'start', fromStateId: null, label: null, selector: null } }];
    seenUrls.add(stripHash(decision.url));

    while (queue.length) {
      if (!timeLeft()) {
        hit('max_seconds');
        break;
      }
      if (guard.halted) {
        hit(guard.haltReason === 'timeout' ? 'max_seconds' : guard.haltReason === 'max_actions' ? 'max_actions' : 'guard_halted');
        break;
      }
      const item = queue.shift()!;
      const isPage = item.path.length === 0 && item.via.kind !== 'click';
      if (isPage) {
        if (pages >= budgets.maxPages) {
          hit('max_pages');
          skip({ kind: 'page', target: item.url, reason: 'budget', detail: `đã đạt giới hạn ${budgets.maxPages} trang`, stateId: item.via.fromStateId });
          continue;
        }
        pages++;
      }
      if (!(await load(item))) continue;
      const raw = await extractPage(page);
      const known = item.stateId ? states.find((x) => x.stateId === item.stateId) ?? null : null;
      const st = known ?? record(raw, item);
      if (!st) {
        progress('info', `Trạng thái trùng, bỏ qua: ${raw.url}`);
        continue;
      }
      if (!known) {
        progress('page', `Trang (độ sâu ${item.depth}): ${raw.title || raw.url} – ${raw.forms.length} form, ${raw.links.length} liên kết, ${raw.controls.length} nút`);
      }

      // Links: follow same-origin pages, record everything else
      for (const l of raw.links) {
        const label = l.text || l.href;
        if (l.download) {
          skip({ kind: 'link', target: label, reason: 'download', detail: 'liên kết tải xuống', stateId: st.stateId });
          continue;
        }
        const risk = classifyElement(l.facts);
        if (risk) {
          skip({ kind: 'link', target: label, reason: 'dangerous_control', detail: `nhóm rủi ro "${risk.category}" (${risk.evidence})`, stateId: st.stateId });
          continue;
        }
        if (stripHash(l.href) === stripHash(raw.url)) continue; // same document: handled as an in-page control below
        const why = linkDecision(l.href, decision.url, policy, robots);
        if (why) {
          skip({ kind: 'link', target: l.href, reason: why.reason, detail: why.detail, stateId: st.stateId });
          continue;
        }
        const norm = stripHash(l.href);
        if (seenUrls.has(norm)) continue;
        if (item.depth + 1 > budgets.maxDepth) {
          skip({ kind: 'link', target: l.href, reason: 'depth', detail: `vượt độ sâu tối đa ${budgets.maxDepth}`, stateId: st.stateId });
          continue;
        }
        seenUrls.add(norm);
        queue.push({ url: l.href, depth: item.depth + 1, path: [], via: { kind: 'link', fromStateId: st.stateId, label: l.text || null, selector: l.selector } });
      }

      // In-page controls: buttons, tabs, toggles and #hash links of this state
      if (item.depth + 1 > budgets.maxDepth) continue;
      const hashLinks: RawControl[] = raw.links
        .filter((l) => stripHash(l.href) === stripHash(raw.url) && l.href.includes('#') && !l.download && !classifyElement(l.facts))
        .map((l) => ({ selector: l.selector, tag: 'a', type: null, label: l.text || l.href, role: null, submitsForm: false, href: l.href, facts: l.facts, visible: true }));
      for (const c of [...raw.controls, ...hashLinks]) {
        const risk = classifyElement(c.facts);
        if (risk) {
          skip({ kind: 'control', target: c.label, reason: 'dangerous_control', detail: `nhóm rủi ro "${risk.category}" (${risk.evidence}); không bấm`, stateId: st.stateId });
          continue;
        }
        if (c.submitsForm && !ownSite) {
          skip({ kind: 'control', target: c.label, reason: 'form_submit_not_own_site', detail: 'nút gửi form; chỉ bấm trên site của dự án (mạng chỉ đọc ở đây)', stateId: st.stateId });
          continue;
        }
        if (actions + item.path.length + 1 > budgets.maxActions) {
          hit('max_actions');
          skip({ kind: 'control', target: c.label, reason: 'budget', detail: `đã dùng hết ${budgets.maxActions} thao tác`, stateId: st.stateId });
          continue;
        }
        if (!timeLeft()) break;
        // Back to this state, then click the control
        if (!(await load({ ...item }))) break;
        if (!(await click(c.selector))) continue;
        if (!sameStart(page.url())) {
          skip({ kind: 'control', target: c.label, reason: 'off_origin', detail: `bấm xong trang chuyển sang ${page.url()}; không ghi nhận`, stateId: st.stateId });
          continue;
        }
        const after = await extractPage(page);
        const afterId = computeStateHash(after.url, after.signature, after.title);
        if (seenStates.has(afterId)) {
          duplicateStates++;
          continue;
        }
        const nextItem: QueueItem = { url: item.url, depth: item.depth + 1, path: [...item.path, c.selector], via: { kind: 'click', fromStateId: st.stateId, label: c.label, selector: c.selector } };
        // A click that loaded another document is a page of its own
        if (stripHash(after.url) !== stripHash(raw.url)) {
          const why = linkDecision(after.url, decision.url, policy, robots);
          if (why) {
            skip({ kind: 'control', target: c.label, reason: why.reason, detail: why.detail, stateId: st.stateId });
            continue;
          }
          if (!seenUrls.has(stripHash(after.url))) {
            seenUrls.add(stripHash(after.url));
            queue.push({ url: after.url, depth: item.depth + 1, path: [], via: { kind: 'link', fromStateId: st.stateId, label: c.label, selector: c.selector } });
          }
          continue;
        }
        const ns = record(after, nextItem);
        if (ns) {
          progress('state', `Trạng thái mới sau khi bấm "${c.label}" (độ sâu ${nextItem.depth})`);
          if (nextItem.depth < budgets.maxDepth) queue.push({ ...nextItem, stateId: ns.stateId });
        }
      }
    }
    if (guard.halted) hit(guard.haltReason === 'timeout' ? 'max_seconds' : guard.haltReason === 'max_actions' ? 'max_actions' : 'guard_halted');
  } finally {
    await pm.close().catch(() => {});
  }

  const safety = guard.report();
  requests.blocked = safety.violations.filter((v) => v.kind === 'blocked_request' || v.kind === 'blocked_navigation').length;
  const finished = Date.now();
  const formList = [...forms.values()];
  const map: SiteMap = {
    version: SITE_MAP_VERSION,
    startUrl: decision.url,
    origin: decision.origin,
    ownSite,
    readOnlyNetwork: !ownSite,
    startedAt,
    finishedAt: new Date(finished).toISOString(),
    durationMs: finished - started,
    budgets,
    used: { pages, states: states.length, actions, maxDepthReached, seconds: Math.round((finished - started) / 100) / 10 },
    stopReason,
    requests,
    states,
    forms: formList,
    skipped,
    duplicateStates,
    safety,
    coverage: computeCoverage({ states, forms: formList }),
  };
  progress('done', `Xong: ${pages} trang, ${states.length} trạng thái, ${formList.length} form, ${actions} thao tác, ${requests.total} request (${map.stopReason})`);
  return map;
}
