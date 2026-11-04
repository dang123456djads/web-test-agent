import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { uniqueTempDir } from '../helpers/temp-dir';
import { HtmlReporter, escapeHtml } from '../../src/reporter/html-reporter';
import { ReportBuilder } from '../../src/reporter/report-builder';

describe('M8 Unit: HtmlReporter & HTML Escaping', () => {
  const tmpReportsDir = uniqueTempDir('html-reporter');

  afterAll(async () => {
    try {
      await fs.rm(tmpReportsDir, { recursive: true, force: true });
    } catch {}
  });

  describe('escapeHtml utility', () => {
    it('escapes &, <, >, ", and single quotes correctly', () => {
      expect(escapeHtml('<script>alert("xss & \'hack\'")</script>')).toBe(
        '&lt;script&gt;alert(&quot;xss &amp; &#39;hack&#39;&quot;)&lt;/script&gt;'
      );
    });

    it('handles null and undefined gracefully without throwing', () => {
      expect(escapeHtml(null)).toBe('');
      expect(escapeHtml(undefined)).toBe('');
      expect(escapeHtml(123)).toBe('123');
    });
  });

  describe('HTML Report Rendering', () => {
    it('renders a complete standalone HTML document with valid structure', () => {
      const reporter = new HtmlReporter(tmpReportsDir);
      const report = ReportBuilder.build({
        projectName: 'Safe Project',
        evaluationResults: [
          {
            evaluationId: '11111111-1111-4111-8111-111111111111',
            testCaseId: 'tc-01',
            testCaseName: 'Normal Test',
            status: 'passed',
            failureClassifications: [],
            failures: [],
            stepEvaluations: [],
            assertionEvaluations: [],
            metrics: {
              totalSteps: 2,
              passedSteps: 2,
              failedSteps: 0,
              skippedSteps: 0,
              totalAssertions: 1,
              passedAssertions: 1,
              failedAssertions: 0,
              executionDurationMs: 100,
              failureCount: 0,
              failureTypes: [],
            },
            evaluatedAt: '2026-09-30T10:00:00.000Z',
            durationMs: 100,
          },
        ],
      });

      const html = reporter.render(report);

      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('<html lang="en">');
      expect(html).toContain('Safe Project – Test Execution Report');
      expect(html).toContain('Normal Test');
      expect(html).toContain('badge-pass');
      expect(html).toContain('100.0%');
      expect(html).not.toContain('undefined');
      expect(html).not.toContain('NaN');
    });

    it('escapes malicious user-generated content in test names and error messages', () => {
      const reporter = new HtmlReporter(tmpReportsDir);
      const maliciousName = '<img src=x onerror=alert(1)>';
      const maliciousMsg = '<script>document.cookie</script>';
      const maliciousLocator = 'button[data-id="\" onclick=\"evil()"]';

      const report = ReportBuilder.build({
        projectName: 'Injection Test <script>',
        evaluationResults: [
          {
            evaluationId: '22222222-2222-4222-8222-222222222222',
            testCaseId: 'tc-xss',
            testCaseName: maliciousName,
            status: 'failed',
            failureClassifications: ['locator_failure'],
            failures: [
              {
                classification: 'locator_failure',
                message: maliciousMsg,
                stepOrder: 1,
                locator: maliciousLocator,
                target: '<b style="color:red">hack</b>',
              },
            ],
            stepEvaluations: [],
            assertionEvaluations: [],
            metrics: {
              totalSteps: 1,
              passedSteps: 0,
              failedSteps: 1,
              skippedSteps: 0,
              totalAssertions: 0,
              passedAssertions: 0,
              failedAssertions: 0,
              executionDurationMs: 100,
              failureCount: 1,
              failureTypes: ['locator_failure'],
            },
            evaluatedAt: '2026-09-30T10:00:00.000Z',
            durationMs: 100,
          },
        ],
      });

      const html = reporter.render(report);

      // Verify malicious tags are strictly escaped and do NOT exist in raw form
      expect(html).not.toContain('<img src=x');
      expect(html).not.toContain('<script>document.cookie');
      expect(html).not.toContain('<script>');
      expect(html).not.toContain('<b style="color:red">');

      // Verify escaped equivalents exist
      expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
      expect(html).toContain('&lt;script&gt;document.cookie&lt;/script&gt;');
      expect(html).toContain('&lt;b style=&quot;color:red&quot;&gt;hack&lt;/b&gt;');
    });

    it('renders flakiness section with proper badge classes', () => {
      const reporter = new HtmlReporter(tmpReportsDir);
      const report = ReportBuilder.build({
        projectName: 'Flakiness Test',
        flakinessReports: [
          {
            id: '33333333-3333-4333-8333-333333333333',
            testCaseId: 'tc-flk',
            testCaseName: 'Flaky Checkout',
            classification: 'flaky',
            metrics: {
              runCount: 5,
              passedRuns: 3,
              failedRuns: 2,
              passRate: 0.6,
              failRate: 0.4,
              flakyRate: 0.4,
              averageDurationMs: 100,
              minDurationMs: 90,
              maxDurationMs: 110,
              durationVariance: 10,
              classification: 'flaky',
              failureDistribution: { timeout: 2 },
            },
            runs: [],
            createdAt: '2026-09-30T10:00:00.000Z',
            totalDurationMs: 500,
          },
        ],
      });

      const html = reporter.render(report);
      expect(html).toContain('Flaky Checkout');
      expect(html).toContain('badge-flaky');
      expect(html).toContain('60.0%');
      expect(html).toContain('40.0%');
    });

    it('saves HTML to file on disk', async () => {
      const reporter = new HtmlReporter(tmpReportsDir);
      const report = ReportBuilder.build({ projectName: 'Disk Test' });

      const filePath = await reporter.save(report, { filename: 'output.html' });
      expect(filePath).toContain('output.html');

      const content = await fs.readFile(filePath, 'utf-8');
      expect(content).toContain('Disk Test');
      expect(content).toContain('<!DOCTYPE html>');
    });
  });

  describe('Run ID header', () => {
    it('shows the dashboard run id as Run ID and keeps the report id as Report ID', () => {
      const report = ReportBuilder.build({
        reportId: 'aaaaaaaa-0000-4000-8000-000000000001',
        metadata: { runId: '6198f8ca-bfa8-4d68-af4e-ac1f063b894a', objective: 'login' },
      });
      const html = new HtmlReporter(tmpReportsDir).render(report);

      expect(html).toContain('<span>Run ID: <strong>6198f8ca-bfa8-4d68-af4e-ac1f063b894a</strong></span>');
      expect(html).toContain('<span>Report ID: <strong>aaaaaaaa-0000-4000-8000-000000000001</strong></span>');
      expect(html).not.toContain('Run ID: <strong>aaaaaaaa-0000-4000-8000-000000000001');
    });

    it('labels only the report id when the caller gave no run id', () => {
      const report = ReportBuilder.build({ reportId: 'bbbbbbbb-0000-4000-8000-000000000002' });
      const html = new HtmlReporter(tmpReportsDir).render(report);

      expect(html).not.toContain('Run ID:');
      expect(html).toContain('<span>Report ID: <strong>bbbbbbbb-0000-4000-8000-000000000002</strong></span>');
    });

    it('escapes the run id', () => {
      const report = ReportBuilder.build({ metadata: { runId: '<b>x</b>' } });
      expect(new HtmlReporter(tmpReportsDir).render(report)).toContain('Run ID: <strong>&lt;b&gt;x&lt;/b&gt;</strong>');
    });
  });
});
