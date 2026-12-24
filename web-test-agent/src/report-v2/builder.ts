import { randomUUID } from 'crypto';
import type { SafetyReport, SafetyViolation } from '../safety/safety-guard';
import {
  AssertionV2,
  HealingEvent,
  LlmUsage,
  REPORT_V2_SCHEMA_VERSION,
  ReportV2,
  ReportV2Schema,
  SafetyEvent,
  StepV2,
  TestV2,
  Verdict,
} from './model';

// ============================================================
// Report v2 builder – web-test-agent / src/report-v2/builder.ts
// Pure: turns what the runner collected into a ReportV2. Decides each
// test's verdict and writes the reason and next-step hints in plain
// Vietnamese. No browser, no file system.
//
// Verdicts: FAIL = the application did something the test did not expect
// (a step could not be done on the page, or an assertion did not hold).
// UNKNOWN = the run cannot say anything about the application (the test
// did not start, a step was refused by the safety layer, the budget ran
// out). PASS = every step ran and every assertion held.
// ============================================================

export interface CollectedAssertion {
  type: string;
  description: string;
  target?: string;
  expected?: string;
  actual?: string;
  passed: boolean;
  error?: string;
}

export interface CollectedTest {
  testCaseId: string;
  name: string;
  startUrl: string;
  durationMs: number;
  steps: StepV2[];
  assertions: CollectedAssertion[];
  healing: HealingEvent[];
  finalScreenshot: string | null;
  /** Error thrown before or outside the steps (page did not load…) */
  runError?: string | null;
  /** Evaluator classification of the first failure, when the evaluator ran */
  failureKind?: string | null;
}

export interface ReportV2Input {
  runId: string;
  reportId?: string;
  command: string;
  source: 'library' | 'generate' | 'heuristic';
  mode: string;
  url: string;
  startedAt: string;
  finishedAt: string;
  commitHash: string | null;
  browserVersion: string | null;
  tests: CollectedTest[];
  safety: SafetyReport;
  readOnlyNetwork: boolean;
  llm: LlmUsage;
  legacyHtml?: string | null;
  /** Overrides the default reproduce command (e.g. replay of saved generated cases) */
  reproduce?: { command: string; note: string };
}

export const EMPTY_LLM_USAGE: LlmUsage = { calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, requestedModels: [], servedModels: [] };

