/**
 * Unit Tests – dashboard command planner (free-text test command -> test cases)
 * Uses the real hand-written library (reference suite + external scenarios).
 */

import * as path from 'path';
import { loadLibrary, pageKey, parseCommand, planFromLibrary } from '../../src/server/command-planner';
import { DEMO_SITE_URL } from '../../src/experiment/project-paths';

const ROOT = path.resolve(__dirname, '../..');
const DEMO_URL = DEMO_SITE_URL; // this checkout's demo site, wherever it lives
const PRACTICE_URL = 'https://practicetestautomation.com/practice-test-login/';

const library = loadLibrary(ROOT);
const ids = (command: string, url = DEMO_URL) => {
  const plan = planFromLibrary(command, url, library);
  return plan.source === 'library' ? plan.scenarios.map((s) => s.id).sort() : plan.source;
};

const LOGIN_TESTS = [
  'ref-login-empty-both',
  'ref-login-empty-password',
  'ref-login-enter-key',
  'ref-login-password-prefix',
  'ref-login-valid',
  'ref-login-wrong-email',
  'ref-login-wrong-password',
];

describe('parseCommand', () => {
  it('finds topics and case types in Vietnamese and English, ignoring diacritics and case', () => {
    expect(parseCommand('Kiểm thử ĐĂNG NHẬP sai mật khẩu')).toMatchObject({ topics: ['login'], variants: ['negative'] });
    expect(parseCommand('test logout')).toMatchObject({ topics: ['logout'], variants: [] });
    expect(parseCommand('Đăng nhập bỏ trống')).toMatchObject({ topics: ['login'], variants: ['empty'] });
    expect(parseCommand('kiểm thử toàn bộ').wantsAll).toBe(true);
  });

  it('does not read the preposition "trong" or the verb "dùng" as case types', () => {
    expect(parseCommand('kiểm thử đăng nhập trong trang chính').variants).toEqual([]);
    expect(parseCommand('dùng tài khoản để đăng nhập').variants).toEqual([]);
  });

  it('keeps "positive" next to negative wording (mixed intent), without reading "không hợp lệ" as positive', () => {
    expect(parseCommand('đăng nhập hợp lệ và không hợp lệ').variants).toEqual(['negative', 'positive']);
    expect(parseCommand('test login: tài khoản đúng, sai username, sai password')).toMatchObject({
      topics: ['login'],
      variants: ['negative', 'positive'],
    });
    expect(parseCommand('đăng nhập không hợp lệ').variants).toEqual(['negative']);
    expect(parseCommand('tài khoản không đúng').variants).toEqual(['negative']);
  });

  it('reads "đúng" as positive only in account phrases', () => {
    expect(parseCommand('đăng nhập đúng tài khoản').variants).toEqual(['positive']);
    expect(parseCommand('tai khoan dung').variants).toEqual(['positive']);
    expect(parseCommand('dung tai khoan admin de dang nhap').variants).toEqual([]);
  });

  it('recognizes features outside the library topics', () => {
    expect(parseCommand('kiểm thử giỏ hàng và thanh toán').otherFeatures).toEqual(['cart', 'payment']);
    expect(parseCommand('test register, checkout').otherFeatures).toEqual(['register', 'checkout']);
  });
});

describe('pageKey', () => {
  it('matches file URLs case-insensitively and web URLs by origin + path', () => {
    expect(pageKey(DEMO_URL.toLowerCase())).toBe(pageKey(DEMO_URL.toUpperCase().replace(/^FILE:/, 'file:')));
    expect(pageKey('https://Example.com/login/?next=1#x')).toBe(pageKey('https://example.com/login'));
  });
});

