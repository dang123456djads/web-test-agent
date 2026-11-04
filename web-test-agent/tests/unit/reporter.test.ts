import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { uniqueTempDir } from '../helpers/temp-dir';
import { JsonReporter } from '../../src/reporter/json-reporter';
import { ConsoleReporter } from '../../src/reporter/console-reporter';
import { TestReporter } from '../../src/reporter/reporter';
import { ReportBuilder } from '../../src/reporter/report-builder';
import { Report, ReportSchema } from '../../src/reporter/types';
import { EvaluationResult, FlakinessReport } from '../../src/evaluator/types';

describe('M8 Unit: JSON Reporter, Console Reporter & Facade', () => {
  const tmpReportsDir = uniqueTempDir('reporter-unit');

  const makeSampleReport = (): Report => {
    return ReportBuilder.build({
      projectName: 'Sample Test Project',
      startedAt: '2026-09-30T10:00:00.000Z',
      finishedAt: '2026-09-30T10:00:05.000Z',
      evaluationResults: [
        {
          evaluationId: '11111111-1111-4111-8111-111111111111',
          testCaseId: 'tc-01',
          testCaseName: 'Login Success',
          status: 'passed',
          failureClassifications: [],
          failures: [],
          stepEvaluations: [],
          assertionEvaluations: [],
          metrics: {
            totalSteps: 3,
            passedSteps: 3,
            failedSteps: 0,
            skippedSteps: 0,
            totalAssertions: 1,
            passedAssertions: 1,
            failedAssertions: 0,
            executionDurationMs: 300,
            failureCount: 0,
            failureTypes: [],
          },
          evaluatedAt: '2026-09-30T10:00:02.000Z',
          durationMs: 300,
        },
        {
          evaluationId: '22222222-2222-4222-8222-222222222222',
          testCaseId: 'tc-02',
          testCaseName: 'Invalid Password Error',
          status: 'failed',
          failureClassifications: ['assertion_failure'],
          failures: [
            {
              classification: 'assertion_failure',
              message: 'Expected error message to be visible',
              stepOrder: 2,
              locator: '.error-msg',
            },
          ],
          stepEvaluations: [],
          assertionEvaluations: [],
          metrics: {
            totalSteps: 2,
            passedSteps: 1,
            failedSteps: 1,
            skippedSteps: 0,
            totalAssertions: 1,
            passedAssertions: 0,
            failedAssertions: 1,
            executionDurationMs: 400,
            failureCount: 1,
            failureTypes: ['assertion_failure'],
          },
          evaluatedAt: '2026-09-30T10:00:04.000Z',
          durationMs: 400,
        },
      ],
      flakinessReports: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          testCaseId: 'tc-02',
          testCaseName: 'Invalid Password Error',
          classification: 'flaky',
          metrics: {
            runCount: 5,
            passedRuns: 3,
            failedRuns: 2,
            passRate: 0.6,
            failRate: 0.4,
            flakyRate: 0.4,
            averageDurationMs: 400,
            minDurationMs: 350,
            maxDurationMs: 450,
            durationVariance: 20,
            classification: 'flaky',
            failureDistribution: { assertion_failure: 2 },
          },
          runs: [],
          createdAt: '2026-09-30T10:00:05.000Z',
          totalDurationMs: 2000,
        },
      ],
    });
  };

  afterAll(async () => {
    // Cleanup temporary test directory
    try {
      await fs.rm(tmpReportsDir, { recursive: true, force: true });
    } catch {}
  });

  describe('JSON Reporter', () => {
    it('produces valid JSON matching the Report schema', () => {
      const reporter = new JsonReporter(tmpReportsDir);
      const report = makeSampleReport();

      const jsonStr = reporter.render(report);
      expect(typeof jsonStr).toBe('string');

      const parsed = JSON.parse(jsonStr);
      // Validate with Zod
      const validated = ReportSchema.parse(parsed);
      expect(validated.projectName).toBe('Sample Test Project');
      expect(validated.summary.total).toBe(2);
      expect(validated.summary.passed).toBe(1);
      expect(validated.summary.failed).toBe(1);
      expect(validated.summary.flakyCount).toBe(1);
    });

    it('saves JSON file and creates directories recursively', async () => {
      const reporter = new JsonReporter(tmpReportsDir);
      const report = makeSampleReport();

      const filePath = await reporter.save(report, { filename: 'custom-report.json' });
      expect(filePath).toContain('custom-report.json');

      const fileContent = await fs.readFile(filePath, 'utf-8');
      const parsed = JSON.parse(fileContent);
      expect(ReportSchema.safeParse(parsed).success).toBe(true);
    });

    it('contains no circular or Playwright runtime objects', () => {
      const reporter = new JsonReporter(tmpReportsDir);
      const report = makeSampleReport();
      const json = reporter.render(report);

      expect(json).not.toContain('[object Object]');
      expect(json).not.toContain('Page');
      expect(json).not.toContain('Browser');
      expect(json).not.toContain('Locator');
    });
  });

  describe('Console Reporter', () => {
    it('renders structured terminal output with all sections', () => {
      const reporter = new ConsoleReporter();
      const report = makeSampleReport();

      const output = reporter.render(report);

      expect(output).toContain('SAMPLE TEST PROJECT – TEST REPORT');
      expect(output).toContain('Total Tests:        2');
      expect(output).toContain('Passed:             1');
      expect(output).toContain('Failed:             1');
      expect(output).toContain('Pass Rate:          50.0%');
      expect(output).toContain('Flaky Tests:        1');
      expect(output).toContain('FAILURES');
      expect(output).toContain('[FAIL] Invalid Password Error');
      expect(output).toContain('Classification: assertion_failure');
      expect(output).toContain('Locator: .error-msg');
      expect(output).toContain('FLAKINESS');
      expect(output).toContain('[FLAKY] Invalid Password Error');
      expect(output).toContain('Pass rate: 60.0%');
    });

    it('handles empty report gracefully without crashing', () => {
      const reporter = new ConsoleReporter();
      const emptyReport = ReportBuilder.build({});

      const output = reporter.render(emptyReport);
      expect(output).toContain('Total Tests:        0');
      expect(output).toContain('Pass Rate:          0.0%');
      expect(output).not.toContain('NaN');
    });
  });

  describe('TestReporter Facade', () => {
    it('builds and exports both JSON and HTML in one call', async () => {
      const testReporter = new TestReporter({ outputDir: tmpReportsDir });
      const report = makeSampleReport();

      const result = await testReporter.generateAndExportAll(
        {
          evaluationResults: report.testResults.map((t) => ({
            evaluationId: '11111111-1111-4111-8111-111111111111',
            testCaseId: t.testCaseId,
            testCaseName: t.name,
            status: t.status === 'skipped' ? 'failed' : t.status,
            failureClassifications: t.failureClassifications,
            failures: t.failures ?? [],
            stepEvaluations: [],
            assertionEvaluations: [],
            metrics: {
              totalSteps: t.stepsExecuted,
              passedSteps: t.stepsExecuted,
              failedSteps: 0,
              skippedSteps: 0,
              totalAssertions: t.assertionsEvaluated,
              passedAssertions: t.assertionsEvaluated,
              failedAssertions: 0,
              executionDurationMs: t.durationMs,
              failureCount: 0,
              failureTypes: [],
            },
            evaluatedAt: '2026-09-30T10:00:00.000Z',
            durationMs: t.durationMs,
          })),
        },
        { jsonFilename: 'facade-test.json', htmlFilename: 'facade-test.html' }
      );

      expect(result.report.summary.total).toBe(2);
      expect(await fs.stat(result.jsonPath)).toBeDefined();
      expect(await fs.stat(result.htmlPath)).toBeDefined();
      expect(result.consoleSummary).toContain('TEST REPORT');
    });
  });
});
