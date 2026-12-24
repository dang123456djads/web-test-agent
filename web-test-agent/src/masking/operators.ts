import type { Page } from 'playwright';

// ============================================================
// Element-loss operators – web-test-agent / src/masking/operators.ts
// Registered in docs/rq3-addendum-v1.11-masking.md: does self-healing
// hide a defect that makes an element disappear or replaces it with a
// wrong one? Every operator is applied to EVERY control of the demo site,
// so no defect is hand-picked. The page is changed from outside; the
// demo site and the frozen RQ3 defect catalog stay as they are.
// ============================================================

/** Every control a user can reach on the demo site (`#broken-btn` is never visible) */
export const CONTROLS = [
  'email', 'password', 'login-btn', 'increment-btn', 'decrement-btn', 'role-select',
  'about-link', 'about-back-btn', 'settings-link', 'settings-back-btn', 'profile-link', 'profile-back-btn', 'logout-btn',
] as const;
export type ControlId = (typeof CONTROLS)[number];

export const OPERATORS = [
  /** Defect: the control is gone. No correct element exists, so any healing is a wrong one. */
  'missing',
  /** Defect: a look-alike with a new id stands in its place and does nothing. */
  'dead_twin',
  /** NOT a defect: the same working control with a new id. Healing should save the test. */
  'renamed',
] as const;
export type Operator = (typeof OPERATORS)[number];
export const DEFECT_OPERATORS: readonly Operator[] = ['missing', 'dead_twin'];

export interface Condition { operator: Operator; control: ControlId }

export const conditionId = (c: Condition): string => `${c.operator}:${c.control}`;
export const newId = (control: string): string => `${control}-v2`;
/** Name under which the look-alike appears in the list of touched controls */
export const twinKey = (control: string): string => `${control}~twin`;

export function parseCondition(id: string): Condition {
  const [operator, control] = id.split(':');
  if (!OPERATORS.includes(operator as Operator) || !CONTROLS.includes(control as ControlId)) throw new Error(`Unknown condition "${id}"`);
  return { operator: operator as Operator, control: control as ControlId };
}

/**
 * Changes the loaded page (null = clean page) and starts the list of touched controls.
 * Fails loudly: a condition that did not apply would be counted as "not detected".
 */
export async function applyCondition(page: Page, condition: Condition | null): Promise<void> {
  const error = await page.evaluate(
    ({ controls, condition, id, twin }) => {
      const keys = new WeakMap<Element, string>();
      for (const c of controls) {
        const el = document.getElementById(c);
        if (!el) return `control #${c} not found`;
        keys.set(el, c);
      }
      const touched: Array<{ event: string; key: string }> = [];
      (window as any).__touchedControls = touched;
      for (const event of ['click', 'input', 'change', 'keydown']) {
        // Capture phase on window: seen before any handler of the page can stop it
        window.addEventListener(event, (e) => {
          const t = e.target as Element;
          if (t instanceof Element) touched.push({ event, key: keys.get(t) ?? `other:${t.id || t.tagName.toLowerCase()}` });
        }, true);
      }
      if (!condition) return null;

      const el = document.getElementById(condition.control)!;
      const label = document.querySelector<HTMLLabelElement>(`label[for="${condition.control}"]`);
      if (condition.operator === 'missing') {
        el.remove();
      } else if (condition.operator === 'renamed') {
        el.id = id;
        if (label) label.htmlFor = id;
      } else {
        const copy = el.cloneNode(true) as HTMLElement;
        copy.id = id;
        for (const a of ['onclick', 'onchange']) copy.removeAttribute(a);
        // A link would still change the address, which the page listens to
        copy.addEventListener('click', (e) => e.preventDefault());
        keys.set(copy, twin);
        el.replaceWith(copy);
        if (label) label.htmlFor = id;
      }
      return document.getElementById(condition.control) ? `#${condition.control} is still there` : null;
    },
    { controls: [...CONTROLS], condition, id: condition ? newId(condition.control) : '', twin: condition ? twinKey(condition.control) : '' }
  );
  if (error) throw new Error(`Condition ${condition ? conditionId(condition) : '(clean)'} was not applied: ${error}`);
}

/** Controls that received an event, in order, without direct repetitions */
export async function touchedControls(page: Page): Promise<string[]> {
  const raw = await page.evaluate(() => (window as any).__touchedControls as Array<{ key: string }> | undefined);
  if (!raw) throw new Error('The page lost its list of touched controls (was it reloaded?)');
  return raw.map((r) => r.key).filter((k, i, all) => k !== all[i - 1]);
}