describe('planFromLibrary', () => {
  it('loads the hand-written library (15 reference + 3 external tests)', () => {
    expect(library).toHaveLength(18);
  });

  it('"Kiểm thử trang Login" runs every login test of the demo site', () => {
    expect(ids('Kiểm thử trang Login')).toEqual(LOGIN_TESTS);
  });

  it('narrows by case type', () => {
    expect(ids('đăng nhập sai')).toEqual([
      'ref-login-empty-both',
      'ref-login-empty-password',
      'ref-login-password-prefix',
      'ref-login-wrong-email',
      'ref-login-wrong-password',
    ]);
    expect(ids('đăng nhập bỏ trống')).toEqual(['ref-login-empty-both', 'ref-login-empty-password']);
    expect(ids('đăng nhập hợp lệ')).toEqual(['ref-login-enter-key', 'ref-login-valid']);
  });

  it('maps other features of the demo site', () => {
    expect(ids('test logout')).toEqual(['ref-counter-reset-after-logout', 'ref-logout']);
    expect(ids('kiểm thử bộ đếm')).toEqual(['ref-counter-decrement', 'ref-counter-increment', 'ref-counter-reset-after-logout']);
    expect(ids('vai trò')).toEqual(['ref-role-select']);
    expect(ids('điều hướng')).toEqual(['ref-nav-about', 'ref-nav-profile', 'ref-settings-back']);
    expect(ids('toàn bộ')).toHaveLength(15);
  });

  it('only uses tests written for the requested page', () => {
    expect(ids('login', PRACTICE_URL)).toEqual([
      'external-practicetest-valid-001',
      'external-practicetest-wrong-password-001',
      'external-practicetest-wrong-username-001',
    ].sort());
    expect(ids('login', 'https://example.com/')).toBe('generate');
  });

  it('falls back to LLM generation when the command names no known feature', () => {
    const plan = planFromLibrary('kiểm thử trang này', DEMO_URL, library);
    expect(plan.source).toBe('generate');
    expect(plan.reason).toMatch(/no known feature/);
    expect(plan.partial).toBe(false);
  });

  it('mixed intent runs the union: valid account plus wrong username / password', () => {
    expect(ids('test login: tài khoản đúng, sai username, sai password', PRACTICE_URL)).toEqual([
      'external-practicetest-valid-001',
      'external-practicetest-wrong-password-001',
      'external-practicetest-wrong-username-001',
    ]);
    expect(ids('đăng nhập hợp lệ và bỏ trống')).toEqual([
      'ref-login-empty-both',
      'ref-login-empty-password',
      'ref-login-enter-key',
      'ref-login-valid',
    ]);
  });
});

describe('planFromLibrary modes', () => {
  it("'library' never falls back to generation: an empty plan with the reason", () => {
    const plan = planFromLibrary('kiểm thử giỏ hàng', DEMO_URL, library, { mode: 'library' });
    expect(plan).toMatchObject({ source: 'library', mode: 'library', scenarios: [], partial: false });
    expect(plan.reason).toMatch(/library-only mode does not call the LLM/);
    expect(planFromLibrary('login', 'https://example.com/', library, { mode: 'library' }).source).toBe('library');
  });

  it("'library' still runs matching tests", () => {
    const plan = planFromLibrary('đăng xuất', DEMO_URL, library, { mode: 'library' });
    expect(plan.scenarios.map((s) => s.id).sort()).toEqual(['ref-counter-reset-after-logout', 'ref-logout']);
  });

  it("'generate' ignores the library even when it matches", () => {
    const plan = planFromLibrary('Kiểm thử trang Login', DEMO_URL, library, { mode: 'generate' });
    expect(plan).toMatchObject({ source: 'generate', mode: 'generate', scenarios: [], partial: false, uncoveredTerms: [] });
  });

  it("'auto' is the default", () => {
    expect(planFromLibrary('đăng xuất', DEMO_URL, library).mode).toBe('auto');
  });
});

