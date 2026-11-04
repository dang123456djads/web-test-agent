/**
 * M8 E2E Integration Tests – TestReporter on Real Chromium & Demo Site
 *
 * Uses REAL Chromium browser against demo-site/index.html.
 * Integrates M1 Executor, M2 Observer, M3 Grounding, M6 Replayer,
 * M7 Evaluator, M7 FlakinessEngine, and M8 Reporter.
 *
 * Scenarios:
 * E2E 1: Successful test (Login) → Replay → Evaluate → Report (status: passed)
 * E2E 2: Failed test (Broken locator / Assertion) → Replay → Evaluate → Report (status: failed, failure captured)
 * E2E 3: Flakiness integration → Report registers flaky count and metrics
 * E2E 4: Full suite export → Generates JSON & HTML, validates Zod schema, checks HTML structure & summary
 */

import * as path from 'path';
import * as fs from 'fs/promises';
import { uniqueTempDir } from '../helpers/temp-dir';
import { PageManager } from '../../src/executor/page-manager';
import { Executor } from '../../src/executor/executor';
import { Observer } from '../../src/observer/observer';
import { GroundingEngine } from '../../src/grounding/grounding-engine';
import { TestCaseReplayer } from '../../src/generator/replay';
import { TestCase } from '../../src/generator/types';
import { TestEvaluator } from '../../src/evaluator/evaluator';
import { FlakinessReport } from '../../src/evaluator/types';
import { TestReporter } from '../../src/reporter/reporter';
import { ReportSchema } from '../../src/reporter/types';

const DEMO_SITE_PATH = path.resolve(__dirname, '../../demo-site/index.html');
const DEMO_URL = `file:///${DEMO_SITE_PATH.replace(/\\/g, '/')}`;
const E2E_REPORTS_DIR = uniqueTempDir('reporter-e2e');

// ─── Test Case Helpers ───────────────────────────────────────────────────

function makeLoginTestCase(): TestCase {
  return {
    id: 'e2e-rep-0001-0000-0000-000000000001',
    name: 'E2E Reporter Login Test',
    description: 'Login using admin credentials',
    startUrl: DEMO_URL,
    preconditions: [],
    steps: [
      {
        order: 1,
        action: { id: 'act-01', type: 'fill', target_description: '#email', value: 'admin@example.com' },
        locator: '#email',
        targetDescription: 'Email input',
        value: 'admin@example.com',
        expectedOutcome: 'Email filled',
      },
      {
        order: 2,
        action: { id: 'act-02', type: 'fill', target_description: '#password', value: 'password123' },
        locator: '#password',
        targetDescription: 'Password input',
        value: 'password123',
        expectedOutcome: 'Password filled',
      },
      {
        order: 3,
        action: { id: 'act-03', type: 'click', target_description: '#login-btn' },
        locator: '#login-btn',
        targetDescription: 'Login button',
        expectedOutcome: 'Logged in',
      },
    ],
    assertions: [
      {
        type: 'url_contains',
        expected: '#dashboard',
        description: 'URL should contain #dashboard',
      },
      {
        type: 'element_visible',
        target: '#dashboard-page',
        description: 'Dashboard page should be visible',
      },
    ],
    metadata: {
      generatedAt: new Date().toISOString(),
      agentGoal: 'Login and verify dashboard',
      stepCount: 3,
      durationMs: 300,
      framework: 'playwright',
      tags: ['e2e', 'login'],
    },
  };
}

function makeBrokenTestCase(): TestCase {
  return {
    id: 'e2e-rep-0002-0000-0000-000000000002',
    name: 'E2E Reporter Broken Test',
    description: 'Should fail due to missing element',
    startUrl: DEMO_URL,
    preconditions: [],
    steps: [
      {
        order: 1,
        action: { id: 'act-fail-01', type: 'click', target_description: '#non-existent-button-999' },
        locator: '#non-existent-button-999',
        targetDescription: 'Totally non-existent button',
      },
    ],
    assertions: [],
    metadata: {
      generatedAt: new Date().toISOString(),
      agentGoal: 'Click missing button',
      stepCount: 1,
      durationMs: 100,
      framework: 'playwright',
      tags: ['e2e', 'fail'],
    },
  };
}

