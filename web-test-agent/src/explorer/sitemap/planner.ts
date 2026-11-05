import { createHash } from 'crypto';
import type { TestCase } from '../../generator/types';
import { Coverage, CoverageElement, FieldInfo, FormInfo, PageState, SiteMap, TestTarget } from './model';

// ============================================================
// Target planner – web-test-agent / src/explorer/sitemap/planner.ts
// Turns a site map into candidate test targets, deterministically: one
// Vietnamese requirement sentence per target (also the command routed to
// the dashboard's test planner), what it refers to, risk flags and a
// priority. Targets that need credentials or test data are marked, never
// filled in: no credentials and no exact message wording are invented.
// Also: coverage of discovered elements by a set of test cases.
// ============================================================

const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 12);

const fieldName = (f: FieldInfo) => f.label || f.placeholder || f.name || f.id || f.selector;

function formLabel(form: FormInfo): string {
  return form.heading ? `form "${form.heading}"` : `form ${form.selector}`;
}

function ref(state: PageState | undefined, form: FormInfo | null, selector: string | null, label: string | null) {
  return { stateId: state?.stateId ?? form?.stateId ?? '', url: state?.url ?? form?.url ?? '', formId: form?.formId ?? null, selector, label };
}

function formTargets(form: FormInfo, state: PageState | undefined, writesAllowed: boolean): TestTarget[] {
  const out: TestTarget[] = [];
  const add = (key: string, t: Omit<TestTarget, 'id' | 'refersTo' | 'suggested'> & { suggested?: boolean }) =>
    out.push({ id: hash(`${form.formId}|${key}`), refersTo: ref(state, form, form.selector, form.heading), suggested: t.suggested ?? !t.risks.includes('dangerous'), ...t });
  const writeNote = writesAllowed ? '' : ' Site không phải của dự án: mạng chỉ đọc nên form sẽ không thật sự được gửi.';
  switch (form.classification.kind) {
    case 'login':
      add('login-valid', {
        kind: 'form',
        requirement: 'Đăng nhập với tài khoản hợp lệ thì vào được trang sau đăng nhập.',
        risks: ['needs-credentials'],
        priority: 'high',
        rationale: `Luồng chính của ${formLabel(form)}; cần tài khoản thật do người dùng cung cấp.${writeNote}`,
      });
      add('login-wrong', {
        kind: 'form',
        requirement: 'Đăng nhập sai mật khẩu thì hiển thị thông báo lỗi.',
        risks: ['needs-credentials'],
        priority: 'high',
        rationale: 'Đường lỗi quan trọng nhất của form đăng nhập; cần ít nhất một tên đăng nhập hợp lệ.',
      });
      add('login-empty', {
        kind: 'form',
        requirement: 'Đăng nhập khi bỏ trống email và mật khẩu thì hiển thị thông báo yêu cầu nhập.',
        risks: [],
        priority: 'high',
        rationale: 'Không cần dữ liệu thật; kiểm tra phần kiểm tra dữ liệu đầu vào của form.',
      });
      break;
    case 'register':
      add('register', {
        kind: 'form',
        requirement: 'Đăng ký tài khoản mới với dữ liệu hợp lệ thì tạo được tài khoản.',
        risks: ['dangerous', 'needs-test-data'],
        priority: 'medium',
        rationale: 'Tạo tài khoản là thao tác có tác dụng phụ (nhóm "account"); chỉ chạy trên site của dự án với dữ liệu thử.',
      });
      add('register-empty', {
        kind: 'form',
        requirement: 'Đăng ký khi bỏ trống các ô bắt buộc thì hiển thị thông báo lỗi.',
        risks: [],
        priority: 'medium',
        rationale: 'Không tạo tài khoản; kiểm tra các ô bắt buộc.',
      });
      break;
    case 'search':
      add('search', {
        kind: 'form',
        requirement: 'Tìm kiếm với một từ khoá thì hiển thị kết quả liên quan.',
        risks: ['needs-test-data'],
        priority: 'medium',
        rationale: 'Cần một từ khoá biết chắc có kết quả trên site.',
      });
      add('search-empty', {
        kind: 'form',
        requirement: 'Tìm kiếm với từ khoá rỗng thì trang không lỗi.',
        risks: [],
        priority: 'low',
        rationale: 'Không cần dữ liệu; kiểm tra trường hợp biên.',
      });
      break;
    case 'contact':
      add('contact', {
        kind: 'form',
        requirement: 'Gửi form liên hệ với nội dung hợp lệ thì hiển thị xác nhận đã gửi.',
        risks: ['dangerous', 'needs-test-data'],
        priority: 'medium',
        rationale: 'Gửi tin nhắn là thao tác công bố (nhóm "publish"); chỉ chạy trên site của dự án.',
      });
      add('contact-empty', {
        kind: 'form',
        requirement: 'Gửi form liên hệ khi bỏ trống các ô bắt buộc thì hiển thị thông báo lỗi.',
        risks: [],
        priority: 'medium',
        rationale: 'Kiểm tra các ô bắt buộc.',
      });
      break;
    default:
      add('other', {
        kind: 'form',
        requirement: `Điền ${formLabel(form)} với dữ liệu hợp lệ thì trang phản hồi không lỗi.`,
        risks: ['needs-test-data'],
        priority: 'low',
        rationale: 'Form chưa phân loại được; cần người dùng mô tả kết quả mong đợi.',
      });
  }
  // Field rules from the HTML constraints (deterministic test design in product-gen uses the same facts)
  const constrained = form.fields.filter((f) => f.required || f.pattern || f.minLength !== null || f.maxLength !== null || f.min !== null || f.max !== null || f.type === 'email' || f.type === 'number');
  if (constrained.length) {
    const desc = constrained
      .slice(0, 4)
      .map((f) => {
        const r: string[] = [];
        if (f.required) r.push('bắt buộc');
        if (f.type === 'email') r.push('định dạng email');
        if (f.minLength !== null) r.push(`tối thiểu ${f.minLength} ký tự`);
        if (f.maxLength !== null) r.push(`tối đa ${f.maxLength} ký tự`);
        if (f.min !== null) r.push(`>= ${f.min}`);
        if (f.max !== null) r.push(`<= ${f.max}`);
        if (f.pattern) r.push('theo mẫu');
        return `"${fieldName(f)}" (${r.join(', ')})`;
      })
      .join(', ');
    add('field-rules', {
      kind: 'field-rules',
      requirement: `Nhập giá trị sai quy tắc vào ${desc} thì form báo lỗi và không chấp nhận.`,
      risks: [],
      priority: 'medium',
      rationale: `${constrained.length} ô có ràng buộc HTML (required / pattern / độ dài / min-max); sinh được ca biên mà không cần dữ liệu thật.`,
    });
  }
  return out;
}

