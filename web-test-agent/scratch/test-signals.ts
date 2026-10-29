import { chromium, Page } from 'playwright';
import * as path from 'path';

export interface CompactElement {
  tag: string;
  role?: string;
  accessibleName?: string;
  id?: string;
  name?: string;
  placeholder?: string;
  type?: string;
  visibleText?: string;
  nearbyLabel?: string;
}

export interface PageSignal {
  selector: string;
  tag: string;
  type: 'heading' | 'feedback';
  text?: string;
  visible: boolean;
}

export async function extractObservation(page: Page, maxElements = 60, maxSignals = 20) {
  return await page.evaluate(({ maxEl, maxSig }) => {
    function isVisible(el: HTMLElement): boolean {
      if (!el || !(el instanceof HTMLElement)) return false;
      if (el.offsetWidth === 0 && el.offsetHeight === 0 && el.getClientRects().length === 0) {
        return false;
      }
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      return true;
    }

    function getNearbyLabel(el: HTMLElement): string | undefined {
      if (el.id) {
        const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (lbl && lbl.textContent) return lbl.textContent.trim().replace(/\s+/g, ' ');
      }
      const parentLbl = el.closest('label');
      if (parentLbl) {
        const clone = parentLbl.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('input, select, textarea, button').forEach((n) => n.remove());
        const txt = (clone.textContent || '').trim().replace(/\s+/g, ' ');
        if (txt) return txt;
      }
      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        const ref = document.getElementById(labelledBy);
        if (ref && ref.textContent) return ref.textContent.trim().replace(/\s+/g, ' ');
      }
      if (['input', 'select', 'textarea'].includes(el.tagName.toLowerCase())) {
        let prev = el.previousElementSibling;
        while (prev) {
          if (prev.tagName.toLowerCase() === 'label' && prev.textContent) {
            return prev.textContent.trim().replace(/\s+/g, ' ');
          }
          prev = prev.previousElementSibling;
        }
      }
      return undefined;
    }

    function getEffectiveRole(el: HTMLElement, tag: string): string | undefined {
      const explicitRole = el.getAttribute('role');
      if (explicitRole) return explicitRole;
      if (tag === 'button') return 'button';
      if (tag === 'a') return 'link';
      if (tag === 'select') return 'combobox';
      if (tag === 'textarea') return 'textbox';
      if (tag === 'input') {
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        if (type === 'checkbox') return 'checkbox';
        if (type === 'radio') return 'radio';
        if (type === 'button' || type === 'submit' || type === 'reset') return 'button';
        return 'textbox';
      }
      return undefined;
    }

    function buildSelector(el: HTMLElement): string {
      if (el.id) return `#${CSS.escape(el.id)}`;
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute('role');
      if (role) return `${tag}[role="${CSS.escape(role)}"]`;
      const name = el.getAttribute('name');
      if (name) return `${tag}[name="${CSS.escape(name)}"]`;
      if (el.className && typeof el.className === 'string') {
        const firstClass = el.className.trim().split(/\s+/)[0];
        if (firstClass && !firstClass.includes(':')) return `${tag}.${CSS.escape(firstClass)}`;
      }
      return tag;
    }

    // 1. Interactive Elements
    const interactiveSelector = [
      'button',
      'a[href]',
      'input',
      'select',
      'textarea',
      '[role="button"]',
      '[role="link"]',
      '[role="menuitem"]',
      '[role="tab"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[tabindex]:not([tabindex="-1"])',
    ].join(', ');

    const candidateNodes = Array.from(document.querySelectorAll(interactiveSelector));
    const rawElements: CompactElement[] = [];

    for (const node of candidateNodes) {
      if (rawElements.length >= maxEl) break;
      const el = node as HTMLElement;
      if (!isVisible(el)) continue;

      const tag = el.tagName.toLowerCase();
      const text = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 100);
      const ariaLabel = el.getAttribute('aria-label') || undefined;
      const placeholder = el.getAttribute('placeholder') || undefined;
      const name = el.getAttribute('name') || undefined;
      const id = el.id || undefined;
      const type = el.getAttribute('type') || (tag === 'input' ? 'text' : undefined);
      const role = getEffectiveRole(el, tag);
      const nearbyLabel = getNearbyLabel(el);

      let accessibleName = ariaLabel;
      if (!accessibleName && nearbyLabel) accessibleName = nearbyLabel;
      if (!accessibleName && ['button', 'a'].includes(tag) && text) accessibleName = text;
      if (!accessibleName && placeholder) accessibleName = placeholder;
      if (!accessibleName && name) accessibleName = name;

      rawElements.push({
        tag,
        role,
        accessibleName: accessibleName || undefined,
        id,
        name,
        placeholder,
        type,
        visibleText: text || undefined,
        nearbyLabel,
      });
    }

    // 2. Page Signals: Headings (h1-h3) and Feedback containers
    const signals: PageSignal[] = [];
    const seenSelectors = new Set<string>();

    // Headings
    const headingNodes = Array.from(document.querySelectorAll('h1, h2, h3'));
    for (const h of headingNodes) {
      if (signals.length >= maxSig) break;
      const el = h as HTMLElement;
      const text = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120);
      const sel = buildSelector(el);
      if (!seenSelectors.has(sel)) {
        seenSelectors.add(sel);
        signals.push({
          selector: sel,
          tag: el.tagName.toLowerCase(),
          type: 'heading',
          text: text || undefined,
          visible: isVisible(el),
        });
      }
    }

    // Feedback containers (error, success, message, flash, alert, toast, notification)
    const feedbackSelector = [
      '[role="alert"]',
      '[role="status"]',
      '[id*="error" i]',
      '[id*="success" i]',
      '[id*="message" i]',
      '[id*="flash" i]',
      '[id*="alert" i]',
      '[id*="toast" i]',
      '[id*="notification" i]',
      '[class*="error" i]',
      '[class*="success" i]',
      '[class*="message" i]',
      '[class*="flash" i]',
      '[class*="alert" i]',
      '[class*="toast" i]',
      '[class*="notification" i]',
    ].join(', ');

    const feedbackNodes = Array.from(document.querySelectorAll(feedbackSelector));
    for (const fb of feedbackNodes) {
      if (signals.length >= maxSig) break;
      const el = fb as HTMLElement;
      // Skip interactive inputs/buttons that happen to have an error class
      if (['input', 'button', 'select', 'textarea'].includes(el.tagName.toLowerCase())) continue;
      const sel = buildSelector(el);
      if (!seenSelectors.has(sel)) {
        seenSelectors.add(sel);
        const text = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120);
        signals.push({
          selector: sel,
          tag: el.tagName.toLowerCase(),
          type: 'feedback',
          text: text || undefined,
          visible: isVisible(el),
        });
      }
    }

    return { rawElements, signals };
  }, { maxEl: maxElements, maxSig: maxSignals });
}

