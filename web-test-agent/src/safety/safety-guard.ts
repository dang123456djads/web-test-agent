import type { BrowserContext, Page, Route } from 'playwright';
import { getLogger } from '../logger';
import { TestAction } from '../models/schemas';
import { ALL_RISK_CATEGORIES, classifyElement, ElementFacts, RiskCategory } from './action-classifier';

// ============================================================
// Safety Guard – web-test-agent / src/safety/safety-guard.ts
// Phase 3b: limits for an agent acting on its own on a real site.
//
//  1. Budget   – max actions, max LLM calls, max wall-clock time.
//                Once exceeded the guard is HALTED and every further
//                action is refused; Agent / BfsExplorer stop cleanly.
//  2. Actions  – click / Enter / navigate are checked against the live
//                element (see action-classifier) before they run.
//  3. Network  – main-frame navigations (incl. popups) and non-GET
//                requests to origins outside the allowed set are
//                aborted; read-only mode also aborts same-origin writes.
//  4. Location – Playwright routes never see redirect hops (server 3xx,
//                meta refresh, JS location changes all land without a
//                routable request), so every main-frame navigation is
//                re-checked when it commits. A page that landed outside
//                the allowed origins is "off-origin": its requests are
//                aborted and GuardedExecutor refuses every action on it.
// ============================================================

const log = getLogger('safety-guard');

export type HaltReason = 'max_actions' | 'max_llm_calls' | 'timeout';

export interface SafetyConfig {
  /** Origin of this URL is allowed; usually the exploration start URL */
  startUrl?: string;
  /** Extra allowed origins, e.g. "https://accounts.example.com" */
  allowedOrigins?: string[];
  /** Abort main-frame navigations to other origins. Default: true */
  blockCrossOriginNavigation?: boolean;
  /** Abort non-GET/HEAD/OPTIONS requests to other origins (third-party writes). Default: true */
  blockCrossOriginWrites?: boolean;
  /** Abort every non-GET/HEAD/OPTIONS request, same origin included. Default: false (logins need POST) */
  readOnlyNetwork?: boolean;
  /** Risk categories refused on click / Enter. Default: all */
  blockedCategories?: RiskCategory[];
  /** Normalized-label patterns that are always allowed (e.g. /^remove filter$/) */
  allowLabels?: RegExp[];
  /** Default: 200 */
  maxActions?: number;
  /** Default: 50 */
  maxLlmCalls?: number;
  /** Default: 10 minutes */
  maxDurationMs?: number;
}

export type ViolationKind = 'blocked_action' | 'blocked_navigation' | 'blocked_request' | 'budget';

export interface SafetyViolation {
  kind: ViolationKind;
  detail: string;
  category?: RiskCategory;
  at: string;
}

export interface SafetyReport {
  halted: boolean;
  haltReason: HaltReason | null;
  usage: { actions: number; llmCalls: number; elapsedMs: number };
  limits: { maxActions: number; maxLlmCalls: number; maxDurationMs: number };
  violations: SafetyViolation[];
}

export interface ActionBlock {
  category?: RiskCategory;
  detail: string;
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export class SafetyGuard {
  private readonly config: Required<Omit<SafetyConfig, 'startUrl'>>;
  private readonly origins = new Set<string>();
  private readonly startedAt = Date.now();
  private readonly violations: SafetyViolation[] = [];
  private readonly routed = new Map<BrowserContext, (route: Route) => Promise<void>>();
  private readonly listeners = new Map<BrowserContext, () => void>();
  /** Pages whose main frame committed a URL outside the allowed origins -> that URL */
  private readonly offOrigin = new WeakMap<Page, string>();
  private actions = 0;
  private llmCalls = 0;
  private halt: HaltReason | null = null;

  constructor(config: SafetyConfig = {}) {
    this.config = {
      allowedOrigins: config.allowedOrigins ?? [],
      blockCrossOriginNavigation: config.blockCrossOriginNavigation ?? true,
      blockCrossOriginWrites: config.blockCrossOriginWrites ?? true,
      readOnlyNetwork: config.readOnlyNetwork ?? false,
      blockedCategories: config.blockedCategories ?? [...ALL_RISK_CATEGORIES],
      allowLabels: config.allowLabels ?? [],
      maxActions: config.maxActions ?? 200,
      maxLlmCalls: config.maxLlmCalls ?? 50,
      maxDurationMs: config.maxDurationMs ?? 10 * 60_000,
    };
    if (config.startUrl) this.allowOrigin(config.startUrl);
    for (const o of this.config.allowedOrigins) this.allowOrigin(o);
  }

  // ─── Budget ───────────────────────────────────────────────

  get halted(): boolean {
    return this.halt !== null;
  }

  get haltReason(): HaltReason | null {
    return this.halt;
  }

  /** Whether every non-GET request is aborted, same origin included */
  get readOnlyNetwork(): boolean {
    return this.config.readOnlyNetwork;
  }

  /** Check the clock; halts the guard once maxDurationMs has elapsed */
  checkTime(): boolean {
    if (!this.halt && Date.now() - this.startedAt > this.config.maxDurationMs) {
      this.stop('timeout', `wall-clock budget of ${this.config.maxDurationMs}ms exceeded`);
    }
    return !this.halt;
  }

  /** Reserve one action. false = refused (budget exhausted or halted) */
  consumeAction(): boolean {
    if (!this.checkTime()) return false;
    if (this.actions >= this.config.maxActions) {
      this.stop('max_actions', `action budget of ${this.config.maxActions} exhausted`);
      return false;
    }
    this.actions++;
    return true;
  }

  /** Reserve one LLM call. false = refused */
  consumeLlmCall(): boolean {
    if (!this.checkTime()) return false;
    if (this.llmCalls >= this.config.maxLlmCalls) {
      this.stop('max_llm_calls', `LLM call budget of ${this.config.maxLlmCalls} exhausted`);
      return false;
    }
    this.llmCalls++;
    return true;
  }

  private stop(reason: HaltReason, detail: string): void {
    if (this.halt) return;
    this.halt = reason;
    this.record({ kind: 'budget', detail });
    log.warn({ event: 'safety_halt', reason, detail }, `Safety guard halted: ${detail}`);
  }

  // ─── Origins ──────────────────────────────────────────────

  allowOrigin(url: string): void {
    const key = originKey(url);
    if (key) this.origins.add(key);
  }

  /** Whether a top-level navigation to `url` stays inside the allowed scope */
  isNavigationAllowed(url: string): boolean {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return false;
    }
    if (parsed.protocol === 'about:' || parsed.protocol === 'data:') return true;
    if (!['http:', 'https:', 'file:'].includes(parsed.protocol)) return false; // mailto:, tel:, javascript:, …
    if (!this.config.blockCrossOriginNavigation || this.origins.size === 0) return true;
    return this.isOriginAllowed(url);
  }