export function planTargets(map: SiteMap): TestTarget[] {
  const byState = new Map(map.states.map((s) => [s.stateId, s]));
  const targets: TestTarget[] = [];
  const writesAllowed = !map.readOnlyNetwork;

  for (const form of map.forms) targets.push(...formTargets(form, byState.get(form.stateId), writesAllowed));

  // Pages reached by a link: they open and show their heading
  for (const s of map.states.filter((x) => x.via.kind === 'link')) {
    const h = s.headings[0]?.text ?? s.title;
    targets.push({
      id: hash(`page|${s.stateId}`),
      kind: 'navigation',
      requirement: `Bấm liên kết "${s.via.label ?? s.url}" thì mở trang "${h}".`,
      refersTo: ref(s, null, s.via.selector, s.via.label),
      risks: [],
      priority: 'medium',
      rationale: 'Liên kết cùng origin dẫn tới một trang riêng.',
      suggested: true,
    });
  }
  // In-page state changes caused by a click (tabs, toggles, validation messages…)
  for (const s of map.states.filter((x) => x.via.kind === 'click')) {
    const shown = s.feedback.find((f) => f.visible && f.text)?.text ?? s.headings[0]?.text ?? 'nội dung mới';
    targets.push({
      id: hash(`state|${s.stateId}`),
      kind: 'state-change',
      requirement: `Bấm "${s.via.label ?? s.via.selector}" thì trang hiển thị "${shown.slice(0, 80)}".`,
      refersTo: ref(s, null, s.via.selector, s.via.label),
      risks: [],
      priority: 'medium',
      rationale: 'Thao tác này làm trang đổi trạng thái khi khám phá.',
      suggested: true,
    });
  }
  // Dangerous controls the crawler skipped: listed, never suggested
  const seen = new Set<string>();
  for (const sk of map.skipped.filter((x) => x.reason === 'dangerous_control')) {
    if (seen.has(sk.target)) continue;
    seen.add(sk.target);
    const s = sk.stateId ? byState.get(sk.stateId) : undefined;
    targets.push({
      id: hash(`danger|${sk.target}`),
      kind: 'dangerous-control',
      requirement: `Thao tác nguy hiểm "${sk.target}" cần xác nhận trước khi thực hiện.`,
      refersTo: ref(s, null, null, sk.target),
      risks: ['dangerous'],
      priority: 'low',
      rationale: `Bị bỏ qua khi khám phá: ${sk.detail}`,
      suggested: false,
    });
  }
  // Start page always opens
  const start = map.states.find((s) => s.via.kind === 'start');
  if (start) {
    targets.push({
      id: hash(`start|${start.stateId}`),
      kind: 'page',
      requirement: `Trang "${start.headings[0]?.text ?? start.title}" mở được và không hiển thị lỗi.`,
      refersTo: ref(start, null, null, null),
      risks: [],
      priority: 'low',
      rationale: 'Kiểm tra khói (smoke) cho trang bắt đầu.',
      suggested: false,
    });
  }
  const rank = { high: 0, medium: 1, low: 2 };
  return targets
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rank[a.t.priority] - rank[b.t.priority] || a.i - b.i)
    .map((x) => x.t);
}

