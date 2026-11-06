/**
 * Unit Tests – healing candidates are distinct elements (src/report-v2/healing.ts)
 */

import { candidatesNote, distinctCandidates, elementKey } from '../../src/report-v2/healing';
import { renderReportV2Html } from '../../src/report-v2/html';
import { buildReportV2, EMPTY_LLM_USAGE } from '../../src/report-v2/builder';

const email = { tag: 'input', id: 'email', name: 'email', type: 'email', xpath: '/html/body/form/input[1]' };
const pass = { tag: 'input', id: 'password', name: 'password', type: 'password', xpath: '/html/body/form/input[2]' };

describe('distinct healing candidates', () => {
  it('three locators of the same element collapse into one candidate that lists the others', () => {
    const r = distinctCandidates([
      { element: email, locator: 'input[name="email"]', strategy: 'css', score: 0.81 },
      { element: email, locator: '#email', strategy: 'id', score: 0.92 },
      { element: email, locator: 'getByLabel("Email")', strategy: 'aria_label', score: 0.88 },
    ] as any);
    expect(r.distinctElements).toBe(1);
    expect(r.top).toEqual([{ locator: '#email', strategy: 'id', score: 0.92, alsoMatchedBy: ['getByLabel("Email")', 'input[name="email"]'] }]);
    expect(candidatesNote(r.distinctElements, r.top)).toBe(
      'Chỉ có 1 phần tử khớp mô tả (tìm thấy qua 3 locator khác nhau); không có phần tử thay thế nào để so sánh.'
    );
  });

  it('different elements stay separate, best first, at most 3; no note when there is a real choice', () => {
    const third = { tag: 'button', text: 'Đăng nhập', xpath: '/html/body/form/button' };
    const fourth = { tag: 'a', text: 'Quên mật khẩu', xpath: '/html/body/a' };
    const r = distinctCandidates([
      { element: pass, locator: '#password', strategy: 'id', score: 0.6 },
      { element: email, locator: '#email', strategy: 'id', score: 0.9 },
      { element: email, locator: 'input[type=email]', strategy: 'css', score: 0.7 },
      { element: third, locator: 'text=Đăng nhập', strategy: 'text', score: 0.5 },
      { element: fourth, locator: 'text=Quên mật khẩu', strategy: 'text', score: 0.4 },
    ] as any);
    expect(r.distinctElements).toBe(4);
    expect(r.top.map((c) => c.locator)).toEqual(['#email', '#password', 'text=Đăng nhập']);
    expect(r.top[0].alsoMatchedBy).toEqual(['input[type=email]']);
    expect(candidatesNote(r.distinctElements, r.top)).toBeNull();
    expect(candidatesNote(0, [])).toBe('Không có phần tử nào khớp mô tả.');
    expect(candidatesNote(undefined, r.top)).toBeNull(); // older reports
  });

  it('element identity: xpath, then css selector, then attributes + box; never the locator when an element is known', () => {
    expect(elementKey({ element: email, locator: 'x' } as any)).toBe('xpath:/html/body/form/input[1]');
    expect(elementKey({ element: { tag: 'input', css_selector: '#a' }, locator: 'y' } as any)).toBe('css:#a');
    const a = elementKey({ element: { tag: 'input', name: 'q', bounding_box: { x: 1, y: 2, width: 3, height: 4 } }, locator: 'one' } as any);
    const b = elementKey({ element: { tag: 'input', name: 'q', bounding_box: { x: 1, y: 2, width: 3, height: 4 } }, locator: 'two' } as any);
    expect(a).toBe(b);
  });

  it('the HTML report says "only one element" instead of listing it three times', () => {
    const r = distinctCandidates([
      { element: email, locator: '#email', strategy: 'id', score: 0.92 },
      { element: email, locator: 'input[name="email"]', strategy: 'css', score: 0.81 },
    ] as any);
    const report = buildReportV2({
      runId: 'r', command: 'c', source: 'library', mode: 'library', url: 'u',
      startedAt: '2026-11-06T00:00:00Z', finishedAt: '2026-11-06T00:00:01Z', commitHash: null, browserVersion: null, readOnlyNetwork: false,
      llm: EMPTY_LLM_USAGE,
      safety: { halted: false, haltReason: null, usage: { actions: 0, llmCalls: 0, elapsedMs: 0 }, limits: { maxActions: 1, maxLlmCalls: 1, maxDurationMs: 1 }, violations: [] },
      tests: [
        {
          testCaseId: 't', name: 'T', startUrl: 'u', durationMs: 0, steps: [], assertions: [], finalScreenshot: null, runError: null, failureKind: null,
          healing: [{ stepOrder: 1, oldLocator: '#email-old', newLocator: '#email', strategy: 'id', confidence: 0.92, topCandidates: r.top, distinctElements: r.distinctElements, accepted: true, reason: 'ok', usedLlm: false }],
        },
      ],
    });
    const html = renderReportV2Html(report);
    expect(html).toContain('Chỉ có 1 phần tử khớp mô tả (tìm thấy qua 2 locator khác nhau)');
    expect(html).toContain('cùng phần tử, cũng khớp qua: <code>input[name=&quot;email&quot;]</code>');
    expect(html.match(/<li><code>#email<\/code>/g)).toHaveLength(1);
  });
});
