/**
 * Phase 3b Unit Tests – safety classifier, guard budgets, origins, LLM budget
 */

import { classifyElement, normalizeLabel, isActionLike } from '../../src/safety/action-classifier';
import { SafetyGuard } from '../../src/safety/safety-guard';
import { BudgetedLlmClient, BudgetExceededError } from '../../src/safety/budgeted-llm-client';
import { LLMClient } from '../../src/llm/types';

const button = (text: string, extra: object = {}) => ({ tag: 'button', text, ...extra });
const link = (text: string, href: string) => ({ tag: 'a', text, href });

describe('normalizeLabel', () => {
  it('strips Vietnamese diacritics and splits ids', () => {
    expect(normalizeLabel('Xóa tài khoản')).toBe('xoa tai khoan');
    expect(normalizeLabel('XOÁ')).toBe('xoa');
    expect(normalizeLabel('Đăng ký')).toBe('dang ky');
    expect(normalizeLabel('btnDeleteUser')).toBe('btn delete user');
    expect(normalizeLabel('remove-item_btn')).toBe('remove item btn');
  });
});

describe('classifyElement', () => {
  it.each([
    [button('Xóa tài khoản'), 'destructive'],
    [button('Delete'), 'destructive'],
    [button('🗑', { ariaLabel: 'Delete item' }), 'destructive'],
    [button('Go', { id: 'btnRemoveRow' }), 'destructive'],
    [button('Thanh toán ngay'), 'payment'],
    [button('Place order'), 'payment'],
    [button('Đăng ký'), 'account'],
    [button('Gửi bình luận'), 'publish'],
    [{ tag: 'input', type: 'submit', value: 'Send message' }, 'publish'],
    [{ tag: 'a', text: 'Báo cáo', href: 'report.pdf', hasDownloadAttr: true }, 'download'],
    [link('Hủy đơn hàng', '/orders/1/cancel'), 'destructive'],
    [link('Sign up', '#signup'), 'account'],
  ])('blocks %j as %s', (facts, category) => {
    expect(classifyElement(facts)?.category).toBe(category);
  });

  it.each([
    button('Đăng nhập'),
    button('Đăng xuất'),
    button('Tải lại dữ liệu'),
    button('+'),
    link('About', '#about'),
    link('Posts', '/blog/posts'), // publish words only matter on submit controls
    link('Share this page', '/share-info'),
    { tag: 'select', id: 'role-select' },
  ])('allows %j', (facts) => {
    expect(classifyElement(facts)).toBeNull();
  });

  it('treats the enclosing form submit label as the Enter-key action', () => {
    const facts = { tag: 'input', name: 'comment', formSubmitLabels: ['Gửi bình luận'] };
    expect(classifyElement(facts)?.category).toBe('publish');
    expect(classifyElement({ tag: 'input', name: 'q', formSubmitLabels: ['Lọc kết quả'] })).toBeNull();
  });

  it('respects blocked categories and allowLabels', () => {
    expect(classifyElement(button('Delete'), ['payment'])).toBeNull();
    expect(classifyElement(button('Remove filter'), undefined, [/^remove filter$/])).toBeNull();
    expect(classifyElement(button('Remove account'), undefined, [/^remove filter$/])?.category).toBe('destructive');
  });

  it('recognises action-like elements', () => {
    expect(isActionLike({ tag: 'a', href: 'javascript:void(0)' })).toBe(true);
    expect(isActionLike({ tag: 'a', href: '/page' })).toBe(false);
    expect(isActionLike({ tag: 'div', role: 'button' })).toBe(true);
  });
});

describe('SafetyGuard budgets', () => {
  it('refuses actions past maxActions and halts', () => {
    const g = new SafetyGuard({ maxActions: 2 });
    expect(g.consumeAction()).toBe(true);
    expect(g.consumeAction()).toBe(true);
    expect(g.consumeAction()).toBe(false);
    expect(g.halted).toBe(true);
    expect(g.haltReason).toBe('max_actions');
    expect(g.consumeLlmCall()).toBe(false); // halted guards refuse everything
    const r = g.report();
    expect(r.usage.actions).toBe(2);
    expect(r.violations.filter((v) => v.kind === 'budget')).toHaveLength(1);
  });

  it('halts on wall-clock timeout', () => {
    jest.useFakeTimers({ now: 1_000_000 });
    try {
      const g = new SafetyGuard({ maxDurationMs: 1000 });
      expect(g.checkTime()).toBe(true);
      jest.setSystemTime(1_002_000);
      expect(g.checkTime()).toBe(false);
      expect(g.haltReason).toBe('timeout');
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('SafetyGuard origins', () => {
  const g = new SafetyGuard({ startUrl: 'https://app.test/login', allowedOrigins: ['https://auth.app.test'] });

  it('allows the start origin and extra origins only', () => {
    expect(g.isNavigationAllowed('https://app.test/dashboard')).toBe(true);
    expect(g.isNavigationAllowed('https://auth.app.test/sso')).toBe(true);
    expect(g.isNavigationAllowed('https://evil.test/')).toBe(false);
    expect(g.isNavigationAllowed('http://app.test/')).toBe(false); // scheme is part of the origin
  });

  it('refuses non-web schemes', () => {
    expect(g.isNavigationAllowed('mailto:a@b.c')).toBe(false);
    expect(g.isNavigationAllowed('javascript:alert(1)')).toBe(false);
    expect(g.isNavigationAllowed('about:blank')).toBe(true);
  });

  it('treats file: as one origin', () => {
    const f = new SafetyGuard({ startUrl: 'file:///D:/site/index.html' });
    expect(f.isNavigationAllowed('file:///D:/site/other.html')).toBe(true);
    expect(f.isNavigationAllowed('https://example.com')).toBe(false);
  });
});

describe('BudgetedLlmClient', () => {
  it('refuses calls past the LLM budget with BudgetExceededError', async () => {
    const inner: LLMClient = {
      complete: jest.fn().mockResolvedValue({ content: '{}', model: 'm', usage: { inputTokens: 1, outputTokens: 1 } }),
      getEffectiveModel: () => 'fake',
    };
    const g = new SafetyGuard({ maxLlmCalls: 1 });
    const c = new BudgetedLlmClient(inner, g);
    await c.complete({ userPrompt: 'a' } as any);
    await expect(c.complete({ userPrompt: 'b' } as any)).rejects.toBeInstanceOf(BudgetExceededError);
    expect(inner.complete).toHaveBeenCalledTimes(1);
    expect(g.haltReason).toBe('max_llm_calls');
    expect(c.getEffectiveModel()).toBe('fake');
  });
});