// ─── Test Suite ───────────────────────────────────────────────────────────

describe('M8 E2E: TestReporter Pipeline with Real Chromium on Demo Site', () => {
  let pageManager: PageManager;
  let executor: Executor;
  let observer: Observer;
  let groundingEngine: GroundingEngine;
  let replayer: TestCaseReplayer;
  let evaluator: TestEvaluator;
  let reporter: TestReporter;

  beforeAll(async () => {
    pageManager = new PageManager({
      headless: true,
      viewport: { width: 1280, height: 720 },
    });

    executor = new Executor({ timeoutMs: 3000, retryCount: 1 });
    observer = new Observer();
    groundingEngine = new GroundingEngine({
      confidenceThreshold: 0.70,
      ambiguityThreshold: 0.15,
      enableLlmFallback: false,
    });

    replayer = new TestCaseReplayer(executor, observer, groundingEngine);
    evaluator = new TestEvaluator({ includeEvidence: true });
    reporter = new TestReporter({
      outputDir: E2E_REPORTS_DIR,
      projectName: 'E2E Web Test Agent',
    });

    const page = await pageManager.launch();
    observer.attach(page);
    await page.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });
  });

  afterAll(async () => {
    observer.detach();
    await pageManager.close();

    // Clean up temporary reports
    try {
      await fs.rm(E2E_REPORTS_DIR, { recursive: true, force: true });
    } catch {}
  });

  // ── E2E 1: Successful test → Replay → Evaluate → Report ─────
  it('E2E 1: generates passing report for successful test replay', async () => {
    const page = pageManager.getPage();
    await page.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });

    const tc = makeLoginTestCase();
    const replayResult = await replayer.replay(tc, page, { stepDelayMs: 50 });
    expect(replayResult.status).toBe('passed');

    const evalResult = await evaluator.evaluate(replayResult, tc, page);
    expect(evalResult.status).toBe('passed');

    const report = reporter.buildReport({
      evaluationResults: [evalResult],
    });

    expect(report.summary.total).toBe(1);
    expect(report.summary.passed).toBe(1);
    expect(report.summary.failed).toBe(0);
    expect(report.summary.passRate).toBe(100);
    expect(report.failures).toHaveLength(0);
    expect(report.testResults[0].status).toBe('passed');
    expect(report.testResults[0].stepsExecuted).toBe(3);
    expect(report.testResults[0].assertionsEvaluated).toBe(2);
  });

  // ── E2E 2: Failed test → Replay → Evaluate → Report ─────────
  it('E2E 2: generates failing report and aggregates failure details', async () => {
    const page = pageManager.getPage();
    await page.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });

    const tc = makeBrokenTestCase();
    // Replay with direct replayer without grounding engine to avoid memory resolution
    const replayerNoGrounding = new TestCaseReplayer(executor, observer);
    const replayResult = await replayerNoGrounding.replay(tc, page, { stepDelayMs: 50 });
    expect(replayResult.status).toBe('failed');

    const evalResult = await evaluator.evaluate(replayResult, tc, page);
    expect(evalResult.status).toBe('failed');

    const report = reporter.buildReport({
      evaluationResults: [evalResult],
    });

    expect(report.summary.total).toBe(1);
    expect(report.summary.passed).toBe(0);
    expect(report.summary.failed).toBe(1);
    expect(report.summary.passRate).toBe(0);
    expect(report.failures.length).toBeGreaterThanOrEqual(1);

    const failEntry = report.failures[0];
    expect(failEntry.testCaseName).toBe(tc.name);
    expect(['locator_failure', 'timeout', 'execution_error', 'grounding_failure']).toContain(failEntry.classification);
  });

  // ── E2E 3: Flakiness result integration ──────────────────────
  it('E2E 3: integrates flakiness metrics into final report model', async () => {
    const page = pageManager.getPage();
    await page.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });

    const tc = makeLoginTestCase();
    const replayResult = await replayer.replay(tc, page, { stepDelayMs: 50 });
    const evalResult = await evaluator.evaluate(replayResult, tc, page);

    // Controlled flakiness report
    const flakyReport: FlakinessReport = {
      id: 'e2e-flk-0001-0000-0000-000000000001',
      testCaseId: tc.id,
      testCaseName: tc.name,
      classification: 'flaky',
      metrics: {
        runCount: 5,
        passedRuns: 3,
        failedRuns: 2,
        passRate: 0.6,
        failRate: 0.4,
        flakyRate: 0.4,
        averageDurationMs: 320,
        minDurationMs: 290,
        maxDurationMs: 350,
        durationVariance: 25,
        classification: 'flaky',
        failureDistribution: { timeout: 2 },
      },
      runs: [],
      createdAt: new Date().toISOString(),
      totalDurationMs: 1600,
    };

    const report = reporter.buildReport({
      evaluationResults: [evalResult],
      flakinessReports: [flakyReport],
    });

    expect(report.summary.flakyCount).toBe(1);
    expect(report.flakiness).toHaveLength(1);
    expect(report.flakiness[0].classification).toBe('flaky');
    expect(report.flakiness[0].passRate).toBe(60);
    expect(report.testResults[0].flakinessClassification).toBe('flaky');
  });

  // ── E2E 4: Full suite export to JSON & HTML ──────────────────
  it('E2E 4: executes full suite export to JSON & HTML, validates Zod and content', async () => {
    const page = pageManager.getPage();
    await page.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });

    // 1. Run passing test
    const tcPass = makeLoginTestCase();
    const replayPass = await replayer.replay(tcPass, page, { stepDelayMs: 50 });
    const evalPass = await evaluator.evaluate(replayPass, tcPass, page);

    // 2. Run broken test
    const tcBroken = makeBrokenTestCase();
    const replayerNoGrounding = new TestCaseReplayer(executor, observer);
    const replayBroken = await replayerNoGrounding.replay(tcBroken, page, { stepDelayMs: 50 });
    const evalBroken = await evaluator.evaluate(replayBroken, tcBroken, page);

    // 3. Export all via TestReporter
    const fullResult = await reporter.generateAndExportAll(
      {
        evaluationResults: [evalPass, evalBroken],
        projectName: 'NCKH Full Suite Report',
      },
      {
        jsonFilename: 'full-e2e-report.json',
        htmlFilename: 'full-e2e-report.html',
      }
    );

    // 4. Validate output files exist
    expect(await fs.stat(fullResult.jsonPath)).toBeDefined();
    expect(await fs.stat(fullResult.htmlPath)).toBeDefined();

    // 5. Read back JSON & validate with Zod
    const jsonContent = await fs.readFile(fullResult.jsonPath, 'utf-8');
    const parsedJson = JSON.parse(jsonContent);
    const validatedJson = ReportSchema.parse(parsedJson);

    expect(validatedJson.projectName).toBe('NCKH Full Suite Report');
    expect(validatedJson.summary.total).toBe(2);
    expect(validatedJson.summary.passed).toBe(1);
    expect(validatedJson.summary.failed).toBe(1);
    expect(validatedJson.summary.passRate).toBe(50);
    expect(validatedJson.failures.length).toBeGreaterThanOrEqual(1);

    // 6. Read back HTML & verify contents
    const htmlContent = await fs.readFile(fullResult.htmlPath, 'utf-8');
    expect(htmlContent).toContain('<!DOCTYPE html>');
    expect(htmlContent).toContain('NCKH Full Suite Report');
    expect(htmlContent).toContain(tcPass.name);
    expect(htmlContent).toContain(tcBroken.name);
    expect(htmlContent).toContain('50.0%');
    expect(htmlContent).not.toContain('undefined');
    expect(htmlContent).not.toContain('NaN');

    // 7. Verify console summary
    expect(fullResult.consoleSummary).toContain('NCKH FULL SUITE REPORT – TEST REPORT');
    expect(fullResult.consoleSummary).toContain('Total Tests:        2');
    expect(fullResult.consoleSummary).toContain('Passed:             1');
    expect(fullResult.consoleSummary).toContain('Failed:             1');
  });
});
