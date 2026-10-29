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

export async function extractCompactElements(page: Page, maxCount = 60): Promise<CompactElement[]> {
  return await page.evaluate((max) => {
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
    const results: any[] = [];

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
      // For input/select/textarea only, check preceding label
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

    for (const node of candidateNodes) {
      if (results.length >= max) break;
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
      if (!accessibleName && nearbyLabel) {
        accessibleName = nearbyLabel;
      }
      if (!accessibleName && ['button', 'a'].includes(tag) && text) {
        accessibleName = text;
      }
      if (!accessibleName && placeholder) {
        accessibleName = placeholder;
      }
      if (!accessibleName && name) {
        accessibleName = name;
      }

      results.push({
        tag,
        role: role || undefined,
        accessibleName: accessibleName || undefined,
        id,
        name,
        placeholder,
        type,
        visibleText: text || undefined,
        nearbyLabel,
      });
    }

    return results;
  }, maxCount);
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  // 1. Demo Site
  const demoPath = path.resolve(__dirname, '../demo-site/index.html');
  const demoUrl = `file:///${demoPath.replace(/\\/g, '/')}`;
  await page.goto(demoUrl);
  const demoCompact = await extractCompactElements(page, 60);
  console.log('=== DEMO SITE COMPACT ELEMENTS (' + demoCompact.length + ') ===');
  console.log(JSON.stringify(demoCompact, null, 2));

  // 2. PTA
  await page.goto('https://practicetestautomation.com/practice-test-login/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const ptaCompact = await extractCompactElements(page, 60);
  console.log('=== PTA COMPACT ELEMENTS (' + ptaCompact.length + ') ===');
  console.log(JSON.stringify(ptaCompact, null, 2));

  await browser.close();
}

run().catch(console.error);