/** First line of an error, without Playwright's call log, at most `max` characters */
export function shortError(err: string | null | undefined, max = 220): string {
  if (!err) return '';
  const first = String(err)
    .replace(/\x1b\[[0-9;]*m/g, '')
    .split(/\n|Call log:/)[0]
    .trim();
  return first.length > max ? `${first.slice(0, max)}…` : first;
}

/** Plain-Vietnamese rendering of common executor errors */
export function explainError(err: string | null | undefined): string {
  const e = shortError(err);
  if (!e) return 'không rõ lỗi';
  let m = /Blocked by safety policy: redirect left allowed origins: (.*)$/.exec(e);
  if (m) return `bị lớp an toàn dừng lại vì trang đã bị chuyển hướng (redirect) ra origin không được phép: ${m[1]}`;
  m = /Blocked by safety policy: (.*)$/.exec(e);
  if (m) return `bị lớp an toàn chặn (${m[1]})`;
  m = /Safety budget exhausted \((.*)\)/.exec(e);
  if (m) return `hết ngân sách an toàn (${m[1]})`;
  if (/Timeout .*exceeded/i.test(e) || /waiting for (locator|selector)/i.test(e)) {
    // the selector is usually in Playwright's call log, which shortError() drops
    const sel = /(?:locator|selector)\(['"]?([^'")]+)['"]?\)/.exec(String(err))?.[1];
    return sel ? `không tìm thấy hoặc không thao tác được phần tử "${sel}" trong thời gian chờ` : 'quá thời gian chờ phần tử';
  }
  if (/Grounding fallback failed/i.test(e)) return 'không tìm thấy phần tử, và tìm lại theo mô tả (grounding) cũng không ra ứng viên đủ tin cậy';
  if (/net::ERR_|ERR_FILE_NOT_FOUND|ERR_NAME_NOT_RESOLVED/.test(e)) return `không tải được trang (${e})`;
  return e;
}

const ACTION_VI: Record<string, string> = {
  click: 'bấm',
  fill: 'nhập',
  select: 'chọn',
  press: 'nhấn phím',
  hover: 'rê chuột',
  navigate: 'mở trang',
  wait: 'chờ',
  scroll: 'cuộn',
};

const isBlocked = (s: StepV2) => s.outcome === 'blocked';

function assertionLabel(a: CollectedAssertion): string {
  return a.description || `${a.type}${a.target ? ` ${a.target}` : ''}`;
}

export function decideVerdict(t: CollectedTest): { verdict: Verdict; reason: string; failureKind: string | null } {
  if (t.runError && /Blocked by safety policy/.test(t.runError)) {
    return { verdict: 'UNKNOWN', reason: `Test ${explainError(t.runError)}. Không kết luận được về ứng dụng.`, failureKind: 'blocked_by_safety' };
  }
  if (t.runError) {
    return { verdict: 'UNKNOWN', reason: `Không chạy được test: ${explainError(t.runError)}. Không kết luận được về ứng dụng.`, failureKind: 'run_error' };
  }
  const blocked = t.steps.find(isBlocked);
  if (blocked) {
    return {
      verdict: 'UNKNOWN',
      reason: `Bước ${blocked.order} (${ACTION_VI[blocked.action] ?? blocked.action} "${blocked.target}") ${explainError(blocked.error)}; test dừng ở đây nên không kết luận được về ứng dụng.`,
      failureKind: 'blocked_by_safety',
    };
  }
  const failedStep = t.steps.find((s) => s.outcome === 'failed');
  if (failedStep) {
    const healNote = t.healing.some((h) => h.stepOrder === failedStep.order) ? ' (đã thử tự sửa locator nhưng không thành công)' : '';
    return {
      verdict: 'FAIL',
      reason: `Bước ${failedStep.order} (${ACTION_VI[failedStep.action] ?? failedStep.action} "${failedStep.target}") thất bại: ${explainError(failedStep.error)}${healNote}.`,
      failureKind: t.failureKind ?? 'locator_failure',
    };
  }
  const failed = t.assertions.filter((a) => !a.passed);
  if (failed.length > 0) {
    const a = failed[0];
    const detail =
      a.expected !== undefined
        ? `mong đợi "${a.expected}", thực tế "${a.actual ?? '(không có)'}"`
        : a.error
          ? explainError(a.error)
          : `thực tế "${a.actual ?? '(không có)'}"`;
    const more = failed.length > 1 ? ` (và ${failed.length - 1} assertion khác cũng không đạt)` : '';
    return { verdict: 'FAIL', reason: `Assertion "${assertionLabel(a)}" không đạt: ${detail}${more}.`, failureKind: t.failureKind ?? 'assertion_failure' };
  }
  if (t.steps.length > 0 && t.steps.some((s) => s.outcome === 'not_run')) {
    return { verdict: 'UNKNOWN', reason: 'Một số bước không được chạy; không kết luận được.', failureKind: 'incomplete' };
  }
  const healed = t.healing.filter((h) => h.accepted).length;
  const healNote = healed > 0 ? ` ${healed} locator đã được tự sửa (xem mục healing).` : '';
  const noAssert = t.assertions.length === 0 ? ' Test không có assertion nào, nên chỉ chứng minh các bước chạy được.' : '';
  return {
    verdict: 'PASS',
    reason: `Tất cả ${t.steps.length} bước và ${t.assertions.length} assertion đều đạt.${healNote}${noAssert}`,
    failureKind: null,
  };
}

/** What to do next, for FAIL / UNKNOWN only */
export function nextSteps(t: CollectedTest, verdict: Verdict, failureKind: string | null, readOnlyNetwork: boolean): string[] {
  if (verdict === 'PASS') return [];
  const hints: string[] = [];
  const stepWithEvidence = t.steps.find((s) => s.outcome !== 'passed' && s.evidence);
  if (failureKind === 'run_error') {
    hints.push('Kiểm tra URL có mở được trong trình duyệt không, và origin có nằm trong docs/origin-allowlist.json không.');
  }
  if (failureKind === 'blocked_by_safety') {
    hints.push('Xem mục "Sự kiện an toàn" để biết quy tắc nào đã chặn. Lớp an toàn chặn có chủ đích các thao tác nguy hiểm, điều hướng ra ngoài origin được phép và request ghi trên site không phải của dự án.');
    if (readOnlyNetwork) hints.push('Nếu đây là site của chính bạn, thêm origin vào "ownOrigins" trong docs/origin-allowlist.json để cho phép request ghi (ví dụ form đăng nhập POST).');
  }
  if (failureKind === 'assertion_failure') {
    hints.push('So sánh "mong đợi" và "thực tế" ở bảng assertion cùng ảnh chụp: nếu ứng dụng đúng thì sửa giá trị mong đợi của test; nếu ứng dụng sai thì đây là lỗi cần báo, kèm ảnh và đoạn DOM.');
  }
  if (failureKind === 'locator_failure' || failureKind === 'grounding_failure' || failureKind === 'timeout') {
    hints.push('Xem đoạn DOM quanh phần tử: nếu giao diện đã đổi (id, nhãn, vị trí) thì cập nhật locator của test; nếu phần tử thật sự biến mất thì đó là lỗi của ứng dụng.');
    if (!t.healing.length) hints.push('Bước này không có mô tả phần tử (targetDescription) nên không tự sửa được locator; thêm mô tả để bật tìm lại theo ngữ nghĩa.');
  }
  if (stepWithEvidence?.evidence?.consoleErrors.length) {
    hints.push(`Trang có ${stepWithEvidence.evidence.consoleErrors.length} lỗi console trong bước lỗi: xem mục console, có thể là nguyên nhân gốc.`);
  }
  if (stepWithEvidence?.evidence?.failedRequests.length) {
    hints.push(`Có ${stepWithEvidence.evidence.failedRequests.length} request mạng thất bại trong bước lỗi: kiểm tra backend hoặc quy tắc mạng chỉ đọc.`);
  }
  hints.push('Chạy lại bằng lệnh ở mục "Tái hiện" để xem lỗi có lặp lại không (phân biệt lỗi thật với lỗi chập chờn).');
  return hints;
}

export function safetyRule(v: SafetyViolation): { rule: string; reason: string } {
  switch (v.kind) {
    case 'blocked_action':
      return {
        rule: `action-classifier:${v.category ?? 'unknown'}`,
        reason: `Thao tác bị chặn vì thuộc nhóm rủi ro "${v.category ?? 'không rõ'}" (ví dụ xoá, thanh toán, gửi dữ liệu).`,
      };
    case 'blocked_navigation':
      return /^redirect left allowed origins/.test(v.detail)
        ? {
            rule: 'redirect-guard',
            reason: 'Trang bị chuyển hướng (redirect máy chủ, meta hoặc JavaScript) ra ngoài các origin được phép; mọi thao tác trên trang đó bị từ chối và test dừng lại.',
          }
        : { rule: 'origin-allowlist', reason: 'Điều hướng ra ngoài các origin được phép (docs/origin-allowlist.json).' };
    case 'blocked_request':
      return /read-only network/.test(v.detail)
        ? { rule: 'read-only-network', reason: 'Mạng chỉ đọc: request ghi (POST/PUT/DELETE…) bị chặn vì trang không phải site của dự án.' }
        : { rule: 'cross-origin-write', reason: 'Request ghi tới origin khác bị chặn.' };
    case 'budget':
      return { rule: 'budget', reason: 'Vượt ngân sách của lượt chạy (số thao tác, số lần gọi LLM hoặc thời gian).' };
    default:
      return { rule: String(v.kind), reason: 'Bị lớp an toàn chặn.' };
  }
}

/** The URL asks the demo site for a seeded defect / UI mutation: it only survives when the reset after load is skipped */
export const asksForSiteState = (url: string): boolean => /[?&](defect|mutation)=/.test(url);

export function reproduceCommand(url: string, command: string, mode: string, llm?: string): { command: string; note: string } {
  const q = (s: string) => `"${s.replace(/"/g, '\\"')}"`;
  const keep = asksForSiteState(url) ? ' --keep-site-state' : '';
  return {
    command: `npm run run:command -- --url ${q(url)} --command ${q(command)} --mode ${mode}${llm && mode !== 'library' ? ` --llm ${llm}` : ''}${keep}`,
    note:
      mode === 'library'
        ? 'Chạy lại đúng các test thư viện trên cùng URL, không gọi LLM.'
        : 'Chạy lại cùng lệnh, URL và chế độ. Test do AI sinh có thể khác lần trước vì LLM được gọi lại; dùng --mode library để chỉ chạy test có sẵn.',
  };
}

export function buildReportV2(input: ReportV2Input): ReportV2 {
  const tests: TestV2[] = input.tests.map((t) => {
    const { verdict, reason, failureKind } = decideVerdict(t);
    const assertions: AssertionV2[] = t.assertions.map((a) => ({
      type: a.type,
      description: a.description,
      target: a.target ?? null,
      expected: a.expected ?? null,
      actual: a.actual ?? null,
      passed: a.passed,
      error: a.error ? shortError(a.error) : null,
    }));
    return {
      testCaseId: t.testCaseId,
      name: t.name,
      verdict,
      reason,
      failureKind,
      startUrl: t.startUrl,
      durationMs: t.durationMs,
      steps: t.steps,
      assertions,
      healing: t.healing,
      finalScreenshot: t.finalScreenshot,
      nextSteps: nextSteps(t, verdict, failureKind, input.readOnlyNetwork),
    };
  });
  const passed = tests.filter((t) => t.verdict === 'PASS').length;
  const failed = tests.filter((t) => t.verdict === 'FAIL').length;
  const unknown = tests.filter((t) => t.verdict === 'UNKNOWN').length;
  const events: SafetyEvent[] = input.safety.violations.map((v) => ({ kind: v.kind, detail: v.detail, at: v.at, ...safetyRule(v) }));
  const healing = tests.flatMap((t) => t.healing);
  const durationMs = Math.max(0, Date.parse(input.finishedAt) - Date.parse(input.startedAt));
  const report: ReportV2 = {
    schemaVersion: REPORT_V2_SCHEMA_VERSION,
    header: {
      runId: input.runId,
      reportId: input.reportId ?? randomUUID(),
      command: input.command,
      source: input.source === 'library' ? 'library' : input.source === 'heuristic' ? 'heuristic-generated' : 'ai-generated',
      mode: input.mode,
      url: input.url,
      startedAt: input.startedAt,
      finishedAt: input.finishedAt,
      durationMs,
      commitHash: input.commitHash,
      browserVersion: input.browserVersion,
    },
    summary: {
      total: tests.length,
      passed,
      failed,
      unknown,
      passRate: tests.length ? Math.round((passed / tests.length) * 1000) / 10 : 0,
      durationMs,
      healingCount: healing.length,
      healedAccepted: healing.filter((h) => h.accepted).length,
      blockedActions: events.filter((e) => e.kind !== 'budget').length,
    },
    tests,
    safety: {
      events,
      halted: input.safety.halted,
      haltReason: input.safety.haltReason,
      usage: input.safety.usage,
      limits: input.safety.limits,
      readOnlyNetwork: input.readOnlyNetwork,
    },
    llm: input.llm,
    reproduce: input.reproduce ?? reproduceCommand(input.url, input.command, input.mode),
    files: { json: 'report.json', html: 'report.html', junit: 'junit.xml', legacyHtml: input.legacyHtml ?? null },
  };
  return ReportV2Schema.parse(report);
}

/** Failed first, then unknown, then passed; stable inside each group */
export function failedFirst<T extends { verdict: Verdict }>(tests: T[]): T[] {
  const rank: Record<Verdict, number> = { FAIL: 0, UNKNOWN: 1, PASS: 2 };
  return tests.map((t, i) => ({ t, i })).sort((a, b) => rank[a.t.verdict] - rank[b.t.verdict] || a.i - b.i).map((x) => x.t);
}
