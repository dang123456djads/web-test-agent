import { Page } from 'playwright';
import { getLogger } from '../logger';
import { TestCase } from '../generator/types';
import { TestCaseReplayer } from '../generator/replay';
import { TestEvaluator } from './evaluator';
import {
  FlakinessClassification,
  FlakinessReport,
  FlakinessReportSchema,
  FlakinessRunResult,
  FlakinessMetrics,
  FlakinessOptions,
} from './types';

// ============================================================
// Flakiness Engine – web-test-agent / src/evaluator/flakiness.ts
// Executes repeated test runs against real browser pages to
// detect flaky, stable passing, and stable failing test behavior.
// ============================================================

const log = getLogger('flakiness-engine');

export const DEFAULT_RUN_COUNT = 5;
export const MAX_RUN_COUNT = 50;

export class FlakinessEngine {
  private readonly replayer: TestCaseReplayer;
  private readonly evaluator: TestEvaluator;

  constructor(
    replayer: TestCaseReplayer,
    evaluator: TestEvaluator = new TestEvaluator()
  ) {
    this.replayer = replayer;
    this.evaluator = evaluator;
  }

  /**
   * Runs the given TestCase multiple times on the live Page to evaluate flakiness.
   */
  async run(
    testCase: TestCase,
    page: Page,
    options: FlakinessOptions = {}
  ): Promise<FlakinessReport> {
    const totalStart = Date.now();
    const rawRunCount = options.runCount ?? DEFAULT_RUN_COUNT;
    const runCount = Math.max(1, Math.min(rawRunCount, MAX_RUN_COUNT));
    const stepDelayMs = options.stepDelayMs ?? 50;

    log.info(
      { event: 'flakiness_start', testCaseId: testCase.id, name: testCase.name, runCount },
      `Starting flakiness evaluation: ${runCount} runs for "${testCase.name}"`
    );

    const runs: FlakinessRunResult[] = [];
    const failureDistribution: Record<string, number> = {};

    for (let i = 1; i <= runCount; i++) {
      log.info({ event: 'flakiness_run_start', runIndex: i, of: runCount }, `[Run ${i}/${runCount}] Executing test`);

      // 1. Clean page state before each run to avoid state contamination
      try {
        if (options.cleanPageBeforeRun) {
          await options.cleanPageBeforeRun(page);
        } else if (testCase.startUrl && testCase.startUrl !== 'about:blank') {
          await page.goto(testCase.startUrl, { waitUntil: 'domcontentloaded' });
        }
      } catch (err) {
        log.warn({ event: 'flakiness_clean_page_error', runIndex: i, error: String(err) }, 'Failed to reset page before run');
      }

      // 2. Replay test case
      const replayResult = await this.replayer.replay(testCase, page, {
        stepDelayMs,
        testCaseId: testCase.id,
        navigateStartUrl: false, // Already navigated during clean step above
      });

      // 3. Evaluate replay result
      const evalResult = await this.evaluator.evaluate(replayResult, testCase, page);

      // 4. Extract first failure information (if any)
      const firstFailure = evalResult.failures[0];
      const failedStep = evalResult.stepEvaluations.find((s) => s.status === 'failed');
      const failedAssertion = evalResult.assertionEvaluations.find((a) => !a.passed);

      if (firstFailure) {
        const cls = firstFailure.classification;
        failureDistribution[cls] = (failureDistribution[cls] ?? 0) + 1;
      }

      runs.push({
        runIndex: i,
        status: evalResult.status,
        durationMs: replayResult.durationMs,
        failedStepOrder: failedStep?.order,
        failedAssertion: failedAssertion?.description,
        failureClassification: firstFailure?.classification,
        errorMessage: firstFailure?.message,
        evidence: firstFailure?.evidence,
      });

      log.info(
        {
          event: 'flakiness_run_complete',
          runIndex: i,
          status: evalResult.status,
          durationMs: replayResult.durationMs,
          classification: firstFailure?.classification,
        },
        `[Run ${i}/${runCount}] Finished: ${evalResult.status.toUpperCase()} (${replayResult.durationMs}ms)`
      );
    }

    // ── 5. Compute Metrics ────────────────────────────────────────
    const passedRuns = runs.filter((r) => r.status === 'passed').length;
    const failedRuns = runs.filter((r) => r.status === 'failed').length;

    const passRate = runCount > 0 ? passedRuns / runCount : 0;
    const failRate = runCount > 0 ? failedRuns / runCount : 0;

    // Flaky rate: proportion of inconsistent runs (0 when 100% pass or 100% fail)
    const flakyRate =
      passedRuns > 0 && failedRuns > 0
        ? (2 * Math.min(passedRuns, failedRuns)) / runCount
        : 0;

    const durations = runs.map((r) => r.durationMs);
    const averageDurationMs = durations.length > 0
      ? durations.reduce((sum, d) => sum + d, 0) / durations.length
      : 0;
    const minDurationMs = durations.length > 0 ? Math.min(...durations) : 0;
    const maxDurationMs = durations.length > 0 ? Math.max(...durations) : 0;

    const durationVariance = durations.length > 0
      ? durations.reduce((acc, d) => acc + Math.pow(d - averageDurationMs, 2), 0) / durations.length
      : 0;

    // ── 6. Deterministic Flakiness Classification ─────────────────
    let classification: FlakinessClassification;
    if (runCount === 0) {
      classification = 'inconclusive';
    } else if (passedRuns === runCount) {
      classification = 'stable_pass';
    } else if (failedRuns === runCount) {
      classification = 'stable_fail';
    } else if (passedRuns > 0 && failedRuns > 0) {
      classification = 'flaky';
    } else {
      classification = 'inconclusive';
    }

    const metrics: FlakinessMetrics = {
      runCount,
      passedRuns,
      failedRuns,
      passRate: Math.round(passRate * 1000) / 1000,
      failRate: Math.round(failRate * 1000) / 1000,
      flakyRate: Math.round(flakyRate * 1000) / 1000,
      averageDurationMs: Math.round(averageDurationMs),
      minDurationMs,
      maxDurationMs,
      durationVariance: Math.round(durationVariance * 100) / 100,
      classification,
      failureDistribution,
    };

    const totalDurationMs = Date.now() - totalStart;

    const report: FlakinessReport = {
      id: crypto.randomUUID(),
      testCaseId: testCase.id,
      testCaseName: testCase.name,
      classification,
      metrics,
      runs,
      createdAt: new Date().toISOString(),
      totalDurationMs,
    };

    const validatedReport = FlakinessReportSchema.parse(report);

    log.info(
      {
        event: 'flakiness_complete',
        testCaseId: testCase.id,
        classification,
        passRate: metrics.passRate,
        flakyRate: metrics.flakyRate,
        totalDurationMs,
      },
      `Flakiness analysis finished: ${classification.toUpperCase()} (pass rate: ${(metrics.passRate * 100).toFixed(1)}%)`
    );

    return validatedReport;
  }
}
