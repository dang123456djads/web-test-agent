import { ConsoleReporter } from '../../src/reporter/console-reporter';
import { Report, ReportMetrics } from '../../src/reporter/types';

const DIVIDER = '='.repeat(60);
const SUB_DIVIDER = '-'.repeat(60);

const makeBaseReport = (overrides: Partial<Report> = {}): Report => ({
  reportId: '11111111-1111-4111-8111-111111111111',
  projectName: 'checkout portal',
  startedAt: '2026-10-01T10:00:00.000Z',
  finishedAt: '2026-10-01T10:00:02.500Z',
  durationMs: 2500,
  summary: {
    total: 4,
    passed: 2,
    failed: 1,
    skipped: 1,
    passRate: 50,
    failureRate: 25,
    flakyCount: 1,
  },
  testResults: [],
  failures: [],
  flakiness: [],
  metrics: {} as ReportMetrics,
  healingSummary: {
    healingAttempts: 0,
    healingSuccesses: 0,
    healingFailures: 0,
    healingRate: 0,
  },
  healingAttempts: [],
  ...overrides,
});

describe('ConsoleReporter Unit Tests', () => {
  const reporter = new ConsoleReporter();

  it('renders header, summary with zero healing attempts, and omits optional empty sections', () => {
    const report = makeBaseReport();
    const lines = reporter.render(report).split('\n');

    expect(lines).toEqual([
      DIVIDER,
      'CHECKOUT PORTAL – TEST REPORT',
      DIVIDER,
      '',
      'Run ID:   11111111-1111-4111-8111-111111111111',
      'Started:  2026-10-01T10:00:00.000Z',
      'Finished: 2026-10-01T10:00:02.500Z',
      'Duration: 2500ms',
      '',
      'SUMMARY',
      SUB_DIVIDER,
      'Total Tests:        4',
      'Passed:             2',
      'Failed:             1',
      'Skipped:            1',
      '',
      'Pass Rate:          50.0%',
      'Failure Rate:       25.0%',
      'Flaky Tests:        1',
      '',
      DIVIDER,
    ]);
  });

  it('includes Healing Rate in summary only when healingSummary exists with healingAttempts > 0', () => {
    const reportWithoutSummary = makeBaseReport({
      healingSummary: undefined as unknown as Report['healingSummary'],
      healingAttempts: undefined as unknown as Report['healingAttempts'],
    });
    const linesWithout = reporter.render(reportWithoutSummary).split('\n');
    expect(linesWithout.some((l) => l.startsWith('Healing Rate:'))).toBe(false);
    expect(linesWithout).not.toContain('SELF-HEALING');

    const reportWithZeroAttempts = makeBaseReport({
      healingSummary: {
        healingAttempts: 0,
        healingSuccesses: 0,
        healingFailures: 0,
        healingRate: 0,
      },
    });
    const linesWithZero = reporter.render(reportWithZeroAttempts).split('\n');
    expect(linesWithZero.some((l) => l.startsWith('Healing Rate:'))).toBe(false);

    const reportWithAttempts = makeBaseReport({
      summary: {
        total: 3,
        passed: 2,
        failed: 1,
        skipped: 0,
        passRate: 66.66,
        failureRate: 33.33,
        flakyCount: 0,
      },
      healingSummary: {
        healingAttempts: 4,
        healingSuccesses: 3,
        healingFailures: 1,
        healingRate: 75,
      },
    });
    const linesWithAttempts = reporter.render(reportWithAttempts).split('\n');
    expect(linesWithAttempts).toEqual([
      DIVIDER,
      'CHECKOUT PORTAL – TEST REPORT',
      DIVIDER,
      '',
      'Run ID:   11111111-1111-4111-8111-111111111111',
      'Started:  2026-10-01T10:00:00.000Z',
      'Finished: 2026-10-01T10:00:02.500Z',
      'Duration: 2500ms',
      '',
      'SUMMARY',
      SUB_DIVIDER,
      'Total Tests:        3',
      'Passed:             2',
      'Failed:             1',
      'Skipped:            0',
      '',
      'Pass Rate:          66.7%',
      'Failure Rate:       33.3%',
      'Flaky Tests:        0',
      'Healing Rate:       75.0% (3/4 healed)',
      '',
      DIVIDER,
    ]);
  });

  it('renders TEST RESULTS with PASS, FAIL, and SKIP badges, optional flakiness classification, and step/assert counts', () => {
    const report = makeBaseReport({
      testResults: [
        {
          testCaseId: 'tc-1',
          name: 'Home Page Loads',
          status: 'passed',
          durationMs: 150,
          stepsExecuted: 3,
          assertionsEvaluated: 2,
          failureClassifications: [],
        },
        {
          testCaseId: 'tc-2',
          name: 'Submit Payment Form',
          status: 'failed',
          durationMs: 420,
          stepsExecuted: 5,
          assertionsEvaluated: 1,
          failureClassifications: ['assertion_failure'],
          flakinessClassification: 'flaky',
        },
        {
          testCaseId: 'tc-3',
          name: 'Export Receipt PDF',
          status: 'skipped',
          durationMs: 0,
          stepsExecuted: 0,
          assertionsEvaluated: 0,
          failureClassifications: [],
          flakinessClassification: 'stable_pass',
        },
      ],
    });

    const lines = reporter.render(report).split('\n');
    const sectionStart = lines.indexOf('TEST RESULTS') - 1;
    expect(lines.slice(sectionStart, sectionStart + 8)).toEqual([
      SUB_DIVIDER,
      'TEST RESULTS',
      SUB_DIVIDER,
      '[PASS] Home Page Loads - 150ms [steps: 3, asserts: 2]',
      '[FAIL] Submit Payment Form (flaky) - 420ms [steps: 5, asserts: 1]',
      '[SKIP] Export Receipt PDF (stable_pass) - 0ms [steps: 0, asserts: 0]',
      '',
      DIVIDER,
    ]);
  });

  it('renders FAILURES section with optional Step (including stepOrder 0), Locator, and Target lines', () => {
    const report = makeBaseReport({
      failures: [
        {
          testCaseId: 'tc-1',
          testCaseName: 'Zero Step Failure',
          classification: 'locator_failure',
          stepOrder: 0,
          locator: '#submit-btn',
          target: 'Submit Button',
          message: 'Button locator did not resolve',
        },
        {
          testCaseId: 'tc-2',
          testCaseName: 'Minimal Failure Entry',
          classification: 'timeout',
          message: 'Navigation timed out after 30000ms',
        },
      ],
    });

    const lines = reporter.render(report).split('\n');
    const sectionStart = lines.indexOf('FAILURES') - 1;
    expect(lines.slice(sectionStart)).toEqual([
      SUB_DIVIDER,
      'FAILURES',
      SUB_DIVIDER,
      '[FAIL] Zero Step Failure',
      '  Classification: locator_failure',
      '  Step: 0',
      '  Locator: #submit-btn',
      '  Target: Submit Button',
      '  Message: Button locator did not resolve',
      '',
      '[FAIL] Minimal Failure Entry',
      '  Classification: timeout',
      '  Message: Navigation timed out after 30000ms',
      '',
      DIVIDER,
    ]);
  });

  it('renders FLAKINESS section with [FLAKY] and uppercased non-flaky classification badges, rates, and runs', () => {
    const report = makeBaseReport({
      flakiness: [
        {
          testCaseId: 'tc-1',
          testCaseName: 'Intermittent Modal Test',
          classification: 'flaky',
          totalRuns: 5,
          passedRuns: 3,
          failedRuns: 2,
          passRate: 60,
          failRate: 40,
          failureDistribution: { timeout: 2 },
        },
        {
          testCaseId: 'tc-2',
          testCaseName: 'Consistent Login Test',
          classification: 'stable_pass',
          totalRuns: 4,
          passedRuns: 4,
          failedRuns: 0,
          passRate: 100,
          failRate: 0,
          failureDistribution: {},
        },
      ],
    });

    const lines = reporter.render(report).split('\n');
    const sectionStart = lines.indexOf('FLAKINESS') - 1;
    expect(lines.slice(sectionStart)).toEqual([
      SUB_DIVIDER,
      'FLAKINESS',
      SUB_DIVIDER,
      '[FLAKY] Intermittent Modal Test',
      '  Pass rate: 60.0%',
      '  Fail rate: 40.0%',
      '  Runs: 5 (Passed: 3, Failed: 2)',
      '',
      '[STABLE_PASS] Consistent Login Test',
      '  Pass rate: 100.0%',
      '  Fail rate: 0.0%',
      '  Runs: 4 (Passed: 4, Failed: 0)',
      '',
      DIVIDER,
    ]);
  });

  it('renders SELF-HEALING section with [HEALED]/[UNHEALED], null healedLocator as N/A, and optional Strategy and Details lines', () => {
    const report = makeBaseReport({
      healingAttempts: [
        {
          success: true,
          originalLocator: '#old-login',
          healedLocator: '[data-testid="login-btn"]',
          strategy: 'testid-fallback',
          confidence: 0.875,
          reason: 'Matched by data-testid attribute',
        },
        {
          success: false,
          originalLocator: '.missing-nav',
          healedLocator: null,
        },
      ],
    });

    const lines = reporter.render(report).split('\n');
    const sectionStart = lines.indexOf('SELF-HEALING') - 1;
    expect(lines.slice(sectionStart)).toEqual([
      SUB_DIVIDER,
      'SELF-HEALING',
      SUB_DIVIDER,
      '[HEALED] #old-login -> [data-testid="login-btn"]',
      '  Strategy: testid-fallback (confidence: 87.5%)',
      '  Details: Matched by data-testid attribute',
      '',
      '[UNHEALED] .missing-nav -> N/A',
      '',
      DIVIDER,
    ]);
  });

  it('prints the rendered report to console.log exactly once', () => {
    const report = makeBaseReport();
    const expectedOutput = reporter.render(report);
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

    try {
      reporter.print(report);
      expect(logSpy).toHaveBeenCalledTimes(1);
      expect(logSpy).toHaveBeenCalledWith(expectedOutput);
    } finally {
      logSpy.mockRestore();
    }
  });
});
