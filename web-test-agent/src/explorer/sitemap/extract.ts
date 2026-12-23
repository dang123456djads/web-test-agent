import type { Page } from 'playwright';
import type { ElementFacts } from '../../safety/action-classifier';
import { ContentDomObserver, isContentSignal } from '../../rq3/content-observer';
import type { ControlInfo, DisplayedValue, ExcludedField, FeedbackInfo, FieldInfo, LinkInfo } from './model';

// ============================================================
// Page extraction – web-test-agent / src/explorer/sitemap/extract.ts
// One page.evaluate that reads what the site map needs from the visible
// DOM: headings, links, buttons (with the facts the action classifier
// uses), forms and their fields with HTML constraints, feedback
// containers; a second one reads the displayed values. Read-only: it never clicks, types or submits.
// ============================================================

export interface RawForm {
  selector: string;
  isFormElement: boolean;
  name: string | null;
  action: string | null;
  method: string;
  heading: string | null;
  fields: FieldInfo[];
  submit: ControlInfo | null;
  /** Captcha / honeypot / invisible inputs left out of `fields` */
  excludedFields: ExcludedField[];
}

export interface RawControl extends ControlInfo {
  facts: ElementFacts;
  visible: boolean;
}

export interface RawPage {
  url: string;
  title: string;
  headings: Array<{ level: number; text: string }>;
  links: Array<Omit<LinkInfo, 'sameOrigin' | 'inPage'> & { facts: ElementFacts; download: boolean }>;
  controls: RawControl[];
  forms: RawForm[];
  feedback: FeedbackInfo[];
  displayed: DisplayedValue[];
  /** Signature of the visible state, for duplicate-state detection */
  signature: string[];
  elementCount: number;
}

