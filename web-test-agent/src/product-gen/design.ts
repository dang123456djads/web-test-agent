import { createHash } from 'crypto';
import type { RawGeneratedAssertion, RawGeneratedScenario, RawGeneratedStep } from '../generator/types';
import type { FieldInfo, FormInfo, SiteMap } from '../explorer/sitemap/model';
import { observedSubmitFeedback } from './context';

// ============================================================
// Deterministic test design – web-test-agent / src/product-gen/design.ts
// From the site map's forms, equivalence classes and boundary values
// derived from each field's type and HTML constraints:
//   required missing, all fields empty, malformed e-mail, too short / at
//   minlength, at / over maxlength, pattern violation, number below min /
//   at min / at max / above max, every select option, checkbox checked /
//   unchecked, and the success path.
// Each case has its data, steps, an oracle using only the four supported
// assertion types and an explicit oracle confidence:
//   - user-supplied expected outcomes (structured assertions) -> high;
//   - feedback the crawler saw appear after submitting this form -> medium
//     (element_visible), or high with its observed text for the case that
//     reproduces the observation (all fields empty);
//   - HTML constraint the browser enforces -> low (url_contains: the page
//     is not left);
//   - success path without expected outcomes: no_error, flagged
//     outcome_unobservable, low (the RQ1 rule).
// Credentials (identity + password of login / register forms) are never
// invented: positive cases that need them are only designed from
// user-supplied testData, otherwise they are listed as "needs credentials".
// No message wording is invented.
// ============================================================

export type Technique =
  | 'required-missing'
  | 'all-empty'
  | 'format-email'
  | 'length-min'
  | 'length-max'
  | 'pattern'
  | 'number-range'
  | 'select-option'
  | 'checkbox'
  | 'success-path';

export interface UserExpectations {
  /** Assertions that hold after a successful submit (user-supplied) */
  success?: RawGeneratedAssertion[];
  /** Assertions that hold after a rejected submit (user-supplied) */
  failure?: RawGeneratedAssertion[];
}

export interface DesignOptions {
  /** User-supplied values by field selector, id, name or label (e.g. credentials); never invented */
  testData?: Record<string, string>;
  expected?: UserExpectations;
  /** Cap per form, after de-duplication. Default 40 */
  maxCasesPerForm?: number;
}

export interface DesignedCase {
  caseId: string;
  formId: string;
  formKind: string;
  technique: Technique;
  field: string | null;
  /** Plain Vietnamese: what this case checks and why the oracle is what it is */
  rationale: string;
  raw: RawGeneratedScenario;
  /**
   * Real selector per step order, where the step's target_description is a
   * description the validator can ground (name / label / button text) instead of the selector
   */
  locators: Record<number, string>;
}

export interface SkippedDesign {
  formId: string;
  reason: string;
}

const CREDENTIAL_KINDS = new Set(['login', 'register']);

const labelOf = (f: FieldInfo) => f.label || f.placeholder || f.name || f.id || f.selector;

function isCredentialField(form: FormInfo, f: FieldInfo): boolean {
  if (!CREDENTIAL_KINDS.has(form.classification.kind)) return false;
  if (f.type === 'password') return true;
  if (f.type === 'email') return true;
  return /user|email|login|tai khoan|ten dang nhap|username|e-mail/i.test(`${f.name ?? ''} ${f.id ?? ''} ${f.label ?? ''} ${f.placeholder ?? ''}`);
}

function userValue(f: FieldInfo, data: Record<string, string> = {}): string | undefined {
  for (const k of [f.selector, f.id, f.name, f.label, f.id ? `#${f.id}` : null]) if (k && data[k] !== undefined) return data[k];
  return undefined;
}

const fit = (s: string, f: FieldInfo) => {
  let v = s;
  if (f.minLength !== null && v.length < f.minLength) v = v.padEnd(f.minLength, 'a');
  if (f.maxLength !== null && v.length > f.maxLength) v = v.slice(0, f.maxLength);
  return v;
};

