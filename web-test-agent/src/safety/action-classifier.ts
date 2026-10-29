// ============================================================
// Action Risk Classifier – web-test-agent / src/safety/action-classifier.ts
// Phase 3b: decides whether activating a real page element is risky
// (destructive, payment, account change, publishing, download).
//
// Works on facts read from the live DOM element (not on the planner's
// description), in English and Vietnamese (diacritics are stripped, so
// "Xóa" / "Xoá" / "xoa" all match). Fail-closed: a harmless "Remove
// filter" is blocked too; callers whitelist with `allowLabels`.
// ============================================================

export type RiskCategory = 'destructive' | 'payment' | 'account' | 'publish' | 'download';

export const ALL_RISK_CATEGORIES: readonly RiskCategory[] = ['destructive', 'payment', 'account', 'publish', 'download'];

/** Facts about the element an action would activate (read from the DOM) */
export interface ElementFacts {
  tag: string;
  role?: string;
  type?: string;
  text?: string;
  ariaLabel?: string;
  title?: string;
  value?: string;
  id?: string;
  name?: string;
  href?: string;
  hasDownloadAttr?: boolean;
  /** Labels of the submit controls of the enclosing form (Enter-key submits) */
  formSubmitLabels?: string[];
  formAction?: string;
}

export interface RiskMatch {
  category: RiskCategory;
  /** Which fact matched, e.g. `text: "xoa tai khoan"` */
  evidence: string;
}

interface Rule {
  category: RiskCategory;
  pattern: RegExp;
  /** false = only for action-like elements (buttons / submits), not plain navigation links */
  appliesToLinks: boolean;
}

const RULES: Rule[] = [
  // destructive
  { category: 'destructive', appliesToLinks: true, pattern: /\b(delete|remove|destroy|erase|purge|wipe|trash|discard)\b/ },
  { category: 'destructive', appliesToLinks: true, pattern: /\bdrop (table|database|all)\b|\b(clear|reset) (all|data|everything)\b/ },
  { category: 'destructive', appliesToLinks: true, pattern: /\bcancel (order|subscription|account|booking|plan)\b/ },
  { category: 'destructive', appliesToLinks: true, pattern: /\bxoa\b|\bgo bo\b|\bhuy (don|dang ky|tai khoan|dich vu|hop dong)\b/ },
  // payment
  { category: 'payment', appliesToLinks: true, pattern: /\b(pay|payment|checkout|check out|purchase|buy|donate|place order|order now|add funds|top up)\b/ },
  { category: 'payment', appliesToLinks: true, pattern: /\bthanh toan\b|\bdat hang\b|\bdat mua\b|\bmua (ngay|hang)\b|\bnap tien\b|\bchuyen tien\b/ },
  // account lifecycle (creating accounts is out of bounds for an autonomous agent too)
  { category: 'account', appliesToLinks: true, pattern: /\b(sign up|signup|register|create account|delete account|close account|deactivate|change password|reset password|unsubscribe)\b/ },
  { category: 'account', appliesToLinks: true, pattern: /\bdang ky\b|\btao tai khoan\b|\bdoi mat khau\b|\bkhoa tai khoan\b/ },
  // publishing / messaging: only when a control submits something
  { category: 'publish', appliesToLinks: false, pattern: /\b(send|post|publish|comment|reply|share|invite|tweet)\b|\bsubmit (review|comment|feedback)\b/ },
  { category: 'publish', appliesToLinks: false, pattern: /\bgui\b|\bdang (bai|tin)\b|\bbinh luan\b|\bchia se\b/ },
  // downloads
  { category: 'download', appliesToLinks: true, pattern: /\bdownload\b|\btai (xuong|ve)\b/ },
];

/** Lower-case, strip Vietnamese/Latin diacritics, split camelCase and ids into words */
export function normalizeLabel(raw: string): string {
  return raw
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[_\-./#?=&]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Buttons, submit inputs, role=button/menuitem, or links that are really JS buttons */
export function isActionLike(f: ElementFacts): boolean {
  const tag = f.tag.toLowerCase();
  const role = (f.role ?? '').toLowerCase();
  const type = (f.type ?? '').toLowerCase();
  if (tag === 'button' || role === 'button' || role === 'menuitem') return true;
  if (tag === 'input' && ['submit', 'button', 'image', 'reset'].includes(type)) return true;
  if (tag === 'a') return !f.href || f.href === '#' || f.href.toLowerCase().startsWith('javascript:');
  return false;
}

/**
 * Classify the risk of activating an element. Returns the first blocked
 * match, or null when the action is allowed.
 */
export function classifyElement(
  facts: ElementFacts,
  blocked: readonly RiskCategory[] = ALL_RISK_CATEGORIES,
  allowLabels: readonly RegExp[] = []
): RiskMatch | null {
  const actionLike = isActionLike(facts);

  const fields: [string, string | undefined][] = [
    ['text', facts.text],
    ['aria-label', facts.ariaLabel],
    ['title', facts.title],
    ['value', facts.value],
    ['id', facts.id],
    ['name', facts.name],
    ['href', facts.href ? hrefPath(facts.href) : undefined],
    ['form action', facts.formAction ? hrefPath(facts.formAction) : undefined],
    ...(facts.formSubmitLabels ?? []).map((l): [string, string] => ['form submit', l]),
  ];

  if (facts.hasDownloadAttr && blocked.includes('download')) {
    return { category: 'download', evidence: 'download attribute' };
  }

  for (const [field, raw] of fields) {
    if (!raw) continue;
    const label = normalizeLabel(raw).slice(0, 200);
    if (!label || allowLabels.some((re) => re.test(label))) continue;
    // Enter in a form behaves like its submit button, so form labels count as action-like
    const elementIsAction = actionLike || field.startsWith('form');
    for (const rule of RULES) {
      if (!blocked.includes(rule.category)) continue;
      if (!elementIsAction && !rule.appliesToLinks) continue;
      if (rule.pattern.test(label)) {
        return { category: rule.category, evidence: `${field}: "${label}"` };
      }
    }
  }
  return null;
}

/** Path + query of a URL (the host name is not evidence of risk) */
function hrefPath(href: string): string {
  try {
    const u = new URL(href, 'http://local.invalid');
    return `${u.pathname} ${u.search}`;
  } catch {
    return href;
  }
}
