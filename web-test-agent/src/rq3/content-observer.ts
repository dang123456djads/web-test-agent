import { Page } from 'playwright';
import { DomObserver } from '../observer/dom-observer';
import { PageSignal } from '../observer/types';

// ============================================================
// Content observation – web-test-agent / src/rq3/content-observer.ts
// Plan addendum v1.8. The standard observer reports interactive elements,
// headings (h1-h3) and feedback containers, never an element that only
// DISPLAYS a value. This one adds those, by a rule that names no page,
// feature or element:
//   visible, with an id that is unique in the document, with text of its own
//   (a non-blank direct text node), and neither inside nor itself an
//   interactive element, label, heading or feedback container.
// The id is required because an assertion needs a selector that matches one
// element. Everything the standard observer reports stays unchanged.
// ============================================================

/** Not part of PageSignal's enum on purpose: only this experiment produces it */
export const CONTENT_SIGNAL_TYPE = 'content';
export const MAX_CONTENT_SIGNALS = 20;

export const isContentSignal = (s: PageSignal): boolean => (s.type as string) === CONTENT_SIGNAL_TYPE;

export class ContentDomObserver extends DomObserver {
  async observePageSignals(page: Page, maxSignals = 20): Promise<PageSignal[]> {
    const base = await super.observePageSignals(page, maxSignals);
    const content = await page.evaluate(
      ({ max, type }) => {
        const words = ['error', 'success', 'message', 'flash', 'alert', 'toast', 'notification'];
        const excluded = [
          'button', 'a[href]', 'input', 'select', 'textarea', 'label', 'h1', 'h2', 'h3', 'script', 'style', 'noscript', 'template',
          '[role="button"]', '[role="link"]', '[role="menuitem"]', '[role="tab"]', '[role="checkbox"]', '[role="radio"]',
          '[tabindex]:not([tabindex="-1"])', '[role="alert"]', '[role="status"]',
          ...words.flatMap((w) => [`[id*="${w}" i]`, `[class*="${w}" i]`]),
        ].join(', ');
        const out: Array<{ selector: string; tag: string; type: string; text: string; visible: boolean }> = [];
        for (const el of Array.from(document.body.querySelectorAll<HTMLElement>('[id]'))) {
          if (out.length >= max) break;
          if (!(el instanceof HTMLElement) || !el.id || el.closest(excluded)) continue;
          const selector = `#${CSS.escape(el.id)}`;
          if (document.querySelectorAll(selector).length !== 1) continue;
          if (!Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '')) continue;
          const style = getComputedStyle(el);
          if (el.getClientRects().length === 0 || style.visibility === 'hidden' || style.opacity === '0') continue;
          out.push({ selector, tag: el.tagName.toLowerCase(), type, text: el.innerText.trim().replace(/\s+/g, ' ').slice(0, 120), visible: true });
        }
        return out;
      },
      { max: MAX_CONTENT_SIGNALS, type: CONTENT_SIGNAL_TYPE }
    );
    return [...base, ...(content as unknown as PageSignal[])];
  }
}
