/**
 * Unit Tests – site-map exploration (src/explorer/sitemap): form
 * classification, budgets, robots.txt, origin enforcement for links,
 * target planner, coverage, CLI arguments. Pure, no browser.
 */

import * as path from 'path';
import { classifyForm } from '../../src/explorer/sitemap/classify';
import { clampBudgets, DEFAULT_BUDGETS, linkDecision, parseRobots, robotsDisallows } from '../../src/explorer/sitemap/crawler';
import { computeCoverage, planTargets } from '../../src/explorer/sitemap/planner';
import { parseExploreArgs } from '../../src/explorer/sitemap/cli';
import { FieldInfo, FormInfo, SiteMap, SITE_MAP_VERSION } from '../../src/explorer/sitemap/model';
import { loadOriginPolicy } from '../../src/safety/origin-policy';
import { DEMO_SITE_URL } from '../../src/experiment/project-paths';

const field = (over: Partial<FieldInfo>): FieldInfo => ({
  selector: `#${over.id ?? over.name ?? 'f'}`,
  tag: 'input',
  type: 'text',
  name: null,
  id: null,
  label: null,
  placeholder: null,
  required: false,
  pattern: null,
  minLength: null,
  maxLength: null,
  min: null,
  max: null,
  step: null,
  options: [],
  autocomplete: null,
  checked: null,
  ...over,
});

const form = (fields: FieldInfo[], submit: string | null = null, heading: string | null = null) => ({
  fields,
  submit: submit ? { selector: '#s', tag: 'button', type: 'submit', label: submit, role: null, submitsForm: true, href: null } : null,
  heading,
  name: null,
  action: null,
  selector: 'form',
});

describe('form classification (deterministic, vi / en)', () => {
  it('login: one password + email or username, Vietnamese or English', () => {
    expect(classifyForm(form([field({ type: 'email', label: 'Email' }), field({ type: 'password', label: 'Mật khẩu' })], 'Đăng nhập')).kind).toBe('login');
    const en = classifyForm(form([field({ name: 'username', label: 'Username' }), field({ type: 'password', name: 'password' })], 'Submit', 'Test login'));
    expect(en.kind).toBe('login');
    expect(en.evidence).toEqual(['1 ô mật khẩu', 'ô tên đăng nhập', 'từ khoá đăng nhập: "login"']);
  });

  it('register: two password fields, or register words', () => {
    expect(classifyForm(form([field({ label: 'Full name' }), field({ type: 'email' }), field({ type: 'password' }), field({ type: 'password', label: 'Confirm password' })], 'Sign up')).kind).toBe('register');
    expect(classifyForm(form([field({ label: 'Họ tên' }), field({ type: 'email' }), field({ type: 'password' })], 'Đăng ký')).kind).toBe('register');
  });

  it('search: search input, or one text field with search words', () => {
    expect(classifyForm(form([field({ type: 'search', name: 'q' })])).kind).toBe('search');
    expect(classifyForm(form([field({ name: 'q', placeholder: 'Tìm kiếm sản phẩm' })], 'Tìm')).kind).toBe('search');
  });

  it('contact: message area with email, or contact words', () => {
    expect(classifyForm(form([field({ label: 'Họ tên' }), field({ type: 'email' }), field({ type: 'textarea', tag: 'textarea', label: 'Nội dung' })], 'Gửi')).kind).toBe('contact');
    expect(classifyForm(form([field({ type: 'textarea', tag: 'textarea', label: 'Your message' })], 'Send')).kind).toBe('contact');
  });

  it('other: nothing matches (numbers, selects, checkboxes)', () => {
    const c = classifyForm(form([field({ type: 'number', min: '1', max: '10' }), field({ type: 'select', tag: 'select' })], 'Xác nhận'));
    expect(c).toEqual({ kind: 'other', evidence: ['2 ô, không khớp quy tắc nào'] });
  });

  it('a lone password field with many other fields is not login', () => {
    expect(classifyForm(form([field({}), field({}), field({}), field({}), field({ type: 'password' })])).kind).not.toBe('login');
  });
});

describe('budgets', () => {
  it('defaults, clamps to hard limits, rejects nonsense', () => {
    expect(clampBudgets()).toEqual(DEFAULT_BUDGETS);
    expect(clampBudgets({ maxPages: 9999, maxDepth: -3, maxActions: 1e6, maxSeconds: 1, delayMs: 99999 })).toEqual({ maxPages: 50, maxDepth: 0, maxActions: 200, maxSeconds: 5, delayMs: 5000 });
    expect(clampBudgets({ maxPages: NaN as any })).toMatchObject({ maxPages: DEFAULT_BUDGETS.maxPages });
  });
});

