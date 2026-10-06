import { Report } from './types';

// ============================================================
// Console Reporter - web-test-agent / src/reporter/console-reporter.ts
// Formats a Report into a clean, human-readable terminal output.
// ============================================================

export class ConsoleReporter {
  /**
   * Renders the report model into a structured console string.
   */
  render(report: Report): string {
    const lines: string[] = [];
    const divider = '='.repeat(60);
    const subDivider = '-'.repeat(60);

    lines.push(divider);
    lines.push(`${report.projectName.toUpperCase()} – TEST REPORT`);
    lines.push(divider);
    lines.push('');
    lines.push(`Run ID:   ${report.reportId}`);
    lines.push(`Started:  ${report.startedAt}`);
    lines.push(`Finished: ${report.finishedAt}`);
    lines.push(`Duration: ${report.durationMs}ms`);
    lines.push('');

    // Summary Section
    lines.push('SUMMARY');
    lines.push(subDivider);
    lines.push(`Total Tests:        ${report.summary.total}`);
    lines.push(`Passed:             ${report.summary.passed}`);
    lines.push(`Failed:             ${report.summary.failed}`);
    lines.push(`Skipped:            ${report.summary.skipped}`);
    lines.push('');
    lines.push(`Pass Rate:          ${report.summary.passRate.toFixed(1)}%`);
    lines.push(`Failure Rate:       ${report.summary.failureRate.toFixed(1)}%`);
    lines.push(`Flaky Tests:        ${report.summary.flakyCount}`);
    if (report.healingSummary && report.healingSummary.healingAttempts > 0) {
      lines.push(`Healing Rate:       ${report.healingSummary.healingRate.toFixed(1)}% (${report.healingSummary.healingSuccesses}/${report.healingSummary.healingAttempts} healed)`);
    }
    lines.push('');

    // Test Results Overview
    if (report.testResults.length > 0) {
      lines.push(subDivider);
      lines.push('TEST RESULTS');
      lines.push(subDivider);
      for (const t of report.testResults) {
        const badge = t.status === 'passed' ? '[PASS]' : t.status === 'failed' ? '[FAIL]' : '[SKIP]';
        const flkBadge = t.flakinessClassification ? ` (${t.flakinessClassification})` : '';
        lines.push(`${badge} ${t.name}${flkBadge} - ${t.durationMs}ms [steps: ${t.stepsExecuted}, asserts: ${t.assertionsEvaluated}]`);
      }
      lines.push('');
    }

    // Failures Section
    if (report.failures.length > 0) {
      lines.push(subDivider);
      lines.push('FAILURES');
      lines.push(subDivider);
      for (const f of report.failures) {
        lines.push(`[FAIL] ${f.testCaseName}`);
        lines.push(`  Classification: ${f.classification}`);
        if (f.stepOrder !== undefined) {
          lines.push(`  Step: ${f.stepOrder}`);
        }
        if (f.locator) {
          lines.push(`  Locator: ${f.locator}`);
        }
        if (f.target) {
          lines.push(`  Target: ${f.target}`);
        }
        lines.push(`  Message: ${f.message}`);
        lines.push('');
      }
    }

    // Flakiness Section
    if (report.flakiness.length > 0) {
      lines.push(subDivider);
      lines.push('FLAKINESS');
      lines.push(subDivider);
      for (const flk of report.flakiness) {
        const badge = flk.classification === 'flaky' ? '[FLAKY]' : `[${flk.classification.toUpperCase()}]`;
        lines.push(`${badge} ${flk.testCaseName}`);
        lines.push(`  Pass rate: ${flk.passRate.toFixed(1)}%`);
        lines.push(`  Fail rate: ${flk.failRate.toFixed(1)}%`);
        lines.push(`  Runs: ${flk.totalRuns} (Passed: ${flk.passedRuns}, Failed: ${flk.failedRuns})`);
        lines.push('');
      }
    }

    // Self-Healing Section
    if (report.healingAttempts && report.healingAttempts.length > 0) {
      lines.push(subDivider);
      lines.push('SELF-HEALING');
      lines.push(subDivider);
      for (const h of report.healingAttempts) {
        const badge = h.success ? '[HEALED]' : '[UNHEALED]';
        lines.push(`${badge} ${h.originalLocator} -> ${h.healedLocator ?? 'N/A'}`);
        if (h.strategy) {
          lines.push(`  Strategy: ${h.strategy} (confidence: ${(h.confidence * 100).toFixed(1)}%)`);
        }
        if (h.reason) {
          lines.push(`  Details: ${h.reason}`);
        }
        lines.push('');
      }
    }

    lines.push(divider);
    return lines.join('\n');
  }

  /**
   * Prints the rendered report to console stdout.
   */
  print(report: Report): void {
    console.log(this.render(report));
  }
}
