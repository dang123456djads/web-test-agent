/**
 * Unit Tests – report v2 (src/report-v2): builder verdicts and reasons,
 * JUnit export, HTML page, compare with the previous run, LLM usage
 * recorder, run-cli arguments. Pure, no browser.
 */

import * as fs from 'fs';
import * as path from 'path';
import { buildReportV2, CollectedTest, decideVerdict, EMPTY_LLM_USAGE, explainError, failedFirst, ReportV2Input, safetyRule } from '../../src/report-v2/builder';
import { toJUnitXml, xmlEscape } from '../../src/report-v2/junit';
import { renderReportV2Html } from '../../src/report-v2/html';
import { compareWithPrevious } from '../../src/report-v2/compare';
import { LlmUsageRecorder } from '../../src/report-v2/llm-usage';
import { isSafeRunId, loadReportV2, reportDirOf, writeReportV2 } from '../../src/report-v2/writer';
import { looksLikeSelector } from '../../src/report-v2/evidence';
import { ReportV2Schema, StepV2 } from '../../src/report-v2/model';
import { parseRunArgs, reproduceArgs } from '../../src/server/run-cli';
import { LLMClient } from '../../src/llm/types';
import { uniqueTempDir } from '../helpers/temp-dir';

const step = (order: number, outcome: StepV2['outcome'], extra: Partial<StepV2> = {}): StepV2 => ({
  order,
  action: 'click',
  target: `#b${order}`,
  locator: `#b${order}`,
  value: null,
  outcome,
  startedAt: '2026-11-05T10:00:00.000Z',
  durationMs: 10,
  urlBefore: 'http://x/',
  urlAfter: 'http://x/',
  error: null,
  healed: false,
  evidence: null,
  ...extra,
});

const test = (over: Partial<CollectedTest> = {}): CollectedTest => ({
  testCaseId: 'tc-1',
  name: 'Đăng nhập',
  startUrl: 'http://x/',
  durationMs: 100,
  steps: [step(1, 'passed')],
  assertions: [{ type: 'url_contains', description: 'URL có #dashboard', expected: '#dashboard', actual: 'http://x/#dashboard', passed: true }],
  healing: [],
  finalScreenshot: null,
  ...over,
});

const safety = (violations: any[] = []) => ({
  halted: false,
  haltReason: null,
  usage: { actions: 3, llmCalls: 0, elapsedMs: 100 },
  limits: { maxActions: 200, maxLlmCalls: 50, maxDurationMs: 600000 },
  violations,
});

const input = (tests: CollectedTest[], over: Partial<ReportV2Input> = {}): ReportV2Input => ({
  runId: 'run-1',
  command: 'Kiểm thử trang Login',
  source: 'library',
  mode: 'library',
  url: 'http://x/',
  startedAt: '2026-11-05T10:00:00.000Z',
  finishedAt: '2026-11-05T10:00:02.500Z',
  commitHash: 'a'.repeat(40),
  browserVersion: '130.0',
  tests,
  safety: safety(),
  readOnlyNetwork: false,
  llm: EMPTY_LLM_USAGE,
  ...over,
});