describe('planFromLibrary partial coverage', () => {
  it('runs the covered part and lists features the library lacks', () => {
    const plan = planFromLibrary('kiểm thử đăng nhập và giỏ hàng', DEMO_URL, library);
    expect(plan.source).toBe('library');
    expect(plan.scenarios).toHaveLength(7);
    expect(plan).toMatchObject({ partial: true, uncoveredTerms: ['cart'] });
    expect(plan.reason).toMatch(/not covered: cart/);
  });

  it('counts a known topic with no test on this page as uncovered', () => {
    const plan = planFromLibrary('login và logout', PRACTICE_URL, library);
    expect(plan.scenarios).toHaveLength(3);
    expect(plan).toMatchObject({ partial: true, uncoveredTerms: ['logout'] });
  });

  it('is not partial when every named feature is covered', () => {
    expect(planFromLibrary('đăng nhập và đăng xuất', DEMO_URL, library)).toMatchObject({ partial: false, uncoveredTerms: [] });
  });

  it('hands a command with only uncovered features to generation in auto mode', () => {
    const plan = planFromLibrary('kiểm thử giỏ hàng', DEMO_URL, library);
    expect(plan).toMatchObject({ source: 'generate', partial: false, uncoveredTerms: ['cart'] });
  });

  it('marks library-only runs partial too', () => {
    const plan = planFromLibrary('đăng nhập, thanh toán', DEMO_URL, library, { mode: 'library' });
    expect(plan).toMatchObject({ source: 'library', partial: true, uncoveredTerms: ['payment'] });
  });

  it('still accepts an exact scenario id', () => {
    expect(ids('ref-logout')).toEqual(['ref-logout']);
  });
});

describe('planFromLibrary with several features in one command', () => {
  const FAILING_LOGINS = [
    'ref-login-empty-both',
    'ref-login-empty-password',
    'ref-login-password-prefix',
    'ref-login-wrong-email',
    'ref-login-wrong-password',
  ];
  const LOGOUT = ['ref-counter-reset-after-logout', 'ref-logout'];
  const COUNTER = ['ref-counter-decrement', 'ref-counter-increment', 'ref-counter-reset-after-logout'];
  const plan = (command: string) => planFromLibrary(command, DEMO_URL, library);

  it('applies a case type only to the feature it is written with', () => {
    // The example printed in the dashboard's command field
    expect(ids('đăng nhập sai mật khẩu, đăng xuất')).toEqual([...FAILING_LOGINS, ...LOGOUT].sort());
    expect(ids('Counter tăng, đăng nhập sai mật khẩu')).toEqual([...COUNTER, ...FAILING_LOGINS].sort());
    expect(ids('đăng nhập sai và đăng xuất')).toEqual([...FAILING_LOGINS, ...LOGOUT].sort());
    expect(ids('wrong password login then logout')).toEqual([...FAILING_LOGINS, ...LOGOUT].sort());
    expect(plan('đăng nhập sai mật khẩu, đăng xuất')).toMatchObject({ partial: false, uncoveredTerms: [] });
  });

  it('a part without a feature belongs to the feature before it', () => {
    expect(ids('đăng xuất, đăng nhập: tài khoản đúng, sai mật khẩu')).toEqual([...LOGIN_TESTS, ...LOGOUT].sort());
    expect(ids('tên đăng nhập và mật khẩu sai')).toEqual(FAILING_LOGINS);
  });

  it('a case type written before the features applies to each of them', () => {
    expect(plan('các ca sai: đăng nhập, đăng xuất')).toMatchObject({ partial: true, uncoveredTerms: ['logout (negative)'] });
    expect(ids('các ca sai: đăng nhập, đăng xuất')).toEqual(FAILING_LOGINS);
  });

  it('never drops a named feature silently: a case type without a test is reported', () => {
    const p = plan('đăng nhập, đăng xuất sai');
    expect(p.scenarios.map((s) => s.id).sort()).toEqual(LOGIN_TESTS);
    expect(p).toMatchObject({ source: 'library', partial: true, uncoveredTerms: ['logout (negative)'] });
    expect(p.reason).toMatch(/not covered: logout \(negative\)/);
    // Same without any separator
    expect(plan('đăng nhập đăng xuất sai')).toMatchObject({ partial: true, uncoveredTerms: ['logout (negative)'] });
  });

  it('a case type of an unknown feature does not narrow the known one', () => {
    expect(ids('giỏ hàng trống bỏ trống, đăng nhập')).toEqual(LOGIN_TESTS);
    expect(plan('thanh toán sai, đăng nhập')).toMatchObject({ partial: true, uncoveredTerms: ['payment'] });
  });
});
