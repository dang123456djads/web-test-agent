/**
 * Unit Tests – dashboard command planner (free-text test command -> test cases)
 * Uses the real hand-written library (reference suite + external scenarios).
 */

import * as path from 'path';
import { loadLibrary, pageKey, parseCommand, planFromLibrary } from '../../src/server/command-planner';

const ROOT = path.resolve(__dirname, '../..');
const DEMO_URL = 'file:///d:/NCKH_TestWeb/web-test-agent/demo-site/index.html'; // dashboard default (lowercase drive)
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

  it('drops "positive" when the command also asks for invalid input', () => {
    expect(parseCommand('đăng nhập hợp lệ và không hợp lệ').variants).toEqual(['negative']);
  });
});

describe('pageKey', () => {
  it('matches file URLs case-insensitively and web URLs by origin + path', () => {
    expect(pageKey(DEMO_URL)).toBe(pageKey('file:///D:/NCKH_TestWeb/web-test-agent/demo-site/index.html'));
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
    const plan = planFromLibrary('kiểm thử giỏ hàng', DEMO_URL, library);
    expect(plan.source).toBe('generate');
    expect(plan.reason).toMatch(/no known feature/);
  });

  it('still accepts an exact scenario id', () => {
    expect(ids('ref-logout')).toEqual(['ref-logout']);
  });
});
