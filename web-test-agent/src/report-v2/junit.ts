import { ReportV2 } from './model';

// ============================================================
// JUnit XML export – web-test-agent / src/report-v2/junit.ts
// One <testsuite> per run. FAIL -> <failure>, UNKNOWN -> <error> (the run
// could not judge the application), PASS -> plain <testcase>. Times in
// seconds. Readable by CI tools (Jenkins, GitLab, GitHub test reporters).
// ============================================================

export function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // characters XML 1.0 does not allow
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

const secs = (ms: number) => (ms / 1000).toFixed(3);

export function toJUnitXml(report: ReportV2): string {
  const h = report.header;
  const suite = `web-test-agent: ${h.command}`;
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  lines.push(
    `<testsuites name="${xmlEscape(suite)}" tests="${report.summary.total}" failures="${report.summary.failed}" errors="${report.summary.unknown}" time="${secs(h.durationMs)}">`
  );
  lines.push(
    `  <testsuite name="${xmlEscape(suite)}" tests="${report.summary.total}" failures="${report.summary.failed}" errors="${report.summary.unknown}" skipped="0" time="${secs(h.durationMs)}" timestamp="${xmlEscape(h.startedAt)}">`
  );
  lines.push('    <properties>');
  for (const [k, v] of [
    ['runId', h.runId],
    ['reportId', h.reportId],
    ['url', h.url],
    ['source', h.source],
    ['mode', h.mode],
    ['commit', h.commitHash ?? ''],
    ['browser', h.browserVersion ?? ''],
    ['schemaVersion', report.schemaVersion],
  ]) {
    lines.push(`      <property name="${k}" value="${xmlEscape(String(v))}"/>`);
  }
  lines.push('    </properties>');
  for (const t of report.tests) {
    const open = `    <testcase classname="${xmlEscape(h.source)}" name="${xmlEscape(t.name)}" time="${secs(t.durationMs)}"`;
    if (t.verdict === 'PASS') {
      lines.push(`${open}/>`);
      continue;
    }
    lines.push(`${open}>`);
    const tag = t.verdict === 'FAIL' ? 'failure' : 'error';
    const body = [
      t.reason,
      ...t.assertions.filter((a) => !a.passed).map((a) => `assertion ${a.type} ${a.target ?? ''}: expected=${a.expected ?? ''} actual=${a.actual ?? ''}`),
      ...t.steps
        .filter((s) => s.evidence?.screenshot)
        .map((s) => `screenshot step ${s.order}: ${s.evidence?.screenshot}`),
      ...t.nextSteps.map((n) => `- ${n}`),
    ].join('\n');
    lines.push(`      <${tag} message="${xmlEscape(t.reason)}" type="${xmlEscape(t.failureKind ?? t.verdict)}">${xmlEscape(body)}</${tag}>`);
    lines.push('    </testcase>');
  }
  lines.push('  </testsuite>');
  lines.push('</testsuites>');
  return lines.join('\n') + '\n';
}
