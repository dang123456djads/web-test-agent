import { Page } from 'playwright';
import { PageManager } from '../executor/page-manager';
import { DomObserver } from '../observer/dom-observer';
import { CompactElement, PageSignal } from '../observer/types';

// ============================================================
// Multi-state observation – web-test-agent / src/rq3/observe-states.ts
// The observer only reports VISIBLE elements. On a single-page site most
// features are hidden until the user logs in or opens a section, so one
// observation at load shows only the login form. For RQ3 the generator
// gets the union of the states a user reaches without any knowledge of
// the feature under test:
//   1. the page at load
//   2. after logging in with the spec's valid test data (email + password + Enter)
//   3. after each in-page link (href="#…") found so far, up to depth 2
// Every state is reached from a fresh load, so states do not leak into
// each other. The states are recorded with every generation run.
// ============================================================

export type ObserveMode = 'states' | 'initial';

export interface ObservedPage {
  title: string;
  elements: CompactElement[];
  pageSignals: PageSignal[];
  /** States that were observed, in order, e.g. ["load", "after-login", "after-login > #about"] */
  states: string[];
}

const MAX_LINK_STATES = 12;

function elementKey(e: CompactElement): string {
  return [e.tag, e.id ?? '', e.name ?? '', e.type ?? '', e.accessibleName ?? '', e.visibleText ?? ''].join('|');
}

async function login(page: Page, credentials: { email: string; password: string } | null): Promise<boolean> {
  if (!credentials) return false;
  const email = page.locator('input[type="email"]:visible, input[name*="email" i]:visible').first();
  const password = page.locator('input[type="password"]:visible').first();
  if ((await email.count()) === 0 || (await password.count()) === 0) return false;
  await email.fill(credentials.email);
  await password.fill(credentials.password);
  await password.press('Enter');
  await page.waitForTimeout(300);
  return true;
}

async function hashLinks(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'))
      .filter((a) => {
        const s = getComputedStyle(a);
        return a.getAttribute('href') !== '#' && s.display !== 'none' && s.visibility !== 'hidden' && a.getClientRects().length > 0;
      })
      .map((a) => a.getAttribute('href')!)
  );
}

/** Observe `url` in every state described above (or only at load with mode "initial") */
export async function observeStates(
  url: string,
  credentials: { email: string; password: string } | null,
  mode: ObserveMode = 'states',
  observer: DomObserver = new DomObserver()
): Promise<ObservedPage> {
  const pageManager = new PageManager({ headless: true });
  const elements = new Map<string, CompactElement>();
  const signals = new Map<string, PageSignal>();
  const states: string[] = [];
  let title = '';

  const record = async (page: Page, state: string) => {
    const obs = await observer.observeCompact(page);
    if (!title) title = obs.title;
    for (const e of obs.elements) if (!elements.has(elementKey(e))) elements.set(elementKey(e), e);
    for (const s of obs.pageSignals) {
      const prev = signals.get(s.selector);
      // Keep the visible version of a signal if any state showed it
      if (!prev || (!prev.visible && s.visible)) signals.set(s.selector, s);
    }
    states.push(state);
  };

  try {
    const page = await pageManager.launch();
    const fresh = async () => {
      await page.goto('about:blank');
      await page.goto(url, { waitUntil: 'load' });
    };

    await fresh();
    await record(page, 'load');
    if (mode === 'initial') return { title, elements: [...elements.values()], pageSignals: [...signals.values()], states };

    const loggedIn = await login(page, credentials);
    const base = loggedIn ? 'after-login' : 'load';
    if (loggedIn) await record(page, 'after-login');

    // Breadth-first over in-page links, each path replayed from a fresh load
    const seen = new Set<string>();
    let frontier: string[][] = (await hashLinks(page)).map((h) => [h]);
    for (let depth = 1; depth <= 2 && frontier.length > 0; depth++) {
      const next: string[][] = [];
      for (const path of frontier) {
        const last = path[path.length - 1];
        if (seen.has(last) || seen.size >= MAX_LINK_STATES) continue;
        seen.add(last);
        await fresh();
        if (loggedIn) await login(page, credentials);
        let ok = true;
        for (const href of path) {
          const link = page.locator(`a[href="${href}"]:visible`).first();
          if ((await link.count()) === 0) {
            ok = false;
            break;
          }
          await link.click();
          await page.waitForTimeout(200);
        }
        if (!ok) continue;
        await record(page, `${base} > ${path.join(' > ')}`);
        for (const h of await hashLinks(page)) if (!seen.has(h)) next.push([...path, h]);
      }
      frontier = next;
    }
    return { title, elements: [...elements.values()], pageSignals: [...signals.values()], states };
  } finally {
    await pageManager.close().catch(() => {});
  }
}