describe('verdicts and reasons (plain Vietnamese)', () => {
  it('PASS when every step ran and every assertion held', () => {
    expect(decideVerdict(test())).toEqual({ verdict: 'PASS', reason: 'Tất cả 1 bước và 1 assertion đều đạt.', failureKind: null });
  });

  it('PASS without assertions says what it proves', () => {
    expect(decideVerdict(test({ assertions: [] })).reason).toMatch(/không có assertion nào/);
  });

  it('FAIL on an assertion: expected and actual in the reason', () => {
    const v = decideVerdict(test({ assertions: [{ type: 'element_text', description: 'Counter = 1', target: '#c', expected: '1', actual: '2', passed: false }] }));
    expect(v).toEqual({ verdict: 'FAIL', reason: 'Assertion "Counter = 1" không đạt: mong đợi "1", thực tế "2".', failureKind: 'assertion_failure' });
  });

  it('FAIL on a step: Playwright timeout explained, call log dropped', () => {
    const err = "locator.click: Timeout 15000ms exceeded.\nCall log:\n  - waiting for locator('#login-btn')";
    const v = decideVerdict(test({ steps: [step(1, 'passed'), step(2, 'failed', { action: 'click', target: 'Nút Đăng nhập', error: err }), step(3, 'not_run')] }));
    expect(v.verdict).toBe('FAIL');
    expect(v.reason).toBe('Bước 2 (bấm "Nút Đăng nhập") thất bại: không tìm thấy hoặc không thao tác được phần tử "#login-btn" trong thời gian chờ.');
  });

  it('UNKNOWN when the safety layer refused a step or the test could not start', () => {
    const b = decideVerdict(test({ steps: [step(1, 'blocked', { target: 'Xoá tài khoản', error: 'Blocked by safety policy: destructive action (delete)' })] }));
    expect(b.verdict).toBe('UNKNOWN');
    expect(b.reason).toMatch(/bị lớp an toàn chặn \(destructive action \(delete\)\).*không kết luận được/);
    expect(b.failureKind).toBe('blocked_by_safety');
    const r = decideVerdict(test({ runError: 'page.goto: net::ERR_FILE_NOT_FOUND at file:///x' }));
    expect(r).toMatchObject({ verdict: 'UNKNOWN', failureKind: 'run_error' });
    expect(r.reason).toMatch(/^Không chạy được test: không tải được trang/);
  });

  it('explainError keeps unknown errors short', () => {
    expect(explainError('x'.repeat(500)).length).toBeLessThanOrEqual(221);
    expect(explainError(null)).toBe('không rõ lỗi');
  });

  it('safety rules name the rule that refused it', () => {
    expect(safetyRule({ kind: 'blocked_action', category: 'destructive', detail: 'd', at: '' } as any).rule).toBe('action-classifier:destructive');
    expect(safetyRule({ kind: 'blocked_navigation', detail: 'd', at: '' } as any).rule).toBe('origin-allowlist');
    expect(safetyRule({ kind: 'blocked_request', detail: 'POST http://x/ (read-only network)', at: '' } as any).rule).toBe('read-only-network');
    expect(safetyRule({ kind: 'blocked_request', detail: 'POST http://y/ (write to another origin)', at: '' } as any).rule).toBe('cross-origin-write');
    expect(safetyRule({ kind: 'budget', detail: 'd', at: '' } as any).rule).toBe('budget');
  });
});