/** Runs in the browser; keep it free of imports and closures */
function extractInPage(): Omit<RawPage, 'displayed'> {
  const clean = (s: string | null | undefined, max = 120) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const visible = (el: Element): boolean => {
    const h = el as HTMLElement;
    if (!h.getClientRects || h.getClientRects().length === 0) return false;
    const st = getComputedStyle(h);
    return st.visibility !== 'hidden' && st.display !== 'none' && st.opacity !== '0';
  };
  // Inputs a person never fills: captcha tokens, honeypots (bot traps) and fields that are present but not perceivable
  const nonUserField = (el: Element): string | null => {
    const sig = `${el.getAttribute('name') ?? ''} ${el.id} ${el.getAttribute('class') ?? ''}`;
    if (/captcha|turnstile/i.test(sig)) return 'ô captcha (do dịch vụ chống bot điền), không phải ô cho người dùng';
    if (/honey|(^|[\s\[_-])hp([\s\]_-]|$)|ohnohoney|ak_hp/i.test(sig)) return 'ô bẫy bot (honeypot): người dùng thật không thấy và không điền';
    if (el.closest('[aria-hidden="true"]')) return 'ô bị ẩn khỏi người dùng (aria-hidden)';
    const r = (el as HTMLElement).getBoundingClientRect();
    const st = getComputedStyle(el as HTMLElement);
    if (r.width <= 2 || r.height <= 2 || /rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)/.test(st.clip)) return 'ô có kích thước 0–2px hoặc bị cắt (ẩn bằng CSS)';
    if (r.right <= 0 || r.bottom <= 0 || r.left < -1000 || r.top < -1000) return 'ô nằm ngoài màn hình (ẩn bằng CSS)';
    if (el.getAttribute('tabindex') === '-1' && (el.getAttribute('autocomplete') ?? '').toLowerCase() === 'off') return 'ô không thể chọn bằng bàn phím và tắt tự điền (dấu hiệu honeypot)';
    return null;
  };
  const esc = (s: string) => ((window as any).CSS?.escape ? (window as any).CSS.escape(s) : s.replace(/([^a-zA-Z0-9_-])/g, '\\$1'));
  const unique = (sel: string) => {
    try {
      return document.querySelectorAll(sel).length === 1;
    } catch {
      return false;
    }
  };
  const selectorOf = (el: Element): string => {
    const tag = el.tagName.toLowerCase();
    if (el.id && unique(`#${esc(el.id)}`)) return `#${esc(el.id)}`;
    const name = el.getAttribute('name');
    if (name && unique(`${tag}[name="${name}"]`)) return `${tag}[name="${name}"]`;
    const parts: string[] = [];
    let cur: Element | null = el;
    while (cur && cur !== document.body && parts.length < 6) {
      const t = cur.tagName.toLowerCase();
      if (cur.id && unique(`#${esc(cur.id)}`)) {
        parts.unshift(`#${esc(cur.id)}`);
        break;
      }
      const parent: Element | null = cur.parentElement;
      const same = parent ? Array.from(parent.children).filter((c) => c.tagName === cur!.tagName) : [];
      parts.unshift(same.length > 1 ? `${t}:nth-of-type(${same.indexOf(cur) + 1})` : t);
      cur = parent;
    }
    return parts.join(' > ');
  };
  const labelOf = (el: Element): string | null => {
    const id = el.id;
    if (id) {
      const l = document.querySelector(`label[for="${id.replace(/"/g, '\\"')}"]`);
      if (l) return clean(l.textContent);
    }
    const wrap = el.closest('label');
    if (wrap) return clean(wrap.textContent);
    const aria = el.getAttribute('aria-label');
    if (aria) return clean(aria);
    const by = el.getAttribute('aria-labelledby');
    if (by) return clean(by.split(/\s+/).map((x) => document.getElementById(x)?.textContent ?? '').join(' '));
    return null;
  };
  const num = (v: string | null) => (v === null || v === '' || isNaN(Number(v)) || Number(v) < 0 ? null : Number(v));
  const factsOf = (el: Element): ElementFacts => {
    const h = el as HTMLInputElement;
    const form = (el as HTMLButtonElement).form ?? el.closest('form');
    return {
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') ?? undefined,
      type: el.getAttribute('type') ?? undefined,
      text: clean(el.textContent, 200) || undefined,
      ariaLabel: el.getAttribute('aria-label') ?? undefined,
      title: el.getAttribute('title') ?? undefined,
      value: el.tagName === 'INPUT' ? h.value || undefined : undefined,
      id: el.id || undefined,
      name: el.getAttribute('name') ?? undefined,
      href: el.getAttribute('href') ?? undefined,
      hasDownloadAttr: el.hasAttribute('download'),
      formAction: form?.getAttribute('action') ?? undefined,
    };
  };
  const fieldOf = (el: Element): FieldInfo => {
    const tag = el.tagName.toLowerCase();
    const h = el as HTMLInputElement;
    const type = tag === 'input' ? (el.getAttribute('type') ?? 'text').toLowerCase() : tag;
    const options =
      tag === 'select'
        ? Array.from((el as HTMLSelectElement).options).map((o) => ({ value: o.value, text: clean(o.textContent, 60) }))
        : type === 'checkbox' || type === 'radio'
          ? [{ value: h.value, text: labelOf(el) ?? h.value }]
          : [];
    return {
      selector: selectorOf(el),
      tag,
      type,
      name: el.getAttribute('name'),
      id: el.id || null,
      label: labelOf(el),
      placeholder: el.getAttribute('placeholder'),
      required: h.required === true || el.getAttribute('aria-required') === 'true',
      pattern: el.getAttribute('pattern'),
      minLength: num(el.getAttribute('minlength')),
      maxLength: num(el.getAttribute('maxlength')),
      min: el.getAttribute('min'),
      max: el.getAttribute('max'),
      step: el.getAttribute('step'),
      options,
      autocomplete: el.getAttribute('autocomplete'),
      checked: type === 'checkbox' || type === 'radio' ? h.checked : null,
    };
  };
  const isSubmit = (el: Element) => {
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') ?? '').toLowerCase();
    if (tag === 'input') return type === 'submit' || type === 'image';
    if (tag === 'button') return (type === '' || type === 'submit') && !!el.closest('form');
    return false;
  };
  const controlOf = (el: Element): RawControl => ({
    selector: selectorOf(el),
    tag: el.tagName.toLowerCase(),
    type: el.getAttribute('type'),
    label: clean(el.textContent) || clean(el.getAttribute('aria-label')) || clean((el as HTMLInputElement).value) || clean(el.getAttribute('title')) || selectorOf(el),
    role: el.getAttribute('role'),
    submitsForm: isSubmit(el),
    href: el.getAttribute('href'),
    facts: factsOf(el),
    visible: visible(el),
  });

  const headings = Array.from(document.querySelectorAll('h1,h2,h3'))
    .filter(visible)
    .map((h) => ({ level: Number(h.tagName[1]), text: clean(h.textContent) }))
    .filter((h) => h.text);

  const links = Array.from(document.querySelectorAll('a[href]'))
    .filter(visible)
    .map((a) => ({
      href: (a as HTMLAnchorElement).href,
      text: clean(a.textContent) || clean(a.getAttribute('aria-label')) || clean(a.getAttribute('title')),
      selector: selectorOf(a),
      facts: factsOf(a),
      download: a.hasAttribute('download'),
    }));

  const controls = Array.from(
    document.querySelectorAll('button, input[type=submit], input[type=button], input[type=reset], input[type=image], [role=button], [role=tab], [aria-expanded]')
  )
    .filter((el) => el.tagName !== 'A' || !(el as HTMLAnchorElement).getAttribute('href') || (el as HTMLAnchorElement).getAttribute('href') === '#')
    .filter(visible)
    .map(controlOf);

  const fieldSel = 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]), textarea, select';
  const forms: RawForm[] = [];
  const headingNear = (el: Element): string | null => {
    const legend = el.querySelector('legend, h1, h2, h3, h4');
    if (legend) return clean(legend.textContent);
    let prev: Element | null = el.previousElementSibling;
    for (let i = 0; prev && i < 3; i++, prev = prev.previousElementSibling) {
      if (/^H[1-4]$/.test(prev.tagName)) return clean(prev.textContent);
    }
    const parentHeading = el.parentElement?.querySelector('h1, h2, h3');
    return parentHeading ? clean(parentHeading.textContent) : null;
  };
  const splitFields = (els: Element[]) => {
    const keep: Element[] = [];
    const excluded: ExcludedField[] = [];
    for (const el of els) {
      const why = nonUserField(el);
      if (why) excluded.push({ selector: selectorOf(el), name: el.getAttribute('name'), reason: why });
      else keep.push(el);
    }
    return { keep, excluded };
  };
  for (const f of Array.from(document.querySelectorAll('form'))) {
    const { keep: fields, excluded } = splitFields(Array.from(f.querySelectorAll(fieldSel)).filter(visible));
    if (!fields.length || !visible(f)) continue;
    const submitEl = Array.from(f.querySelectorAll('button, input[type=submit], input[type=image]')).find(isSubmit) ?? null;
    forms.push({
      selector: selectorOf(f),
      isFormElement: true,
      name: f.getAttribute('name') ?? f.id ?? null,
      action: f.getAttribute('action'),
      method: (f.getAttribute('method') ?? 'get').toLowerCase(),
      heading: headingNear(f),
      fields: fields.map(fieldOf),
      submit: submitEl ? controlOf(submitEl) : null,
      excludedFields: excluded,
    });
  }
  // Fields outside any <form>, grouped by their nearest common container (SPA style)
  const orphanSplit = splitFields(Array.from(document.querySelectorAll(fieldSel)).filter((el) => !el.closest('form') && visible(el)));
  const orphans = orphanSplit.keep;
  const groups = new Map<Element, Element[]>();
  for (const el of orphans) {
    let box: Element | null = el.parentElement;
    while (box && box !== document.body && box.querySelectorAll(fieldSel).length < 2 && !box.querySelector('button')) box = box.parentElement;
    const key = box ?? document.body;
    groups.set(key, [...(groups.get(key) ?? []), el]);
  }
  for (const [box, fields] of groups) {
    const btn = Array.from(box.querySelectorAll('button, input[type=button], input[type=submit]')).find(visible) ?? null;
    forms.push({
      selector: selectorOf(box),
      isFormElement: false,
      name: box.id || null,
      action: null,
      method: 'none',
      heading: headingNear(box),
      fields: fields.map(fieldOf),
      submit: btn ? { ...controlOf(btn), submitsForm: true } : null,
      excludedFields: orphanSplit.excluded.filter((x) => {
        try {
          return box.contains(document.querySelector(x.selector));
        } catch {
          return false;
        }
      }),
    });
  }

  const feedbackSel =
    '[role=alert], [role=status], [aria-live], .error, .errors, .alert, .toast, .flash, .message, .notice, [class*="error" i], [id*="error" i], [id*="message" i], [class*="feedback" i], .invalid-feedback';
  const feedback = Array.from(document.querySelectorAll(feedbackSel))
    .filter((el) => !['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'SCRIPT', 'STYLE'].includes(el.tagName))
    .slice(0, 20)
    .map((el) => ({ selector: selectorOf(el), role: el.getAttribute('role'), text: clean(el.textContent, 160), visible: visible(el) }));

  const signature = [
    ...headings.map((h) => `h${h.level}:${h.text}`),
    ...controls.map((c) => `c:${c.selector}`),
    ...forms.flatMap((f) => f.fields.map((x) => `f:${x.selector}`)),
    ...feedback.filter((x) => x.visible && x.text).map((x) => `m:${x.text}`),
    ...links.map((l) => `a:${l.href}`),
  ];
  return {
    url: location.href,
    title: document.title,
    headings,
    links,
    controls,
    forms,
    feedback,
    signature,
    elementCount: controls.length + links.length + forms.reduce((n, f) => n + f.fields.length, 0),
  };
}

/** Not part of the state signature: a changed value alone is not a new page state */
export async function extractPage(page: Page): Promise<RawPage> {
  const raw = await page.evaluate(extractInPage);
  const signals = await new ContentDomObserver().observePageSignals(page);
  return { ...raw, displayed: signals.filter(isContentSignal).map((s) => ({ selector: s.selector, tag: s.tag, text: s.text ?? '' })) };
}
