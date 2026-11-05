import { ReportV2, TestV2, Verdict } from './model';

// ============================================================
// Compare with the previous run – web-test-agent / src/report-v2/compare.ts
// For every test of a run: the most recent EARLIER run that ran the same
// test (same testCaseId, else same name), and what changed: verdict,
// duration, and healed locators (added / removed / changed). Pure.
// ============================================================

export interface HealedLocator {
  stepOrder: number;
  oldLocator: string;
  newLocator: string | null;
  accepted: boolean;
}

export interface TestComparison {
  testCaseId: string;
  name: string;
  current: { verdict: Verdict; durationMs: number; healed: HealedLocator[] };
  previous: { runId: string; startedAt: string; verdict: Verdict; durationMs: number; healed: HealedLocator[] } | null;
  verdictChanged: boolean;
  /** current - previous, ms */
  durationDeltaMs: number | null;
  healingChanges: { added: HealedLocator[]; removed: HealedLocator[] };
  /** Plain Vietnamese one-liner */
  summary: string;
}

const healedOf = (t: TestV2): HealedLocator[] =>
  t.healing.map((h) => ({ stepOrder: h.stepOrder, oldLocator: h.oldLocator, newLocator: h.newLocator, accepted: h.accepted }));

const key = (h: HealedLocator) => `${h.stepOrder}|${h.oldLocator}|${h.newLocator ?? ''}|${h.accepted}`;

function findIn(report: ReportV2, t: TestV2): TestV2 | undefined {
  return report.tests.find((x) => x.testCaseId === t.testCaseId) ?? report.tests.find((x) => x.name === t.name);
}

const VI: Record<Verdict, string> = { PASS: 'ĐẠT', FAIL: 'LỖI', UNKNOWN: 'KHÔNG RÕ' };

export function compareWithPrevious(current: ReportV2, others: ReportV2[]): TestComparison[] {
  const earlier = others
    .filter((r) => r.header.runId !== current.header.runId && Date.parse(r.header.startedAt) < Date.parse(current.header.startedAt))
    .sort((a, b) => Date.parse(b.header.startedAt) - Date.parse(a.header.startedAt));
  return current.tests.map((t) => {
    const cur = { verdict: t.verdict, durationMs: t.durationMs, healed: healedOf(t) };
    let prevRun: ReportV2 | undefined;
    let prevTest: TestV2 | undefined;
    for (const r of earlier) {
      prevTest = findIn(r, t);
      if (prevTest) {
        prevRun = r;
        break;
      }
    }
    if (!prevRun || !prevTest) {
      return {
        testCaseId: t.testCaseId,
        name: t.name,
        current: cur,
        previous: null,
        verdictChanged: false,
        durationDeltaMs: null,
        healingChanges: { added: cur.healed, removed: [] },
        summary: 'Chưa có lượt chạy trước của test này.',
      };
    }
    const prev = { runId: prevRun.header.runId, startedAt: prevRun.header.startedAt, verdict: prevTest.verdict, durationMs: prevTest.durationMs, healed: healedOf(prevTest) };
    const prevKeys = new Set(prev.healed.map(key));
    const curKeys = new Set(cur.healed.map(key));
    const added = cur.healed.filter((h) => !prevKeys.has(key(h)));
    const removed = prev.healed.filter((h) => !curKeys.has(key(h)));
    const verdictChanged = prev.verdict !== cur.verdict;
    const delta = cur.durationMs - prev.durationMs;
    const parts = [verdictChanged ? `Kết quả đổi từ ${VI[prev.verdict]} sang ${VI[cur.verdict]}` : `Kết quả giữ nguyên ${VI[cur.verdict]}`];
    parts.push(`thời gian ${delta >= 0 ? '+' : ''}${Math.round(delta)} ms`);
    if (added.length || removed.length) parts.push(`healing: ${added.length} mới, ${removed.length} không còn`);
    return {
      testCaseId: t.testCaseId,
      name: t.name,
      current: cur,
      previous: prev,
      verdictChanged,
      durationDeltaMs: delta,
      healingChanges: { added, removed },
      summary: parts.join('; ') + '.',
    };
  });
}