describe('robots.txt', () => {
  const rules = parseRobots('# c\nUser-agent: Googlebot\nDisallow: /g/\n\nUser-agent: *\nDisallow: /private/\nDisallow: /tmp*\nAllow: /\nDisallow:\n');
  it('keeps only the rules for "*"', () => {
    expect(rules).toEqual(['/private/', '/tmp*']);
  });
  it('matches path prefixes', () => {
    expect(robotsDisallows(rules, 'https://x.test/private/a.html')).toBe('/private/');
    expect(robotsDisallows(rules, 'https://x.test/tmpfile')).toBe('/tmp*');
    expect(robotsDisallows(rules, 'https://x.test/public')).toBeNull();
  });
});

describe('origin enforcement for links', () => {
  const policy = loadOriginPolicy(path.resolve(__dirname, '../..'), {});
  const start = 'http://127.0.0.1:4000/index.html';
  it('a link to a non-allowed origin is never followed', () => {
    expect(linkDecision('https://example.com/', start, policy, [])).toMatchObject({ reason: 'not_allowed_origin' });
  });
  it('an allowed but different origin is not followed either (same-origin crawl)', () => {
    expect(linkDecision('https://practicetestautomation.com/', start, policy, [])).toMatchObject({ reason: 'off_origin' });
    expect(linkDecision('http://127.0.0.1:5000/x', start, policy, [])).toMatchObject({ reason: 'off_origin' });
  });
  it('other schemes and robots rules', () => {
    expect(linkDecision('mailto:a@b.c', start, policy, [])).toMatchObject({ reason: 'non_http_scheme' });
    expect(linkDecision('javascript:void(0)', start, policy, [])).toMatchObject({ reason: 'non_http_scheme' });
    expect(linkDecision('http://127.0.0.1:4000/private/x', start, policy, ['/private/'])).toMatchObject({ reason: 'robots_disallow' });
  });
  it('same origin is followed; demo-site files only inside allowed folders', () => {
    expect(linkDecision('http://127.0.0.1:4000/login.html', start, policy, [])).toBeNull();
    expect(linkDecision(DEMO_SITE_URL.replace('index.html', 'other.html'), DEMO_SITE_URL, policy, [])).toBeNull();
    expect(linkDecision('file:///C:/Windows/win.ini', DEMO_SITE_URL, policy, [])).toMatchObject({ reason: 'not_allowed_origin' });
  });
});

function siteMap(forms: FormInfo[], extra: Partial<SiteMap> = {}): SiteMap {
  return {
    version: SITE_MAP_VERSION,
    startUrl: 'http://127.0.0.1:1/index.html',
    origin: 'http://127.0.0.1:1',
    ownSite: false,
    readOnlyNetwork: true,
    startedAt: '',
    finishedAt: '',
    durationMs: 0,
    budgets: DEFAULT_BUDGETS,
    used: { pages: 1, states: 1, actions: 0, maxDepthReached: 0, seconds: 0 },
    stopReason: 'frontier_exhausted',
    requests: { total: 1, byMethod: { GET: 1 }, blocked: 0, robotsTxt: 'absent' },
    states: [
      {
        stateId: 's0',
        url: 'http://127.0.0.1:1/index.html',
        title: 'Home',
        depth: 0,
        via: { kind: 'start', fromStateId: null, label: null, selector: null },
        headings: [{ level: 1, text: 'Trang chủ' }],
        links: [{ href: 'http://127.0.0.1:1/a.html', text: 'A', selector: '#a', sameOrigin: true, inPage: false }],
        buttons: [{ selector: '#go', tag: 'button', type: 'submit', label: 'Đăng nhập', role: null, submitsForm: true, href: null }],
        formIds: forms.map((f) => f.formId),
        feedback: [],
        elementCount: 4,
      },
    ],
    forms,
    skipped: [{ kind: 'control', target: 'Xoá tài khoản', reason: 'dangerous_control', detail: 'nhóm rủi ro "destructive"', stateId: 's0' }],
    duplicateStates: 0,
    safety: { halted: false, haltReason: null, usage: { actions: 0, llmCalls: 0, elapsedMs: 0 }, limits: { maxActions: 1, maxLlmCalls: 0, maxDurationMs: 1 }, violations: [] },
    coverage: { elementsDiscovered: 0, elementsExercised: 0, ratio: 0, discovered: [], exercised: [], testsCompared: [] },
    ...extra,
  };
}