  /** Whether `url` belongs to an allowed origin (no scheme rules) */
  isOriginAllowed(url: string): boolean {
    const key = originKey(url);
    return key !== null && this.origins.has(key);
  }

  // ─── Action inspection ────────────────────────────────────

  /**
   * Inspect an action against the live page before it runs.
   * Returns a block (and records it) or null when allowed.
   */
  async inspect(action: TestAction, page: Page): Promise<ActionBlock | null> {
    if (action.type === 'navigate') {
      const url = action.value ?? action.target_description;
      if (!this.isNavigationAllowed(url)) {
        return this.block({ detail: `navigation outside allowed origins: ${url}` }, 'blocked_navigation');
      }
      return null;
    }

    const enterKey = action.type === 'press' && (action.value ?? 'Enter') === 'Enter';
    if (action.type !== 'click' && !enterKey) return null;

    const facts = await readElementFacts(page, action.target_description, enterKey);
    if (!facts) return null; // element not found: the executor will fail on its own

    if (facts.href && action.type === 'click' && !isActionHref(facts.href) && !this.isNavigationAllowed(absolute(facts.href, page.url()))) {
      return this.block({ detail: `link leaves allowed origins: ${facts.href}` }, 'blocked_navigation');
    }

    const match = classifyElement(facts, this.config.blockedCategories, this.config.allowLabels);
    if (match) {
      return this.block({ category: match.category, detail: `${match.category} action (${match.evidence})` }, 'blocked_action');
    }
    return null;
  }

  /**
   * Re-check where the page actually is (after redirects of any kind).
   * Returns a block when its main frame is outside the allowed origins;
   * the violation is recorded once per page and URL.
   */
  checkLocation(page: Page): ActionBlock | null {
    let url: string;
    try {
      url = page.url();
    } catch {
      return null;
    }
    if (this.isNavigationAllowed(url)) {
      this.offOrigin.delete(page);
      return null;
    }
    return this.markOffOrigin(page, url);
  }

  /** URL the page was redirected to outside the allowed origins, or null */
  offOriginUrl(page: Page): string | null {
    return this.offOrigin.get(page) ?? null;
  }

  private markOffOrigin(page: Page, url: string): ActionBlock {
    const detail = `redirect left allowed origins: ${url}`;
    if (this.offOrigin.get(page) === url) return { detail };
    this.offOrigin.set(page, url);
    return this.block({ detail }, 'blocked_navigation');
  }

  private block(b: ActionBlock, kind: ViolationKind): ActionBlock {
    this.record({ kind, detail: b.detail, category: b.category });
    log.warn({ event: 'safety_block', kind, ...b }, `Safety guard blocked: ${b.detail}`);
    return b;
  }

  private record(v: Omit<SafetyViolation, 'at'>): void {
    this.violations.push({ ...v, at: new Date().toISOString() });
  }

  // ─── Network ──────────────────────────────────────────────