/** A valid value for a non-credential field; null when it cannot be derived without inventing */
export function baselineValue(form: FormInfo, f: FieldInfo, data?: Record<string, string>): string | null {
  const given = userValue(f, data);
  if (given !== undefined) return given;
  if (isCredentialField(form, f)) return null;
  switch (f.type) {
    case 'email':
      return 'kiem.thu@example.com';
    case 'number': {
      const min = f.min !== null && f.min !== '' ? Number(f.min) : null;
      const max = f.max !== null && f.max !== '' ? Number(f.max) : null;
      // the middle of [min, max], so the boundary values stay distinct cases
      if (min !== null && Number.isFinite(min) && max !== null && Number.isFinite(max)) return String(Math.floor((min + max) / 2));
      if (min !== null && Number.isFinite(min)) return String(min + 1);
      if (max !== null && Number.isFinite(max)) return String(max - 1);
      return '1';
    }
    case 'tel':
      return '0900000000';
    case 'url':
      return 'https://example.com/';
    case 'date':
      return '2026-01-15';
    case 'select': {
      const opt = f.options.find((o) => o.value !== '');
      return opt ? opt.value : null;
    }
    case 'checkbox':
    case 'radio':
      return f.required ? 'checked' : '';
    case 'textarea':
      return fit('Nội dung kiểm thử tự động.', f);
    case 'password':
      return null;
    default:
      if (f.pattern) return patternSample(f.pattern, f);
      return fit('Kiểm thử', f);
  }
}

/** Try a few simple candidates against an HTML pattern; null if none fits (never guess) */
export function patternSample(pattern: string, f: FieldInfo): string | null {
  let re: RegExp;
  try {
    re = new RegExp(`^(?:${pattern})$`, 'u');
  } catch {
    return null;
  }
  const n = Math.max(f.minLength ?? 1, 1);
  for (const c of ['a'.repeat(Math.max(n, 3)), 'A'.repeat(Math.max(n, 3)), '1'.repeat(Math.max(n, 3)), 'Abc123', 'abc', '123', '12345', '123456', '0900000000', 'ABC-123']) {
    if (re.test(c) && (f.maxLength === null || c.length <= f.maxLength)) return c;
  }
  return null;
}

function violatesPattern(pattern: string): string | null {
  let re: RegExp;
  try {
    re = new RegExp(`^(?:${pattern})$`, 'u');
  } catch {
    return null;
  }
  for (const c of ['!!!', ' ', '@@@ ###', 'xyz!', '#']) if (!re.test(c)) return c;
  return null;
}

/**
 * What a step names as its target: the selector when it is an id (the validator grounds ids),
 * otherwise something the validator grounds (name attribute, label, button text); the real
 * selector then becomes the step's locator
 */
