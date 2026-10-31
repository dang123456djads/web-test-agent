import { ReportBuilder } from '../../src/reporter/report-builder';
import { EvaluationResult, FlakinessReport } from '../../src/evaluator/types';

describe('M8 Unit: ReportBuilder', () => {
  const dummyEvaluatedAt = '2026-09-30T10:00:00.000Z';

  const makeEvalResult = (
    id: string,
    name: string,
    status: 'passed' | 'failed',
    overrides: Partial<EvaluationResult> = {}
  ): EvaluationResult => ({
    evaluationId: '11111111-1111-4111-8111-111111111111',
    testCaseId: id,
    testCaseName: name,
    status,
    failureClassifications: status === 'failed' ? ['locator_failure'] : [],
    failures:
      status === 'failed'
        ? [
            {
              classification: 'locator_failure',
              message: 'Element #missing-btn not found',
              stepOrder: 2,
              locator: '#missing-btn',
            },
          ]
        : [],
    stepEvaluations: [
      {
        order: 1,
        status: 'passed',
        actionType: 'click',
        durationMs: 50,
      },
      {
        order: 2,
        status: status === 'passed' ? 'passed' : 'failed',
        actionType: 'click',
        durationMs: status === 'passed' ? 50 : 200,
        error: status === 'failed' ? 'Element #missing-btn not found' : undefined,
        failureClassification: status === 'failed' ? 'locator_failure' : undefined,
      },
    ],
    assertionEvaluations: [
      {
        type: 'element_visible',
        description: 'Check dashboard visible',
        passed: status === 'passed',
        error: status === 'failed' ? 'Element not visible' : undefined,
        failureClassification: status === 'failed' ? 'assertion_failure' : undefined,
      },
    ],
    metrics: {
      totalSteps: 2,
      passedSteps: status === 'passed' ? 2 : 1,
      failedSteps: status === 'failed' ? 1 : 0,
      skippedSteps: 0,
      totalAssertions: 1,
      passedAssertions: status === 'passed' ? 1 : 0,
      failedAssertions: status === 'failed' ? 1 : 0,
      executionDurationMs: 150,
      failureCount: status === 'failed' ? 1 : 0,
      failureTypes: status === 'failed' ? ['locator_failure'] : [],
    },
    evaluatedAt: dummyEvaluatedAt,
    durationMs: 150,
    ...overrides,
  });

  const makeFlakinessReport = (
    id: string,
    name: string,
    cls: 'stable_pass' | 'stable_fail' | 'flaky',
    passRate: number
  ): FlakinessReport => ({
    id: '22222222-2222-4222-8222-222222222222',
    testCaseId: id,
    testCaseName: name,
    classification: cls,
    metrics: {
      runCount: 5,
      passedRuns: Math.round(5 * passRate),
      failedRuns: 5 - Math.round(5 * passRate),
      passRate,
      failRate: 1 - passRate,
      flakyRate: cls === 'flaky' ? 0.4 : 0,
      averageDurationMs: 200,
      minDurationMs: 180,
      maxDurationMs: 220,
      durationVariance: 10,
      classification: cls,
      failureDistribution: cls !== 'stable_pass' ? { locator_failure: 2 } : {},
    },
    runs: [],
    createdAt: dummyEvaluatedAt,
    totalDurationMs: 1000,
  });

  // 1. Zero tests / empty results
  it('handles empty results safely without NaN', () => {
    const report = ReportBuilder.build({});

    expect(report.summary.total).toBe(0);
    expect(report.summary.passed).toBe(0);
    expect(report.summary.failed).toBe(0);
    expect(report.summary.skipped).toBe(0);
    expect(report.summary.passRate).toBe(0);
    expect(report.summary.failureRate).toBe(0);
    expect(report.summary.flakyCount).toBe(0);
    expect(Number.isNaN(report.summary.passRate)).toBe(false);
    expect(Number.isNaN(report.summary.failureRate)).toBe(false);
    expect(report.metrics.averageDurationMs).toBe(0);
    expect(report.testResults).toHaveLength(0);
    expect(report.failures).toHaveLength(0);
    expect(report.flakiness).toHaveLength(0);
  });

  // 2. All passed
  it('correctly aggregates all passed tests', () => {
    const r1 = makeEvalResult('tc-1', 'Test One', 'passed');
    const r2 = makeEvalResult('tc-2', 'Test Two', 'passed');

    const report = ReportBuilder.build({
      evaluationResults: [r1, r2],
    });

    expect(report.summary.total).toBe(2);
    expect(report.summary.passed).toBe(2);
    expect(report.summary.failed).toBe(0);
    expect(report.summary.skipped).toBe(0);
    expect(report.summary.passRate).toBe(100);
    expect(report.summary.failureRate).toBe(0);
    expect(report.failures).toHaveLength(0);
    expect(report.metrics.totalSteps).toBe(4);
    expect(report.metrics.totalAssertions).toBe(2);
  });

  // 3. All failed
  it('correctly aggregates all failed tests', () => {
    const r1 = makeEvalResult('tc-1', 'Test One', 'failed');
    const r2 = makeEvalResult('tc-2', 'Test Two', 'failed');

    const report = ReportBuilder.build({
      evaluationResults: [r1, r2],
    });

    expect(report.summary.total).toBe(2);
    expect(report.summary.passed).toBe(0);
    expect(report.summary.failed).toBe(2);
    expect(report.summary.passRate).toBe(0);
    expect(report.summary.failureRate).toBe(100);
    expect(report.failures).toHaveLength(2);
    expect(report.metrics.failureDistribution.locator_failure).toBe(2);
  });

  // 4. Mixed results + skipped tests
  it('correctly calculates mixed and skipped rates', () => {
    const r1 = makeEvalResult('tc-1', 'Test One', 'passed');
    const r2 = makeEvalResult('tc-2', 'Test Two', 'failed');
    const skipped = [
      { testCaseId: 'tc-3', name: 'Test Three', reason: 'Precondition unmet' },
      { testCaseId: 'tc-4', name: 'Test Four', reason: 'Flaky test quarantined' },
    ];

    const report = ReportBuilder.build({
      evaluationResults: [r1, r2],
      skippedTests: skipped,
    });

    // Total = 1 pass + 1 fail + 2 skipped = 4
    expect(report.summary.total).toBe(4);
    expect(report.summary.passed).toBe(1);
    expect(report.summary.failed).toBe(1);
    expect(report.summary.skipped).toBe(2);
    expect(report.summary.passRate).toBe(25); // 1 / 4 = 25%
    expect(report.summary.failureRate).toBe(25); // 1 / 4 = 25%
  });

  // 5. Flakiness aggregation
  it('integrates flakiness reports and computes flakiness distributions', () => {
    const r1 = makeEvalResult('tc-1', 'Test Stable', 'passed');
    const r2 = makeEvalResult('tc-2', 'Test Flaky', 'failed');

    const f1 = makeFlakinessReport('tc-1', 'Test Stable', 'stable_pass', 1.0);
    const f2 = makeFlakinessReport('tc-2', 'Test Flaky', 'flaky', 0.6);

    const report = ReportBuilder.build({
      evaluationResults: [r1, r2],
      flakinessReports: [f1, f2],
    });

    expect(report.summary.flakyCount).toBe(1);
    expect(report.flakiness).toHaveLength(2);
    expect(report.metrics.flakinessDistribution.stable_pass).toBe(1);
    expect(report.metrics.flakinessDistribution.flaky).toBe(1);

    // Verify testResult entry has flakiness attached
    const t2 = report.testResults.find((t) => t.testCaseId === 'tc-2');
    expect(t2?.flakinessClassification).toBe('flaky');
    expect(t2?.passRate).toBe(60);
  });

  // 6. Failure detail extraction
  it('extracts failure details with step order and locator', () => {
    const r1 = makeEvalResult('tc-fail', 'Failing Login', 'failed');

    const report = ReportBuilder.build({
      evaluationResults: [r1],
    });

    expect(report.failures).toHaveLength(1);
    const failEntry = report.failures[0];
    expect(failEntry.testCaseId).toBe('tc-fail');
    expect(failEntry.testCaseName).toBe('Failing Login');
    expect(failEntry.classification).toBe('locator_failure');
    expect(failEntry.stepOrder).toBe(2);
    expect(failEntry.locator).toBe('#missing-btn');
    expect(failEntry.message).toContain('Element #missing-btn not found');
  });

  // 7. Duration calculation
  it('calculates duration correctly from startedAt/finishedAt or durationMs sum', () => {
    const r1 = makeEvalResult('tc-1', 'Test One', 'passed', { durationMs: 120 });
    const r2 = makeEvalResult('tc-2', 'Test Two', 'passed', { durationMs: 280 });

    const startedAt = '2026-09-30T10:00:00.000Z';
    const finishedAt = '2026-09-30T10:00:01.000Z'; // 1000ms

    const report = ReportBuilder.build({
      evaluationResults: [r1, r2],
      startedAt,
      finishedAt,
    });

    expect(report.durationMs).toBe(1000);
    expect(report.metrics.averageDurationMs).toBe(500);
  });

  // 8. Per-test duration is the test's run time, not the evaluator's own time
  it('reports each test with its execution time (metrics.executionDurationMs)', () => {
    const base = makeEvalResult('tc-1', 'Test One', 'passed');
    const r = { ...base, durationMs: 3, metrics: { ...base.metrics, executionDurationMs: 2400 } };

    const report = ReportBuilder.build({ evaluationResults: [r] });

    expect(report.testResults[0].durationMs).toBe(2400);
  });
});
