import { Page } from 'playwright';
import { getLogger } from '../logger';
import { ElementDescriptor, ElementDescriptorSchema } from '../models/schemas';
import { PageObservation, ObserverConfig, PageSignal, CompactElement, CompactObservation } from './types';

// ============================================================
// DOM Observer – web-test-agent / src/observer/dom-observer.ts
// Extracts URL, Title, DOM HTML snapshot, and visible interactive elements.
// ============================================================

const log = getLogger('dom-observer');

const DEFAULT_MAX_DOM_LENGTH = 200_000;
const DEFAULT_MAX_ELEMENTS = 150;

export class DomObserver {
  private readonly maxDomLength: number;
  private readonly maxElements: number;
  private readonly captureDom: boolean;

  constructor(config: ObserverConfig = {}) {
    this.maxDomLength = config.maxDomLength ?? DEFAULT_MAX_DOM_LENGTH;
    this.maxElements = config.maxElements ?? DEFAULT_MAX_ELEMENTS;
    this.captureDom = config.captureDom ?? true;
  }

  /**
   * Observe page metadata and DOM content.
   */
  async observePage(page: Page): Promise<PageObservation> {
    const url = page.url();
    let title = '';
    try {
      title = await page.title();
    } catch {
      title = '';
    }

    let dom = '';
    if (this.captureDom) {
      try {
        const fullContent = await page.content();
        if (fullContent.length > this.maxDomLength) {
          dom = fullContent.slice(0, this.maxDomLength) + '\n<!-- DOM TRUNCATED -->';
        } else {
          dom = fullContent;
        }
      } catch (err) {
        log.warn({ event: 'dom_capture_error', error: String(err) }, 'Failed to capture DOM HTML');
        dom = '';
      }
    }

    return { url, title, dom };
  }

  /**
   * Extract visible interactive elements from the page.
   * Elements match standard interactive criteria (buttons, links, inputs, selects, ARIA roles).
   */
  async observeInteractiveElements(page: Page): Promise<ElementDescriptor[]> {
    try {
      const rawElements = await page.evaluate((maxCount) => {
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

        function buildCssSelector(el: HTMLElement): string {
          if (el.id) return `#${CSS.escape(el.id)}`;
          const tag = el.tagName.toLowerCase();
          const name = el.getAttribute('name');
          if (name) return `${tag}[name="${CSS.escape(name)}"]`;
          const type = el.getAttribute('type');
          if (type) return `${tag}[type="${CSS.escape(type)}"]`;
          const role = el.getAttribute('role');
          if (role) return `${tag}[role="${CSS.escape(role)}"]`;
          if (el.className && typeof el.className === 'string') {
            const firstClass = el.className.trim().split(/\s+/)[0];
            if (firstClass) return `${tag}.${CSS.escape(firstClass)}`;
          }
          return tag;
        }

        for (const node of candidateNodes) {
          if (results.length >= maxCount) break;
          const el = node as HTMLElement;
          if (!isVisible(el)) continue;

          const rect = el.getBoundingClientRect();
          const tag = el.tagName.toLowerCase();
          const text = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 100);
          const classes = Array.from(el.classList).filter(Boolean);

          results.push({
            tag,
            id: el.id || undefined,
            name: el.getAttribute('name') || undefined,
            text: text || undefined,
            aria_label: el.getAttribute('aria-label') || undefined,
            placeholder: el.getAttribute('placeholder') || undefined,
            role: el.getAttribute('role') || undefined,
            type: el.getAttribute('type') || undefined,
            classes: classes.length > 0 ? classes : undefined,
            css_selector: buildCssSelector(el),
            bounding_box: {
              x: Math.round(rect.x),
              y: Math.round(rect.y),
              width: Math.round(rect.width),
              height: Math.round(rect.height),
            },
          });
        }

        return results;
      }, this.maxElements);

      // Validate through ElementDescriptorSchema
      const validated: ElementDescriptor[] = [];
      for (const item of rawElements) {
        const parseResult = ElementDescriptorSchema.safeParse(item);
        if (parseResult.success) {
          validated.push(parseResult.data);
        } else {
          log.warn(
            { event: 'element_validation_warning', error: parseResult.error.message },
            'Element descriptor failed validation'
          );
        }
      }

      log.debug(
        { event: 'dom_elements_observed', count: validated.length },
        `Extracted ${validated.length} interactive elements`
      );

      return validated;
    } catch (err) {
      log.error({ event: 'dom_elements_error', error: String(err) }, 'Failed to extract interactive elements');
      return [];
    }
  }

  /**
   * Observe page signals: Headings (h1-h3) and Feedback containers (role=alert/status, id/class with error, success, message, flash, alert, toast, notification)
   */
  async observePageSignals(page: Page, maxSignals = 20): Promise<PageSignal[]> {
    try {
      return await page.evaluate((max) => {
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

        const signals: any[] = [];
        const seenSelectors = new Set<string>();

        // 1. Headings (h1-h3)
        const headingNodes = Array.from(document.querySelectorAll('h1, h2, h3'));
        for (const h of headingNodes) {
          if (signals.length >= max) break;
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

        // 2. Feedback containers (role=alert/status, ids/classes containing error, success, message, flash, alert, toast, notification)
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
          if (signals.length >= max) break;
          const el = fb as HTMLElement;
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

        return signals;
      }, maxSignals);
    } catch (err) {
      log.error({ event: 'page_signals_error', error: String(err) }, 'Failed to extract page signals');
      return [];
    }
  }

  /**
   * Produce a compact observation combining interactive elements, page signals, and noise filtering.
   */
  async observeCompact(page: Page, maxElements = 60, maxSignals = 20): Promise<CompactObservation> {
    const url = page.url();
    let title = '';
    try {
      title = await page.title();
    } catch {
      title = '';
    }

    // 1. Raw compact interactive elements
    const rawElements: CompactElement[] = await page.evaluate((max) => {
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
        if (!accessibleName && nearbyLabel) accessibleName = nearbyLabel;
        if (!accessibleName && ['button', 'a'].includes(tag) && text) accessibleName = text;
        if (!accessibleName && placeholder) accessibleName = placeholder;
        if (!accessibleName && name) accessibleName = name;

        results.push({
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

      return results;
    }, maxElements);

    // 2. Page signals
    const pageSignals = await this.observePageSignals(page, maxSignals);

    // 3. Noise Filter (drop elements with no accessible name and no visible text; exclude skip-links)
    let droppedNoNameOrText = 0;
    let excludedSkipLinks = 0;
    const elements: CompactElement[] = [];

    for (const el of rawElements) {
      const hasNameOrText = Boolean((el.accessibleName && el.accessibleName.trim()) || (el.visibleText && el.visibleText.trim()));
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

      elements.push(el);
    }

    const noiseFilterStats = {
      rawCount: rawElements.length,
      droppedNoNameOrText,
      excludedSkipLinks,
      keptCount: elements.length,
    };

    return {
      url,
      title,
      rawElements,
      elements,
      pageSignals,
      noiseFilterStats,
    };
  }
}