export function groundableTarget(selector: string, name: string | null, label: string | null): { target: string; locator: string | null } {
  if (/^#[A-Za-z0-9_-]+$/.test(selector)) return { target: selector, locator: null };
  if (name) return { target: `[name="${name}"]`, locator: selector };
  if (label) return { target: label, locator: selector };
  return { target: selector, locator: null };
}

function stepFor(f: FieldInfo, value: string, order: number): RawGeneratedStep | null {
  const t = groundableTarget(f.selector, f.name, f.label || f.placeholder).target;
  if (f.type === 'checkbox' || f.type === 'radio') {
    if (value !== 'checked') return null;
    return { order, action: { type: 'click', target_description: t }, targetDescription: `Chọn "${labelOf(f)}"` };
  }
  if (f.type === 'select') return { order, action: { type: 'select', target_description: t, value }, targetDescription: `Chọn "${labelOf(f)}"` };
  return { order, action: { type: 'fill', target_description: t, value }, targetDescription: `Nhập "${labelOf(f)}"` };
}

interface Oracle {
  assertions: RawGeneratedAssertion[];
  confidence: 'high' | 'medium' | 'low';
  reason: string;
  flags: string[];
}

function pagePath(url: string): string {
  try {
    const u = new URL(url);
    return u.protocol === 'file:' ? u.pathname.split('/').pop() || u.pathname : u.pathname || '/';
  } catch {
    return url;
  }
}

function negativeOracle(map: SiteMap, form: FormInfo, opts: DesignOptions, reproducesObservation: boolean, constraintBlocks: boolean): Oracle {
  if (opts.expected?.failure?.length) {
    return { assertions: opts.expected.failure, confidence: 'high', reason: 'Kết quả mong đợi khi bị từ chối do người dùng cung cấp.', flags: [] };
  }
  const seen = observedSubmitFeedback(map, form);
  if (seen && reproducesObservation) {
    return {
      assertions: [
        { type: 'element_visible', target: seen.selector, description: `Vùng thông báo ${seen.selector} hiện ra` },
        { type: 'element_text', target: seen.selector, expected: seen.text, description: `Thông báo đúng như đã quan sát khi khám phá` },
      ],
      confidence: 'high',
      reason: `Lúc khám phá, gửi form trống làm ${seen.selector} hiện "${seen.text}"; ca này lặp lại đúng thao tác đó.`,
      flags: [],
    };
  }
  if (seen) {
    return {
      assertions: [{ type: 'element_visible', target: seen.selector, description: `Vùng thông báo ${seen.selector} hiện ra` }],
      confidence: 'medium',
      reason: `Vùng thông báo ${seen.selector} đã được thấy hiện ra khi gửi form lúc khám phá; nội dung thông báo cho trường hợp này chưa biết nên không kiểm tra chữ.`,
      flags: [],
    };
  }
  if (constraintBlocks) {
    return {
      assertions: [{ type: 'url_contains', expected: pagePath(form.url), description: 'Vẫn ở trang của form (trình duyệt chặn gửi)' }],
      confidence: 'low',
      reason: 'Ràng buộc HTML (required / type / pattern / min-max / độ dài) làm trình duyệt chặn gửi form; chỉ kiểm tra được là không rời trang.',
      flags: [],
    };
  }
  return {
    assertions: [{ type: 'url_contains', expected: pagePath(form.url), description: 'Vẫn ở trang của form' }],
    confidence: 'low',
    reason: 'Không có ràng buộc HTML và chưa thấy vùng thông báo nào: không quan sát được phản hồi lỗi.',
    flags: ['outcome_unobservable'],
  };
}

function positiveOracle(opts: DesignOptions): Oracle {
  if (opts.expected?.success?.length) {
    return { assertions: opts.expected.success, confidence: 'high', reason: 'Kết quả mong đợi khi thành công do người dùng cung cấp.', flags: [] };
  }
  return {
    assertions: [{ type: 'no_error', description: 'Không có thông báo lỗi hiển thị' }],
    confidence: 'low',
    reason: 'Chưa có kết quả mong đợi do người dùng cung cấp: chỉ kiểm tra không có lỗi (outcome_unobservable, như quy tắc RQ1).',
    flags: ['outcome_unobservable'],
  };
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);

export function designForForm(map: SiteMap, form: FormInfo, opts: DesignOptions = {}): { cases: DesignedCase[]; skipped: SkippedDesign[] } {
  const skipped: SkippedDesign[] = [];
  const fields = form.fields.filter((f) => !['hidden', 'submit', 'button', 'reset', 'image'].includes(f.type) && !/recaptcha|captcha|honeypot/i.test(`${f.name ?? ''} ${f.id ?? ''}`));
  if (!form.submit) {
    skipped.push({ formId: form.formId, reason: 'Form không có nút gửi; không thiết kế ca kiểm thử.' });
    return { cases: [], skipped };
  }
  const base = new Map<FieldInfo, string | null>(fields.map((f) => [f, baselineValue(form, f, opts.testData)]));
  const missingCreds = fields.filter((f) => base.get(f) === null && isCredentialField(form, f));
  // Name prefix: the form type; for unclassified forms its heading
  const kindName = ({ login: 'Đăng nhập', register: 'Đăng ký', search: 'Tìm kiếm', contact: 'Liên hệ' } as Record<string, string>)[form.classification.kind];
  const formName = kindName ?? (form.heading ? `Form "${form.heading}"` : 'Form');
  const cases: DesignedCase[] = [];
  const keys = new Set<string>();

  const build = (
    technique: Technique,
    field: FieldInfo | null,
    name: string,
    values: Map<FieldInfo, string | null>,
    category: RawGeneratedScenario['category'],
    isPositive: boolean,
    oracle: Oracle,
    rationale: string
  ) => {
    const steps: RawGeneratedStep[] = [];
    const locators: Record<number, string> = {};
    for (const f of fields) {
      const v = values.get(f);
      if (v === null || v === undefined) {
        // a field without a usable value: leave it untouched
        continue;
      }
      if (v === '' && f.type !== 'checkbox' && f.type !== 'radio' && f.type !== 'select') {
        if (category === 'negative_empty') {
          const g = groundableTarget(f.selector, f.name, f.label || f.placeholder);
          if (g.locator) locators[steps.length + 1] = g.locator;
          steps.push({ order: steps.length + 1, action: { type: 'fill', target_description: g.target, value: '' }, targetDescription: `Để trống "${labelOf(f)}"` });
        }
        continue;
      }
      const s = stepFor(f, v, steps.length + 1);
      if (s) {
        const g = groundableTarget(f.selector, f.name, f.label || f.placeholder);
        if (g.locator) locators[s.order] = g.locator;
        steps.push(s);
      }
    }
    const sub = groundableTarget(form.submit!.selector, null, form.submit!.label);
    if (sub.locator) locators[steps.length + 1] = sub.locator;
    steps.push({ order: steps.length + 1, action: { type: 'click', target_description: sub.target }, targetDescription: `Bấm "${form.submit!.label}"` });
    const key = JSON.stringify(steps.map((s) => [s.action.type, s.action.target_description, s.action.value ?? null]));
    // same data as an earlier case (often the success path): the same test, not designed twice
    if (keys.has(key)) return;
    keys.add(key);
    const raw: RawGeneratedScenario = {
      name: `[${formName}] ${name}`,
      description: rationale,
      category,
      isPositive,
      preconditions: [],
      steps,
      assertions: oracle.assertions,
      oracle_confidence: oracle.confidence,
      oracle_confidence_reason: oracle.reason,
      validationFlags: [...oracle.flags],
    };
    cases.push({ caseId: hash(`${form.formId}|${key}`), formId: form.formId, formKind: form.classification.kind, technique, field: field?.selector ?? null, rationale: `${rationale} ${oracle.reason}`, raw, locators });
  };

  const withValue = (f: FieldInfo, v: string | null) => {
    const m = new Map(base);
    m.set(f, v);
    return m;
  };
  // Other fields of a negative case: credentials stay empty-free placeholders only for negative cases
  const negativeBase = (except: FieldInfo | null) => {
    const m = new Map(base);
    for (const f of fields) {
      if (f === except) continue;
      if (m.get(f) === null && isCredentialField(form, f)) m.set(f, f.type === 'password' ? 'sai-mat-khau-1' : f.type === 'email' ? 'khong-ton-tai@example.com' : 'nguoi-dung-khong-ton-tai');
    }
    return m;
  };

  // 1. Success path first: every variant identical to it is the same test (credentials only from testData)
  if (missingCreds.length) {
    skipped.push({ formId: form.formId, reason: `Ca thành công cần tài khoản do người dùng cung cấp (${missingCreds.map(labelOf).join(', ')}); không tự đặt ra.` });
  } else if ([...base.values()].every((v) => v !== null)) {
    build('success-path', null, 'Điền dữ liệu hợp lệ rồi gửi', new Map(base), 'positive', true, positiveOracle(opts), 'Lớp hợp lệ của mọi ô.');
  } else {
    skipped.push({ formId: form.formId, reason: 'Không suy ra được giá trị hợp lệ cho mọi ô (ví dụ pattern phức tạp); không có ca thành công.' });
  }

  // 2. All fields empty (reproduces what the crawler did when it clicked submit)
  build('all-empty', null, 'Bỏ trống tất cả các ô rồi gửi', new Map(fields.map((f) => [f, ''])), 'negative_empty', false, negativeOracle(map, form, opts, true, fields.some((f) => f.required)), 'Phân lớp tương đương "rỗng" cho cả form.');

  for (const f of fields) {
    const label = labelOf(f);
    const nb = negativeBase(f);
    // 2. Required missing
    if (f.required && f.type !== 'checkbox' && f.type !== 'radio' && f.type !== 'select') {
      const m = new Map(nb);
      m.set(f, '');
      build('required-missing', f, `Bỏ trống ô bắt buộc "${label}"`, m, 'negative_empty', false, negativeOracle(map, form, opts, false, true), `"${label}" có thuộc tính required.`);
    }
    // 3. E-mail format
    if (f.type === 'email') {
      for (const bad of ['khong-phai-email', 'thieu-ten-mien@', '@example.com']) {
        const m = new Map(nb);
        m.set(f, bad);
        build('format-email', f, `"${label}" sai định dạng email: "${bad}"`, m, 'negative_invalid_input', false, negativeOracle(map, form, opts, false, true), `Lớp không hợp lệ của kiểu email.`);
      }
    }
    // 4. Length boundaries
    if (f.minLength !== null && f.minLength > 0 && f.type !== 'number') {
      const short = 'a'.repeat(f.minLength - 1);
      if (short.length > 0) build('length-min', f, `"${label}" ngắn hơn tối thiểu (${f.minLength - 1}/${f.minLength} ký tự)`, new Map(nb).set(f, short), 'negative_invalid_input', false, negativeOracle(map, form, opts, false, true), `Biên dưới minlength=${f.minLength}: giá trị ngay dưới biên.`);
      if (!isCredentialField(form, f)) build('length-min', f, `"${label}" đúng bằng tối thiểu (${f.minLength} ký tự)`, withValue(f, 'a'.repeat(f.minLength)), 'boundary', true, positiveOracle(opts), `Biên dưới minlength=${f.minLength}: giá trị đúng biên (hợp lệ).`);
    }
    if (f.maxLength !== null && f.maxLength > 0 && f.type !== 'number' && !isCredentialField(form, f)) {
      build('length-max', f, `"${label}" đúng bằng tối đa (${f.maxLength} ký tự)`, withValue(f, 'a'.repeat(f.maxLength)), 'boundary', true, positiveOracle(opts), `Biên trên maxlength=${f.maxLength}: giá trị đúng biên (hợp lệ).`);
      build('length-max', f, `"${label}" vượt tối đa (${f.maxLength + 1} ký tự, trình duyệt có thể cắt bớt)`, new Map(nb).set(f, 'a'.repeat(f.maxLength + 1)), 'boundary', false, negativeOracle(map, form, opts, false, false), `Biên trên maxlength=${f.maxLength}: giá trị ngay trên biên.`);
    }
    // 5. Pattern
    if (f.pattern) {
      const bad = violatesPattern(f.pattern);
      if (bad !== null) build('pattern', f, `"${label}" không khớp mẫu ${f.pattern}: "${bad}"`, new Map(nb).set(f, bad), 'negative_invalid_input', false, negativeOracle(map, form, opts, false, true), `Lớp không hợp lệ của pattern.`);
    }
    // 6. Number range
    if (f.type === 'number') {
      const min = f.min !== null && f.min !== '' && Number.isFinite(Number(f.min)) ? Number(f.min) : null;
      const max = f.max !== null && f.max !== '' && Number.isFinite(Number(f.max)) ? Number(f.max) : null;
      if (min !== null) {
        build('number-range', f, `"${label}" = ${min - 1} (nhỏ hơn min ${min})`, new Map(nb).set(f, String(min - 1)), 'negative_invalid_input', false, negativeOracle(map, form, opts, false, true), `Biên dưới min=${min}.`);
        build('number-range', f, `"${label}" = ${min} (bằng min)`, withValue(f, String(min)), 'boundary', true, positiveOracle(opts), `Biên dưới min=${min}, hợp lệ.`);
      }
      if (max !== null) {
        build('number-range', f, `"${label}" = ${max} (bằng max)`, withValue(f, String(max)), 'boundary', true, positiveOracle(opts), `Biên trên max=${max}, hợp lệ.`);
        build('number-range', f, `"${label}" = ${max + 1} (lớn hơn max ${max})`, new Map(nb).set(f, String(max + 1)), 'negative_invalid_input', false, negativeOracle(map, form, opts, false, true), `Biên trên max=${max}.`);
      }
      build('number-range', f, `"${label}" không phải số: "abc"`, new Map(nb).set(f, 'abc'), 'negative_invalid_input', false, negativeOracle(map, form, opts, false, true), 'Lớp không hợp lệ của kiểu number (trình duyệt không nhận chữ).');
    }
    // 7. Select options
    if (f.type === 'select') {
      // the baseline option is the success path's own value
      for (const o of f.options.filter((x) => x.value !== '')) {
        build('select-option', f, `Chọn "${o.text || o.value}" cho "${label}"`, withValue(f, o.value), 'positive', true, positiveOracle(opts), `Mỗi lựa chọn là một lớp tương đương.`);
      }
      if (f.required && f.options.some((x) => x.value === '')) {
        build('select-option', f, `Không chọn "${label}" (bắt buộc)`, new Map(nb).set(f, ''), 'negative_empty', false, negativeOracle(map, form, opts, false, true), `"${label}" bắt buộc nhưng để lựa chọn rỗng.`);
      }
    }
    // 8. Checkbox states
    if (f.type === 'checkbox') {
      build('checkbox', f, `Đánh dấu "${label}"`, withValue(f, 'checked'), 'positive', true, positiveOracle(opts), 'Trạng thái checkbox: chọn.');
      if (f.required) build('checkbox', f, `Không đánh dấu "${label}" (bắt buộc)`, new Map(nb).set(f, ''), 'negative_empty', false, negativeOracle(map, form, opts, false, true), 'Checkbox bắt buộc nhưng không chọn.');
      else build('checkbox', f, `Không đánh dấu "${label}"`, withValue(f, ''), 'positive', true, positiveOracle(opts), 'Trạng thái checkbox: không chọn.');
    }
  }

  const max = opts.maxCasesPerForm ?? 40;
  if (cases.length > max) skipped.push({ formId: form.formId, reason: `Giới hạn ${max} ca mỗi form; bỏ ${cases.length - max} ca cuối.` });
  return { cases: cases.slice(0, max), skipped };
}

export function designForSiteMap(map: SiteMap, opts: DesignOptions = {}): { cases: DesignedCase[]; skipped: SkippedDesign[] } {
  const all = map.forms.map((f) => designForForm(map, f, opts));
  return { cases: all.flatMap((x) => x.cases), skipped: all.flatMap((x) => x.skipped) };
}