  /** Install the network guard on the page's browser context (covers popups) */
  async attach(page: Page): Promise<void> {
    const context = page.context();
    if (this.routed.has(context)) return;
    if (this.origins.size === 0) this.allowOrigin(page.url());

    const handler = async (route: Route) => {
      const req = route.request();
      let mainFrameNavigation = false;
      let owner: Page | null = null;
      try {
        owner = req.frame().page();
        mainFrameNavigation = req.isNavigationRequest() && req.frame() === owner.mainFrame();
      } catch {
        mainFrameNavigation = false; // service-worker / detached-frame requests
      }
      if (mainFrameNavigation && !this.isNavigationAllowed(req.url())) {
        this.block({ detail: `navigation outside allowed origins: ${req.url()}` }, 'blocked_navigation');
        return route.abort('blockedbyclient');
      }
      // A page that was redirected off-origin loads nothing more (navigating back to an allowed URL is fine)
      if (!mainFrameNavigation && owner && this.offOrigin.has(owner)) {
        return route.abort('blockedbyclient');
      }
      if (!SAFE_METHODS.has(req.method())) {
        if (this.config.readOnlyNetwork) {
          this.block({ detail: `${req.method()} ${req.url()} (read-only network)` }, 'blocked_request');
          return route.abort('blockedbyclient');
        }
        if (this.config.blockCrossOriginWrites && !this.isOriginAllowed(req.url())) {
          this.block({ detail: `${req.method()} ${req.url()} (write to another origin)` }, 'blocked_request');
          return route.abort('blockedbyclient');
        }
      }
      return route.continue();
    };
    await context.route('**/*', handler);
    this.routed.set(context, handler);

    // Redirect hops are invisible to routes: re-check each main-frame commit (and each redirect hop as it is requested)
    const watch = (p: Page) => {
      p.on('framenavigated', (frame) => {
        if (frame === p.mainFrame()) this.checkLocation(p);
      });
    };
    const onRequest = (req: import('playwright').Request) => {
      try {
        if (!req.redirectedFrom() || !req.isNavigationRequest()) return;
        const p = req.frame().page();
        if (req.frame() === p.mainFrame() && !this.isNavigationAllowed(req.url())) this.markOffOrigin(p, req.url());
      } catch {
        /* detached frame */
      }
    };
    for (const p of context.pages()) watch(p);
    context.on('page', watch);
    context.on('request', onRequest);
    this.listeners.set(context, () => {
      context.off('page', watch);
      context.off('request', onRequest);
    });
  }

  async detach(page: Page): Promise<void> {
    const context = page.context();
    const handler = this.routed.get(context);
    if (!handler) return;
    await context.unroute('**/*', handler).catch(() => {});
    this.routed.delete(context);
    this.listeners.get(context)?.();
    this.listeners.delete(context);
  }

  report(): SafetyReport {
    return {
      halted: this.halted,
      haltReason: this.halt,
      usage: { actions: this.actions, llmCalls: this.llmCalls, elapsedMs: Date.now() - this.startedAt },
      limits: {
        maxActions: this.config.maxActions,
        maxLlmCalls: this.config.maxLlmCalls,
        maxDurationMs: this.config.maxDurationMs,
      },
      violations: [...this.violations],
    };
  }
}

function originKey(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'file:' ? 'file://' : u.origin;
  } catch {
    return null;
  }
}

function absolute(href: string, base: string): string {
  try {
    return new URL(href, base).toString();
  } catch {
    return href;
  }
}

/** In-page anchors and JS pseudo-links do not navigate away */
function isActionHref(href: string): boolean {
  return href.startsWith('#') || href.toLowerCase().startsWith('javascript:');
}

async function readElementFacts(page: Page, locator: string, includeForm: boolean): Promise<ElementFacts | null> {
  let handle;
  try {
    handle = await page.locator(locator).first().elementHandle({ timeout: 1000 });
  } catch {
    return null;
  }
  if (!handle) return null;
  try {
    return await handle.evaluate((el: Element, withForm: boolean) => {
      const attr = (n: string) => el.getAttribute(n) ?? undefined;
      const text = ((el as HTMLElement).innerText ?? el.textContent ?? '').trim().slice(0, 200) || undefined;
      const facts: Record<string, unknown> = {
        tag: el.tagName.toLowerCase(),
        role: attr('role'),
        type: attr('type'),
        text,
        ariaLabel: attr('aria-label'),
        title: attr('title'),
        value: el instanceof HTMLInputElement && ['submit', 'button', 'image', 'reset'].includes(el.type) ? el.value : undefined,
        id: el.id || undefined,
        name: attr('name'),
        href: attr('href'),
        hasDownloadAttr: el.hasAttribute('download'),
      };
      const form = withForm ? el.closest('form') : null;
      if (form) {
        facts.formAction = form.getAttribute('action') ?? undefined;
        facts.formSubmitLabels = Array.from(
          form.querySelectorAll('button:not([type=button]):not([type=reset]), input[type=submit], input[type=image]')
        )
          .map((b) => (b instanceof HTMLInputElement ? b.value : (b as HTMLElement).innerText) || b.getAttribute('aria-label') || '')
          .filter(Boolean);
      }
      return facts as unknown as ElementFacts;
    }, includeForm);
  } catch {
    return null;
  } finally {
    await handle.dispose().catch(() => {});
  }
}