export function applyNoiseFilter(elements: CompactElement[]): {
  filtered: CompactElement[];
  droppedNoNameOrText: number;
  excludedSkipLinks: number;
} {
  let droppedNoNameOrText = 0;
  let excludedSkipLinks = 0;
  const filtered: CompactElement[] = [];

  for (const el of elements) {
    const hasNameOrText = Boolean(el.accessibleName || el.visibleText);
    if (!hasNameOrText) {
      droppedNoNameOrText++;
      continue;
    }

    const accLower = (el.accessibleName || '').toLowerCase();
    const visLower = (el.visibleText || '').toLowerCase();
    if (accLower.includes('skip to') || visLower.includes('skip to')) {
      excludedSkipLinks++;
      continue;
    }

    filtered.push(el);
  }

  return { filtered, droppedNoNameOrText, excludedSkipLinks };
}

async function test() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  // 1. Demo site
  const demoPath = path.resolve(__dirname, '../demo-site/index.html');
  const demoUrl = `file:///${demoPath.replace(/\\/g, '/')}`;
  await page.goto(demoUrl);
  const demoObs = await extractObservation(page);
  const demoFiltered = applyNoiseFilter(demoObs.rawElements);

  console.log('=== DEMO SITE ===');
  console.log(`Raw elements: ${demoObs.rawElements.length}, Dropped (no name/text): ${demoFiltered.droppedNoNameOrText}, Excluded (skip links): ${demoFiltered.excludedSkipLinks}, Kept: ${demoFiltered.filtered.length}`);
  console.log('Signals (count:', demoObs.signals.length, '):', JSON.stringify(demoObs.signals, null, 2));

  // 2. PTA
  await page.goto('https://practicetestautomation.com/practice-test-login/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const ptaObs = await extractObservation(page);
  const ptaFiltered = applyNoiseFilter(ptaObs.rawElements);

  console.log('=== PTA ===');
  console.log(`Raw elements: ${ptaObs.rawElements.length}, Dropped (no name/text): ${demoFiltered.droppedNoNameOrText}, Excluded (skip links): ${ptaFiltered.excludedSkipLinks}, Kept: ${ptaFiltered.filtered.length}`);
  console.log('Signals (count:', ptaObs.signals.length, '):', JSON.stringify(ptaObs.signals, null, 2));

  await browser.close();
}

test().catch(console.error);