// ─── Coverage ────────────────────────────────────────────────

export function discoveredElements(map: Pick<SiteMap, 'states' | 'forms'>): CoverageElement[] {
  const out = new Map<string, CoverageElement>();
  const urlOf = (u: string) => u.split('#')[0];
  for (const f of map.forms) {
    for (const fld of f.fields) {
      const key = `${urlOf(f.url)}|${fld.selector}`;
      if (!out.has(key)) out.set(key, { key, url: urlOf(f.url), selector: fld.selector, kind: 'field', label: fieldName(fld) });
    }
  }
  for (const s of map.states) {
    for (const b of s.buttons) {
      const key = `${urlOf(s.url)}|${b.selector}`;
      if (!out.has(key)) out.set(key, { key, url: urlOf(s.url), selector: b.selector, kind: 'button', label: b.label });
    }
    for (const l of s.links.filter((x) => x.sameOrigin)) {
      const key = `${urlOf(s.url)}|${l.selector}`;
      if (!out.has(key)) out.set(key, { key, url: urlOf(s.url), selector: l.selector, kind: 'link', label: l.text });
    }
  }
  return [...out.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** Which discovered elements the given tests touch (step locator equals the element selector) */
export function computeCoverage(map: Pick<SiteMap, 'states' | 'forms'>, tests: Array<Pick<TestCase, 'id' | 'name' | 'startUrl' | 'steps'>> = []): Coverage {
  const discovered = discoveredElements(map);
  const exercised = new Set<string>();
  const urlOf = (u: string) => u.split('#')[0].split('?')[0];
  for (const t of tests) {
    const testUrl = urlOf(t.startUrl);
    for (const step of t.steps) {
      const sel = step.locator ?? step.action.target_description;
      for (const el of discovered) {
        if (el.selector === sel && urlOf(el.url) === testUrl) exercised.add(el.key);
      }
    }
  }
  return {
    elementsDiscovered: discovered.length,
    elementsExercised: exercised.size,
    ratio: discovered.length ? Math.round((exercised.size / discovered.length) * 1000) / 1000 : 0,
    discovered,
    exercised: [...exercised].sort(),
    testsCompared: tests.map((t) => t.id),
  };
}
