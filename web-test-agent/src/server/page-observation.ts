import { randomUUID } from 'crypto';
import { Page } from 'playwright';
import { PageManager } from '../executor/page-manager';
import { TestAction } from '../models/schemas';
import { DomObserver } from '../observer/dom-observer';
import { CompactElement, PageSignal } from '../observer/types';
import { ContentDomObserver, isContentSignal } from '../rq3/content-observer';
import { GuardedExecutor } from '../safety/guarded-executor';
import { SafetyGuard } from '../safety/safety-guard';

// ============================================================
// Page observation for the dashboard's AI mode – web-test-agent / src/server/page-observation.ts
// Product use of the finding of plan addendum v1.8: the generator catches
// more defects when it also sees elements that only DISPLAY a value (a
// counter, a page indicator). Many of them appear only after logging in or
// opening a section, so the page is observed in every state a user reaches
// without knowing the feature under test:
//   1. at load
//   2. after logging in, when the user gave a test account
//   3. after each in-page link (href="#..."), up to depth 2
// Unlike src/rq3/observe-states.ts (research, unguarded, demo site only)
// every action here goes through the run's SafetyGuard, and a login counts
// only when the password field is gone afterwards.
// ============================================================

export interface TestLogin {
  username: string;
  password: string;
}

export interface PageSnapshot {
  title: string;
  elements: CompactElement[];
  pageSignals: PageSignal[];
  /** Observed states in order, e.g. ["load", "after-login", "after-login > #about"] */
  states?: string[];
  /** 'none' = no account given, 'no_form' = no login form at load, 'failed' = the form stayed */
  login?: 'none' | 'ok' | 'no_form' | 'failed';
}

const MAX_LINK_STATES = 8;
const MAX_DEPTH = 2;
const SETTLE_MS = 250;
const STEP_TIMEOUT_MS = 3_000;
const PASSWORD = 'input[type="password"]:visible >> nth=0';

const action = (type: TestAction['type'], target: string, value?: string): TestAction => ({ id: randomUUID(), type, target_description: target, ...(value === undefined ? {} : { value }) });

const elementKey = (e: CompactElement): string => [e.tag, e.id ?? '', e.name ?? '', e.type ?? '', e.accessibleName ?? '', e.visibleText ?? ''].join('|');

/** What the generator's TEST DATA block says about the account */
export function loginAsTestData(login: TestLogin | undefined): string | undefined {
  return login ? `username: ${login.username}\npassword: ${login.password}` : undefined;
}

/** The text-like input before the password field in the same form (or page) */
async function usernameSelector(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const visible = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const password = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="password"]')).find(visible);
    if (!password) return null;
    const inputs = Array.from((password.form ?? document).querySelectorAll<HTMLInputElement>('input')).filter(
      (el) => visible(el) && ['text', 'email', 'tel'].includes(el.type) && (el.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    );
    const el = inputs[inputs.length - 1];
    if (!el) return null;
    if (el.id) return `#${CSS.escape(el.id)}`;
    return el.name ? `input[name="${CSS.escape(el.name)}"]` : null;
  });
}

async function hashLinks(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'))
      .filter((a) => a.getAttribute('href') !== '#' && a.getClientRects().length > 0 && getComputedStyle(a).visibility !== 'hidden')
      .map((a) => a.getAttribute('href')!)
  );
}

export async function observeForGeneration(url: string, guard: SafetyGuard, login?: TestLogin): Promise<PageSnapshot> {
  const pageManager = new PageManager({ headless: true });
  const observer: DomObserver = new ContentDomObserver();
  const executor = new GuardedExecutor(guard, { timeoutMs: STEP_TIMEOUT_MS, retryCount: 1, screenshotOnFailure: false });
  const elements = new Map<string, CompactElement>();
  const signals = new Map<string, PageSignal>();
  const states: string[] = [];
  let title = '';

  try {
    const page = await pageManager.launch();
    await guard.attach(page);

    const act = async (a: TestAction): Promise<boolean> => {
      const ok = (await executor.execute(a, page)).status === 'passed';
      if (ok) await page.waitForTimeout(SETTLE_MS);
      return ok;
    };
    const fresh = async () => {
      await page.goto('about:blank');
      await page.goto(url, { waitUntil: 'load' });
    };
    const record = async (state: string) => {
      const obs = await observer.observeCompact(page);
      if (!title) title = obs.title;
      for (const e of obs.elements) if (!elements.has(elementKey(e))) elements.set(elementKey(e), e);
      for (const s of obs.pageSignals) {
        // Keep the visible version of a signal if any state showed it
        const prev = signals.get(s.selector);
        if (!prev || (!prev.visible && s.visible)) signals.set(s.selector, s);
      }
      states.push(state);
    };
    const signIn = async (account: TestLogin): Promise<'ok' | 'no_form' | 'failed'> => {
      const username = await usernameSelector(page);
      if (!username) return 'no_form';
      const typed = (await act(action('fill', username, account.username))) && (await act(action('fill', PASSWORD, account.password))) && (await act(action('press', PASSWORD, 'Enter')));
      if (!typed || guard.checkLocation(page)) return 'failed';
      const gone = await page.locator(PASSWORD).waitFor({ state: 'hidden', timeout: STEP_TIMEOUT_MS }).then(() => true, () => false);
      return gone ? 'ok' : 'failed';
    };

    await fresh();
    await record('load');

    let outcome: NonNullable<PageSnapshot['login']> = 'none';
    if (login) {
      outcome = await signIn(login);
      if (outcome === 'ok') await record('after-login');
      else await fresh();
    }
    const signedIn = outcome === 'ok';
    const base = signedIn ? 'after-login' : 'load';

    // Breadth-first over in-page links; each path is replayed from a fresh load so states do not leak into each other
    const seen = new Set<string>();
    let frontier = (await hashLinks(page)).map((h) => [h]);
    for (let depth = 1; depth <= MAX_DEPTH && frontier.length > 0; depth++) {
      const next: string[][] = [];
      for (const path of frontier) {
        const last = path[path.length - 1];
        if (seen.has(last) || seen.size >= MAX_LINK_STATES) continue;
        seen.add(last);
        await fresh();
        let ok = !signedIn || (await signIn(login!)) === 'ok';
        for (const href of path) ok = ok && (await act(action('click', `a[href="${href.replace(/["\\]/g, '\\$&')}"]:visible >> nth=0`)));
        if (!ok || guard.checkLocation(page)) continue;
        await record(`${base} > ${path.join(' > ')}`);
        for (const h of await hashLinks(page)) if (!seen.has(h)) next.push([...path, h]);
      }
      frontier = next;
    }
    return { title, elements: [...elements.values()], pageSignals: [...signals.values()], states, login: outcome };
  } finally {
    await pageManager.close().catch(() => {});
  }
}

export const countDisplayedValues = (s: PageSnapshot): number => s.pageSignals.filter(isContentSignal).length;
