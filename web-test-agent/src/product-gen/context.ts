import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { CompactElement, PageSignal } from '../observer/types';
import type { FieldInfo, FormInfo, SiteMap } from '../explorer/sitemap/model';
import { userFields } from '../explorer/sitemap/classify';
import { CONTENT_SIGNAL_TYPE } from '../rq3/content-observer';

// ============================================================
// Product generator context – web-test-agent / src/product-gen/context.ts
// Version, prompt file and hash, and the bridge from a site map to what
// the EXISTING requirement validator expects (observed elements and page
// signals). This module reads only the site map it is given and its own
// prompt file: no defect catalog, no seeded-defect docs, no defect results.
// ============================================================

/**
 * Generator version, written into every record.
 *  product-v2.0    first release (2026-11-05)
 *  product-v2.0.1  captcha / honeypot / invisible fields are never designed or filled;
 *                  positive cases can be completed with the user's data and expected
 *                  outcome on the review screen; records carry the commit (provenance.ts)
 *  product-v2.0.2  elements that only display a value are observed: given to the LLM as
 *                  "displayed" and accepted by the validator as assertion targets
 */
export const PRODUCT_GEN_VERSION = 'product-v2.0.2';
/** The LLM prompt did not change since v2.0: its version and hash stay those of docs/prompts/product-index.json */
export const PRODUCT_PROMPT_VERSION = 'product-v2.0';
export const PRODUCT_PROMPT_FILE = path.resolve(__dirname, '..', '..', 'docs', 'prompts', 'product-v2.0.txt');

export function sha256Lf(text: string): string {
  return createHash('sha256').update(text.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

export function loadProductPrompt(): { text: string; sha256: string } {
  const text = fs.readFileSync(PRODUCT_PROMPT_FILE, 'utf-8').replace(/\r\n/g, '\n');
  return { text, sha256: sha256Lf(text) };
}

/** Stable hash of a site map's content (volatile timing fields excluded) */
export function siteMapHash(map: SiteMap): string {
  const { startedAt: _s, finishedAt: _f, durationMs: _d, used: _u, safety: _sa, requests: _r, ...stable } = map;
  return sha256Lf(JSON.stringify(stable));
}

const idOf = (selector: string) => (/^#([A-Za-z0-9_-]+)$/.exec(selector) ?? [])[1];

export function fieldElement(f: FieldInfo): CompactElement {
  return {
    tag: f.tag,
    id: f.id ?? idOf(f.selector),
    name: f.name ?? undefined,
    type: f.type === f.tag ? undefined : f.type,
    placeholder: f.placeholder ?? undefined,
    accessibleName: f.label ?? undefined,
    nearbyLabel: f.label ?? undefined,
  };
}

/** Observed elements and signals of the page state a form belongs to */
export function validationInputs(map: SiteMap, form: FormInfo): { elements: CompactElement[]; signals: PageSignal[]; observedTexts: string[] } {
  const elements: CompactElement[] = userFields(form).map(fieldElement);
  const states = map.states.filter((s) => s.url.split('#')[0] === form.url.split('#')[0]);
  const seen = new Set(elements.map((e) => e.id ?? e.name));
  for (const s of states) {
    for (const b of s.buttons) {
      const id = idOf(b.selector);
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      elements.push({ tag: b.tag, id, type: b.type ?? undefined, visibleText: b.label, accessibleName: b.label, role: b.role ?? undefined });
    }
  }
  if (form.submit && !elements.some((e) => e.id && `#${e.id}` === form.submit!.selector)) {
    elements.push({ tag: form.submit.tag, id: idOf(form.submit.selector), visibleText: form.submit.label, accessibleName: form.submit.label });
  }
  const signals: PageSignal[] = [];
  const texts = new Set<string>();
  for (const s of states) {
    for (const h of s.headings) signals.push({ selector: `h${h.level}`, tag: `h${h.level}`, type: 'heading', text: h.text, visible: true });
    for (const fb of s.feedback) {
      if (!signals.some((x) => x.selector === fb.selector && x.text === fb.text)) {
        signals.push({ selector: fb.selector, tag: 'div', type: 'feedback', text: fb.text || undefined, visible: fb.visible });
      }
      if (fb.visible && fb.text) texts.add(fb.text);
    }
    for (const d of s.displayed ?? []) {
      if (signals.some((x) => x.selector === d.selector && x.text === d.text)) continue;
      signals.push({ selector: d.selector, tag: d.tag, type: CONTENT_SIGNAL_TYPE as PageSignal['type'], text: d.text, visible: true });
      texts.add(d.text);
    }
  }
  return { elements, signals, observedTexts: [...texts] };
}

/**
 * Feedback that became visible, with its text, after the crawler clicked this form's
 * submit control (an observed fact, never an invented message)
 */
export function observedSubmitFeedback(map: SiteMap, form: FormInfo): { selector: string; text: string } | null {
  if (!form.submit) return null;
  const parent = map.states.find((s) => s.stateId === form.stateId);
  for (const s of map.states) {
    if (s.via.kind !== 'click' || s.via.selector !== form.submit.selector) continue;
    if (parent && s.via.fromStateId !== parent.stateId) continue;
    const before = new Set((parent?.feedback ?? []).filter((f) => f.visible && f.text).map((f) => f.selector));
    const shown = s.feedback.find((f) => f.visible && f.text && !before.has(f.selector));
    if (shown) return { selector: shown.selector, text: shown.text };
  }
  return null;
}
