import { randomUUID } from 'node:crypto';
import { getLogger } from '../logger';
import {
  Report,
  ReportSchema,
  ReportBuilderInput,
  TestReportEntry,
  FailureReportEntry,
  FlakinessReportEntry,
  ReportSummary,
  ReportMetrics,
} from './types';

// ============================================================
// Report Builder – web-test-agent / src/reporter/report-builder.ts
// Aggregates EvaluationResult[] and FlakinessReport[] into a
// validated Report data model.
// ============================================================

const log = getLogger('report-builder');

export class ReportBuilder {
  /**
   * Builds and validates a central Report model from evaluation and flakiness data.
   */
  static build(input: ReportBuilderInput = {}): Report {
    const started = input.startedAt ?? new Date().toISOString();
    const finished = input.finishedAt ?? new Date().toISOString();
    const evalResults = input.evaluationResults ?? [];
    const flakinessReports = input.flakinessReports ?? [];
    const skippedTests = input.skippedTests ?? [];

    const flakinessMap = new Map<string, (typeof flakinessReports)[number]>();
    for (const fr of flakinessReports) {
      flakinessMap.set(fr.testCaseId, fr);
    }

    // 1. Process Test Results
    const testResults: TestReportEntry[] = [];
    const failures: FailureReportEntry[] = [];
    const failureDistribution: Record<string, number> = {};

    let totalSteps = 0;
    let totalAssertions = 0;
    let evalDurationSum = 0;

    for (const er of evalResults) {
      const flakiness = flakinessMap.get(er.testCaseId);
      const testName = er.testCaseName || er.testCaseId;
      // Test run time (replay), not the evaluator's own time; older results may lack it
      const duration = er.metrics?.executionDurationMs ?? er.durationMs ?? 0;
      evalDurationSum += duration;

      const stepsCount = er.metrics?.totalSteps ?? er.stepEvaluations?.length ?? 0;
      const assertionsCount = er.metrics?.totalAssertions ?? er.assertionEvaluations?.length ?? 0;
      totalSteps += stepsCount;
      totalAssertions += assertionsCount;

      let passRate: number | undefined;
      if (flakiness) {
        passRate = Math.round(flakiness.metrics.passRate * 10000) / 100;
      } else {
        passRate = er.status === 'passed' ? 100 : 0;
      }

      testResults.push({
        testCaseId: er.testCaseId,
        name: testName,
        status: er.status,
        durationMs: duration,
        stepsExecuted: stepsCount,
        assertionsEvaluated: assertionsCount,
        failureClassifications: er.failureClassifications ?? [],
        flakinessClassification: flakiness?.classification,
        passRate,
        failures: er.failures,
      });

      // Extract failure details
      if (er.failures && er.failures.length > 0) {
        for (const f of er.failures) {
          const cls = f.classification;
          failureDistribution[cls] = (failureDistribution[cls] ?? 0) + 1;
          failures.push({
            testCaseId: er.testCaseId,
            testCaseName: testName,
            stepOrder: f.stepOrder,
            classification: f.classification,
            message: f.message,
            locator: f.locator,
            target: f.target,
            expected: f.expected,
            actual: f.actual,
          });
        }
      }
    }

    // Process Skipped Tests
    for (const sk of skippedTests) {
      testResults.push({
        testCaseId: sk.testCaseId,
        name: sk.name,
        status: 'skipped',
        durationMs: sk.durationMs ?? 0,
        stepsExecuted: 0,
        assertionsEvaluated: 0,
        failureClassifications: [],
        passRate: 0,
      });
    }

    // 2. Process Flakiness Reports
    const flakiness: FlakinessReportEntry[] = [];
    const flakinessDistribution: Record<string, number> = {
      stable_pass: 0,
      stable_fail: 0,
      flaky: 0,
      inconclusive: 0,
    };

    let flakyCount = 0;
    for (const fr of flakinessReports) {
      const cls = fr.classification;
      flakinessDistribution[cls] = (flakinessDistribution[cls] ?? 0) + 1;
      if (cls === 'flaky') {
        flakyCount++;
      }

      flakiness.push({
        testCaseId: fr.testCaseId,
        testCaseName: fr.testCaseName || fr.testCaseId,
        classification: fr.classification,
        totalRuns: fr.metrics.runCount,
        passedRuns: fr.metrics.passedRuns,
        failedRuns: fr.metrics.failedRuns,
        passRate: Math.round(fr.metrics.passRate * 10000) / 100,
        failRate: Math.round(fr.metrics.failRate * 10000) / 100,
        failureDistribution: fr.metrics.failureDistribution ?? {},
      });
    }

    // 3. Compute Summary Counts & Rates
    const total = testResults.length;
    const passed = testResults.filter((t) => t.status === 'passed').length;
    const failed = testResults.filter((t) => t.status === 'failed').length;
    const skipped = testResults.filter((t) => t.status === 'skipped').length;

    const passRate = total === 0 ? 0 : Math.round((passed / total) * 10000) / 100;
    const failureRate = total === 0 ? 0 : Math.round((failed / total) * 10000) / 100;

    const summary: ReportSummary = {
      total,
      passed,
      failed,
      skipped,
      passRate,
      failureRate,
      flakyCount,
    };

    // Calculate total duration
    const startedMs = new Date(started).getTime();
    const finishedMs = new Date(finished).getTime();
    const elapsedMs = Math.max(0, finishedMs - startedMs);
    const durationMs = elapsedMs > 0 ? elapsedMs : evalDurationSum;
    const averageDurationMs = total > 0 ? Math.round((durationMs / total) * 100) / 100 : 0;

    // 4. Compute Metrics
    const metrics: ReportMetrics = {
      totalTests: total,
      passedTests: passed,
      failedTests: failed,
      skippedTests: skipped,
      passRate,
      failureRate,
      flakyTests: flakyCount,
      totalDurationMs: durationMs,
      averageDurationMs,
      totalSteps,
      totalAssertions,
      failureDistribution,
      flakinessDistribution,
    };

    // 5. Compute Healing Summary
    const healingAttempts = input.healingAttempts ?? [];
    let healingSummary = input.healingSummary;
    if (!healingSummary) {
      const hAttempts = healingAttempts.length;
      const hSuccesses = healingAttempts.filter((a: any) => a.success).length;
      const hFailures = healingAttempts.filter((a: any) => !a.success).length;
      const hRate = hAttempts > 0 ? Math.round((hSuccesses / hAttempts) * 10000) / 100 : 0;
      healingSummary = {
        healingAttempts: hAttempts,
        healingSuccesses: hSuccesses,
        healingFailures: hFailures,
        healingRate: hRate,
      };
    }

    // 6. Construct & Validate Final Report
    const report: Report = {
      reportId: input.reportId ?? randomUUID(),
      projectName: input.projectName ?? 'AI Web Test Agent',
      startedAt: started,
      finishedAt: finished,
      durationMs,
      summary,
      testResults,
      failures,
      flakiness,
      metrics,
      healingSummary,
      healingAttempts,
      metadata: input.metadata,
    };

    try {
      const validated = ReportSchema.parse(report);
      log.info(
        {
          event: 'report_built',
          reportId: validated.reportId,
          total,
          passed,
          failed,
          skipped,
          passRate,
          flakyCount,
        },
        `Report successfully built: ${passed}/${total} passed (${passRate}%)`
      );
      return validated;
    } catch (err) {
      log.error({ event: 'report_validation_error', error: String(err) }, 'Built report failed Zod schema validation');
      throw err;
    }
  }
}