describe('buildReportV2', () => {
  const failing = test({
    testCaseId: 'tc-2',
    name: 'Counter',
    assertions: [{ type: 'element_text', description: 'Counter = 1', target: '#c', expected: '1', actual: '2', passed: false }],
    finalScreenshot: 'screenshots/t2-final.jpg',
  });
  const blocked = test({ testCaseId: 'tc-3', name: 'Xoá', steps: [step(1, 'blocked', { error: 'Blocked by safety policy: x' })] });
  const r = buildReportV2(
    input([test(), failing, blocked], {
      safety: safety([{ kind: 'blocked_action', category: 'destructive', detail: 'destructive action (Xoá)', at: '2026-11-05T10:00:01.000Z' }]),
      readOnlyNetwork: true,
    })
  );

  it('is valid against the versioned schema, with header, summary and files', () => {
    expect(ReportV2Schema.parse(r)).toBeTruthy();
    expect(r.schemaVersion).toBe('report-v2.0');
    expect(r.header).toMatchObject({ runId: 'run-1', source: 'library', durationMs: 2500, commitHash: 'a'.repeat(40), browserVersion: '130.0' });
    expect(r.summary).toEqual({ total: 3, passed: 1, failed: 1, unknown: 1, passRate: 33.3, durationMs: 2500, healingCount: 0, healedAccepted: 0, blockedActions: 1 });
    expect(r.files).toEqual({ json: 'report.json', html: 'report.html', junit: 'junit.xml', legacyHtml: null });
  });

  it('hints only for FAIL / UNKNOWN, matched to the failure', () => {
    expect(r.tests[0].nextSteps).toEqual([]);
    expect(r.tests[1].nextSteps[0]).toMatch(/So sánh "mong đợi" và "thực tế"/);
    expect(r.tests[2].nextSteps.join(' ')).toMatch(/ownOrigins/);
  });

  it('safety events with rule and reason; reproduce command', () => {
    expect(r.safety.events).toEqual([
      expect.objectContaining({ kind: 'blocked_action', rule: 'action-classifier:destructive', detail: 'destructive action (Xoá)' }),
    ]);
    expect(r.reproduce.command).toBe('npm run run:command -- --url "http://x/" --command "Kiểm thử trang Login" --mode library');
    const d = buildReportV2(input([test()], { url: 'file:///d/index.html?defect=counter_increment_by_two' }));
    expect(d.reproduce.command).toMatch(/--mode library --keep-site-state$/);
  });

  it('source "generate" is reported as ai-generated, with LLM usage', () => {
    const g = buildReportV2(input([test()], { source: 'generate', mode: 'generate', llm: { ...EMPTY_LLM_USAGE, calls: 2, totalTokens: 900, requestedModels: ['m'], servedModels: ['m-001'] } }));
    expect(g.header.source).toBe('ai-generated');
    expect(g.llm.calls).toBe(2);
    expect(g.reproduce.note).toMatch(/có thể khác/);
  });

  it('failedFirst: FAIL, UNKNOWN, PASS, stable', () => {
    expect(failedFirst(r.tests).map((t) => t.verdict)).toEqual(['FAIL', 'UNKNOWN', 'PASS']);
  });

  it('JUnit: one suite, failure for FAIL, error for UNKNOWN, escaped', () => {
    const x = toJUnitXml(r);
    expect(x).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>/);
    expect(x).toMatch(/<testsuite name="web-test-agent: Kiểm thử trang Login" tests="3" failures="1" errors="1" skipped="0" time="2.500"/);
    expect(x).toContain('<testcase classname="library" name="Đăng nhập" time="0.100"/>');
    expect(x).toMatch(/<failure message="Assertion &quot;Counter = 1&quot; không đạt: mong đợi &quot;1&quot;, thực tế &quot;2&quot;." type="assertion_failure">/);
    expect(x).toMatch(/<error message="[^"]*" type="blocked_by_safety">/);
    expect(x).toContain('<property name="commit" value="' + 'a'.repeat(40) + '"/>');
    expect(xmlEscape('a<b>&"\'\u0001')).toBe('a&lt;b&gt;&amp;&quot;&apos;');
  });

  it('HTML: summary cards, failed first, filter, theme toggle, print css, gallery, escaped', () => {
    const h = renderReportV2Html(r);
    expect(h).toContain('<html lang="vi">');
    expect(h).toMatch(/<b>3<\/b><span>Tổng số test<\/span>/);
    expect(h).toMatch(/<b>33.3%<\/b><span>Tỉ lệ đạt<\/span>/);
    expect(h).toMatch(/<b>1<\/b><span>Thao tác bị chặn<\/span>/);
    expect(h.indexOf('data-verdict="FAIL"')).toBeLessThan(h.indexOf('data-verdict="UNKNOWN"'));
    expect(h.indexOf('data-verdict="UNKNOWN"')).toBeLessThan(h.indexOf('data-verdict="PASS"'));
    expect(h).toContain('data-filter="FAIL"');
    expect(h).toContain('id="theme"');
    expect(h).toContain('@media print');
    expect(h).toContain('prefers-color-scheme:dark');
    expect(h).toContain('src="screenshots/t2-final.jpg"');
    expect(h).toContain('action-classifier:destructive');
    const evil = renderReportV2Html(buildReportV2(input([test({ name: '<script>alert(1)</script>' })])));
    expect(evil).not.toContain('<script>alert(1)</script>');
  });

  it('writes report.json / report.html / junit.xml and loads them back; refuses unsafe run ids', () => {
    const root = uniqueTempDir('report-v2-unit');
    try {
      const w = writeReportV2(r, root);
      expect(fs.readdirSync(w.dir).sort()).toEqual(['junit.xml', 'report.html', 'report.json']);
      expect(loadReportV2('run-1', root)).toEqual(r);
      expect(loadReportV2('nope', root)).toBeNull();
      expect(isSafeRunId('../etc')).toBe(false);
      expect(() => reportDirOf('../x', root)).toThrow(/Invalid run id/);
      expect(loadReportV2('../x', root)).toBeNull();
      expect(path.basename(reportDirOf('0f8b4c1e-1a2b-4c3d-8e9f-001122334455', root))).toBe('0f8b4c1e-1a2b-4c3d-8e9f-001122334455');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('compare with the previous run of the same test', () => {
  const at = (iso: string, runId: string, tests: CollectedTest[]) => buildReportV2(input(tests, { runId, startedAt: iso, finishedAt: iso }));
  const healed = { stepOrder: 1, oldLocator: '#a', newLocator: '#b', strategy: 'id', confidence: 0.9, topCandidates: [], accepted: true, reason: 'r', usedLlm: false };

  it('verdict change, duration delta and healing changes against the most recent earlier run', () => {
    const old = at('2026-11-05T08:00:00.000Z', 'r-old', [test({ durationMs: 50 })]);
    const prev = at('2026-11-05T09:00:00.000Z', 'r-prev', [test({ durationMs: 80, healing: [healed] })]);
    const later = at('2026-11-05T11:00:00.000Z', 'r-later', [test()]);
    const cur = at('2026-11-05T10:00:00.000Z', 'r-cur', [
      test({ durationMs: 120, assertions: [{ type: 'url_contains', description: 'd', expected: 'x', actual: 'y', passed: false }] }),
    ]);
    const [c] = compareWithPrevious(cur, [old, later, prev, cur]);
    expect(c.previous).toMatchObject({ runId: 'r-prev', verdict: 'PASS', durationMs: 80 });
    expect(c.current.verdict).toBe('FAIL');
    expect(c.verdictChanged).toBe(true);
    expect(c.durationDeltaMs).toBe(40);
    expect(c.healingChanges.removed).toEqual([{ stepOrder: 1, oldLocator: '#a', newLocator: '#b', accepted: true }]);
    expect(c.summary).toBe('Kết quả đổi từ ĐẠT sang LỖI; thời gian +40 ms; healing: 0 mới, 1 không còn.');
  });

  it('matches by name when ids differ; says when there is no earlier run', () => {
    const prev = at('2026-11-05T09:00:00.000Z', 'r-prev', [test({ testCaseId: 'other-id' })]);
    const cur = at('2026-11-05T10:00:00.000Z', 'r-cur', [test(), test({ testCaseId: 'new', name: 'Mới' })]);
    const res = compareWithPrevious(cur, [prev]);
    expect(res[0].previous?.runId).toBe('r-prev');
    expect(res[1]).toMatchObject({ previous: null, summary: 'Chưa có lượt chạy trước của test này.' });
  });
});

describe('LLM usage recorder', () => {
  it('adds calls, tokens and requested / served models without changing the answer', async () => {
    const inner: LLMClient = {
      complete: jest.fn(async () => ({ content: 'ok', model: 'm', servedModelVersion: 'm-001', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } })),
      getEffectiveModel: () => 'm',
    };
    const rec = new LlmUsageRecorder();
    const c = rec.wrap(inner);
    expect((await c.complete({ userPrompt: 'a' } as any)).content).toBe('ok');
    await c.complete({ userPrompt: 'b' } as any);
    expect(rec.snapshot()).toEqual({ calls: 2, inputTokens: 20, outputTokens: 10, totalTokens: 30, requestedModels: ['m'], servedModels: ['m-001'] });
  });
});

describe('small helpers', () => {
  it('looksLikeSelector separates selectors from prose', () => {
    for (const s of ['#email', '.btn', '[name="q"]', 'text="Đăng nhập"', 'role=button[name="x"]', 'button']) expect(looksLikeSelector(s)).toBe(true);
    for (const s of ['Nút Đăng nhập', 'Ô nhập email']) expect(looksLikeSelector(s)).toBe(false);
  });

  it('run-cli arguments', () => {
    expect(parseRunArgs(['--url', 'http://x/', '--command', 'Đăng xuất', '--mode', 'library'])).toEqual({ url: 'http://x/', command: 'Đăng xuất', mode: 'library', keepSiteState: false, scenarios: null, db: null, reportsRoot: null });
    expect(parseRunArgs(['--url', 'u', '--command', 'c', '--db', 'tmp/a.db', '--reports', 'tmp/r'])).toMatchObject({ db: 'tmp/a.db', reportsRoot: 'tmp/r' });
    expect(reproduceArgs(['--url', 'u', '--db', 'x.db', '--scenarios', 's', '--reports', 'r'])).toEqual(['--url', 'u', '--scenarios', 's']);
    expect(parseRunArgs(['--url', 'u', '--scenarios', 'experiments/generated-product/x/run1/scenarios'])).toMatchObject({ mode: 'library', command: 'Phát lại các ca đã lưu (run1)', scenarios: 'experiments/generated-product/x/run1/scenarios' });
    expect(parseRunArgs(['--url', 'u', '--command', 'c', '--keep-site-state'])).toMatchObject({ keepSiteState: true });
    expect(parseRunArgs(['--url', 'http://x/', '--command', 'a'])).toMatchObject({ mode: 'auto' });
    expect(() => parseRunArgs(['--url', 'http://x/'])).toThrow(/Usage/);
    expect(parseRunArgs(['--url', 'u', '--command', 'c', '--llm', 'claude'])).toMatchObject({ llm: 'claude' });
    expect(() => parseRunArgs(['--url', 'u', '--command', 'c', '--llm', 'gpt'])).toThrow(/--llm must be one of/);
    expect(() => parseRunArgs(['--url', 'u', '--command', 'c', '--mode', 'x'])).toThrow(/--mode must be one of/);
  });
});