const loginForm: FormInfo = {
  formId: 'f1',
  stateId: 's0',
  url: 'http://127.0.0.1:1/index.html',
  selector: '#login',
  isFormElement: true,
  name: null,
  action: null,
  method: 'post',
  heading: 'Đăng nhập',
  fields: [field({ id: 'email', type: 'email', label: 'Email', required: true }), field({ id: 'password', type: 'password', label: 'Mật khẩu', minLength: 8 })],
  submit: null,
  classification: { kind: 'login', evidence: [] },
};

describe('target planner', () => {
  const targets = planTargets(siteMap([loginForm]));

  it('login form: credential targets marked, not invented; empty-fields target needs nothing', () => {
    const cred = targets.filter((t) => t.risks.includes('needs-credentials'));
    expect(cred).toHaveLength(2);
    expect(targets.find((t) => t.requirement.startsWith('Đăng nhập khi bỏ trống'))).toMatchObject({ risks: [], priority: 'high', suggested: true });
    // no e-mail address, password or quoted message text is made up
    expect(targets.every((t) => !/@|password123|admin/.test(t.requirement))).toBe(true);
  });

  it('field rules from HTML constraints', () => {
    expect(targets.find((t) => t.kind === 'field-rules')?.requirement).toBe('Nhập giá trị sai quy tắc vào "Email" (bắt buộc, định dạng email), "Mật khẩu" (tối thiểu 8 ký tự) thì form báo lỗi và không chấp nhận.');
  });

  it('dangerous controls become non-suggested targets; order is by priority; ids are stable', () => {
    const d = targets.find((t) => t.kind === 'dangerous-control')!;
    expect(d).toMatchObject({ risks: ['dangerous'], suggested: false, priority: 'low' });
    const ranks = targets.map((t) => ({ high: 0, medium: 1, low: 2 })[t.priority]);
    expect(ranks).toEqual([...ranks].sort());
    expect(planTargets(siteMap([loginForm])).map((t) => t.id)).toEqual(targets.map((t) => t.id));
  });

  it('register / contact are dangerous (account / publish) and never suggested', () => {
    const reg = planTargets(siteMap([{ ...loginForm, formId: 'r', classification: { kind: 'register', evidence: [] } }]));
    expect(reg.find((t) => t.requirement.startsWith('Đăng ký tài khoản mới'))).toMatchObject({ suggested: false });
    const con = planTargets(siteMap([{ ...loginForm, formId: 'c', classification: { kind: 'contact', evidence: [] } }]));
    expect(con.find((t) => t.requirement.startsWith('Gửi form liên hệ với nội dung'))).toMatchObject({ suggested: false });
  });
});

describe('coverage: discovered vs exercised by tests', () => {
  it('a test step whose locator is a discovered selector on the same page exercises it', () => {
    const map = siteMap([loginForm]);
    const c = computeCoverage(map, [
      { id: 't1', name: 'login', startUrl: 'http://127.0.0.1:1/index.html', steps: [{ order: 1, action: { id: 'a', type: 'fill', target_description: '#email' }, locator: '#email' }] as any },
      { id: 't2', name: 'other page', startUrl: 'http://127.0.0.1:1/other.html', steps: [{ order: 1, action: { id: 'b', type: 'click', target_description: '#go' } }] as any },
    ]);
    expect(c.elementsDiscovered).toBe(4); // 2 fields, 1 button, 1 link
    expect(c.exercised).toEqual(['http://127.0.0.1:1/index.html|#email']);
    expect(c.ratio).toBe(0.25);
    expect(c.testsCompared).toEqual(['t1', 't2']);
  });
});

describe('explore CLI arguments', () => {
  it('parses budgets and the demo shortcut', () => {
    const a = parseExploreArgs(['--url', 'demo', '--max-pages', '3', '--delay-ms', '0']);
    expect(a.url).toBe(DEMO_SITE_URL);
    expect(a.budgets).toMatchObject({ maxPages: 3, delayMs: 0 });
    expect(() => parseExploreArgs([])).toThrow(/Usage/);
    expect(() => parseExploreArgs(['--url', 'x', '--bogus'])).toThrow(/Unknown argument/);
  });
});
