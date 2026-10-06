/**
 * M7 E2E Integration Tests – TestEvaluator & FlakinessEngine on Real Chromium
 *
 * Uses REAL Chromium browser against demo-site/index.html.
 * No mocks for browser behavior; only the LLM/Planner is scripted.
 *
 * Scenarios:
 * E2E 1: Replayer produces passing result → Evaluator reports status='passed'
 * E2E 2: Replayer produces failed result (bad locator) → Evaluator reports status='failed' with locator_failure
 * E2E 3: Evaluator detects assertion failure on wrong page state
 * E2E 4: FlakinessEngine – stable_pass on login test case (3 runs)
 * E2E 5: FlakinessEngine – stable_fail on broken test case (wrong locator)
 * E2E 6: FlakinessEngine – FlakinessReport validates Zod schema on real runs
 */

import * as path from 'path';
import { PageManager } from '../../src/executor/page-manager';
import { Executor } from '../../src/executor/executor';
import { Observer } from '../../src/observer/observer';
import { GroundingEngine } from '../../src/grounding/grounding-engine';
import { TestCaseReplayer } from '../../src/generator/replay';
import { TestCase } from '../../src/generator/types';
import { TestEvaluator } from '../../src/evaluator/evaluator';
import { FlakinessEngine } from '../../src/evaluator/flakiness';
import { EvaluationResultSchema, FlakinessReportSchema } from '../../src/evaluator/types';

const DEMO_SITE_PATH = path.resolve(__dirname, '../../demo-site/index.html');
const DEMO_URL = `file:///${DEMO_SITE_PATH.replace(/\\/g, '/')}`;

// ─── Test Case Factories ──────────────────────────────────────────────────

function makeLoginTestCase(): TestCase {
  return {
    id: 'e2e-eval-0001-0000-0000-000000000001',
    name: 'E2E Login Test',
    description: 'Login using admin@example.com',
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
      agentGoal: 'Login to the demo site',
      stepCount: 3,
      durationMs: 500,
      framework: 'playwright',
      tags: ['e2e', 'login'],
    },
  };
}

function makeBrokenTestCase(): TestCase {
  return {
    id: 'e2e-eval-0002-0000-0000-000000000002',
    name: 'E2E Broken Test (Wrong Locator)',
    description: 'Should fail due to non-existent locator',
    startUrl: DEMO_URL,
    preconditions: [],
    steps: [
      {
        order: 1,
        action: { id: 'act-broken-01', type: 'click', target_description: '#non-existent-button-xyz' },
        locator: '#non-existent-button-xyz',
        targetDescription: 'Non-existent button',
        expectedOutcome: 'Should fail',
      },
    ],
    assertions: [],
    metadata: {
      generatedAt: new Date().toISOString(),
      agentGoal: 'Click non-existent button',
      stepCount: 1,
      durationMs: 100,
      framework: 'playwright',
      tags: ['e2e', 'broken'],
    },
  };
}

// ─── Test Suite ───────────────────────────────────────────────────────────

describe('M7 E2E: TestEvaluator & FlakinessEngine on Demo Site (Real Chromium)', () => {
  let pageManager: PageManager;
  let executor: Executor;
  let observer: Observer;
  let groundingEngine: GroundingEngine;
  let replayer: TestCaseReplayer;
  let evaluator: TestEvaluator;
  let flakinessEngine: FlakinessEngine;

  beforeAll(async () => {
    const fs = await import('fs');
    expect(fs.existsSync(DEMO_SITE_PATH)).toBe(true);

    pageManager = new PageManager({
      headless: true,
      viewport: { width: 1280, height: 720 },
    });

    executor = new Executor({ timeoutMs: 8000, retryCount: 1 });
    observer = new Observer();
    groundingEngine = new GroundingEngine({
      confidenceThreshold: 0.70,
      ambiguityThreshold: 0.15,
      enableLlmFallback: false,
    });

    replayer = new TestCaseReplayer(executor, observer, groundingEngine);
    evaluator = new TestEvaluator({ includeEvidence: true });
    flakinessEngine = new FlakinessEngine(replayer, evaluator);

    const page = await pageManager.launch();
    observer.attach(page);
    await page.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });
  });

  afterAll(async () => {
    observer.detach();
    await pageManager.close();
  });

  // ── E2E 1: Passing replay → Evaluator reports passed ─────────
  it('E2E 1: Evaluator reports passed after successful login replay', async () => {
    const page = pageManager.getPage();
    await page.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });

    const tc = makeLoginTestCase();
    const replayResult = await replayer.replay(tc, page, { stepDelayMs: 50 });

    expect(replayResult.status).toBe('passed');

    const evalResult = await evaluator.evaluate(replayResult, tc, page);

    expect(evalResult.status).toBe('passed');
    expect(evalResult.failures).toHaveLength(0);
    expect(evalResult.stepEvaluations).toHaveLength(3);
    expect(evalResult.stepEvaluations.every((s) => s.status === 'passed')).toBe(true);
    expect(evalResult.assertionEvaluations.every((a) => a.passed)).toBe(true);
    expect(evalResult.metrics.failureCount).toBe(0);
    expect(evalResult.metrics.passedSteps).toBe(3);
    expect(evalResult.metrics.passedAssertions).toBe(2);
  });

  // ── E2E 2: Failed step → Evaluator reports locator_failure ───
  it('E2E 2: Evaluator reports locator_failure for broken locator', async () => {
    const page = pageManager.getPage();
    await page.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });

    const tc = makeBrokenTestCase();
    const replayResult = await replayer.replay(tc, page, { stepDelayMs: 50 });

    expect(replayResult.status).toBe('failed');

    const evalResult = await evaluator.evaluate(replayResult, tc, page);

    expect(evalResult.status).toBe('failed');
    expect(evalResult.failures.length).toBeGreaterThan(0);
    expect(evalResult.metrics.failedSteps).toBeGreaterThan(0);

    // Should classify as locator_failure, timeout, grounding_failure, or execution_error
    // (Playwright throws timeout for missing elements; grounding fallback may also fail)
    const classification = evalResult.failures[0].classification;
    expect(['locator_failure', 'timeout', 'execution_error', 'grounding_failure']).toContain(classification);
  });

  // ── E2E 3: Assertion failure on wrong page state ─────────────
  it('E2E 3: Evaluator detects assertion failure on wrong page state', async () => {
    const page = pageManager.getPage();
    // Navigate to demo site (login page, NOT dashboard)
    await page.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });

    // Build a TestCase that asserts URL contains #dashboard, but we're on login
    const tc: TestCase = {
      id: 'e2e-eval-0003-0000-0000-000000000003',
      name: 'Assertion failure test',
      description: 'Checks assertion is detected when on wrong page',
      startUrl: DEMO_URL,
      preconditions: [],
      steps: [], // no steps: direct assertion check
      assertions: [
        {
          type: 'url_contains',
          expected: '#dashboard-THIS-DOES-NOT-EXIST',
          description: 'URL should NOT match',
        },
      ],
      metadata: {
        generatedAt: new Date().toISOString(),
        agentGoal: 'Trigger assertion failure',
        stepCount: 0,
        durationMs: 0,
        framework: 'playwright',
        tags: [],
      },
    };

    // Simulate a replay result where steps all passed but assertion fails
    const replayResult = {
      testCaseId: tc.id,
      status: 'failed' as const,
      steps: [],
      assertions: [
        {
          assertion: tc.assertions[0],
          passed: false,
          actual: page.url(),
          error: `Expected URL to contain "#dashboard-THIS-DOES-NOT-EXIST"`,
        },
      ],
      durationMs: 50,
      error: 'Assertion failed: Expected URL to contain "#dashboard-THIS-DOES-NOT-EXIST"',
    };

    const evalResult = await evaluator.evaluate(replayResult, tc, page);

    expect(evalResult.status).toBe('failed');
    expect(evalResult.assertionEvaluations[0].passed).toBe(false);
    expect(evalResult.assertionEvaluations[0].failureClassification).toBe('assertion_failure');
    expect(evalResult.metrics.failedAssertions).toBe(1);
  });

  // ── E2E 4: FlakinessEngine – stable_pass ─────────────────────
  it('E2E 4: FlakinessEngine reports stable_pass for 3 identical login runs', async () => {
    const page = pageManager.getPage();
    const tc = makeLoginTestCase();

    const report = await flakinessEngine.run(tc, page, {
      runCount: 3,
      stepDelayMs: 50,
      cleanPageBeforeRun: async (p) => {
        await p.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });
      },
    });

    expect(report.classification).toBe('stable_pass');
    expect(report.metrics.runCount).toBe(3);
    expect(report.metrics.passedRuns).toBe(3);
    expect(report.metrics.failedRuns).toBe(0);
    expect(report.metrics.passRate).toBe(1);
    expect(report.runs).toHaveLength(3);
    expect(report.runs.every((r) => r.status === 'passed')).toBe(true);
  });

  // ── E2E 5: FlakinessEngine – stable_fail ─────────────────────
  it('E2E 5: FlakinessEngine reports stable_fail for test with broken locator', async () => {
    const page = pageManager.getPage();
    const tc = makeBrokenTestCase();

    // Use a replayer WITHOUT GroundingEngine to prevent grounding memory from
    // resolving a previously seen locator and making the broken test case "pass".
    const replayerNoGrounding = new TestCaseReplayer(executor, observer);
    const engineNoGrounding = new FlakinessEngine(replayerNoGrounding, evaluator);

    const report = await engineNoGrounding.run(tc, page, {
      runCount: 3,
      stepDelayMs: 50,
      cleanPageBeforeRun: async (p) => {
        await p.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });
      },
    });

    expect(report.classification).toBe('stable_fail');
    expect(report.metrics.passedRuns).toBe(0);
    expect(report.metrics.failedRuns).toBe(3);
    expect(report.metrics.failRate).toBe(1);
    expect(report.runs.every((r) => r.status === 'failed')).toBe(true);
  });

  // ── E2E 6: FlakinessReport validates Zod schema ───────────────
  it('E2E 6: FlakinessReport from real Chromium validates Zod schema', async () => {
    const page = pageManager.getPage();
    const tc = makeLoginTestCase();

    const report = await flakinessEngine.run(tc, page, {
      runCount: 2,
      stepDelayMs: 50,
      cleanPageBeforeRun: async (p) => {
        await p.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });
      },
    });

    const parsed = FlakinessReportSchema.safeParse(report);
    expect(parsed.success).toBe(true);

    // Also validate EvaluationResult schema on first run's data
    const evalReport = await evaluator.evaluate(
      {
        testCaseId: tc.id,
        status: report.runs[0].status,
        steps: [],
        assertions: [],
        durationMs: report.runs[0].durationMs,
      },
      tc
    );

    const evalParsed = EvaluationResultSchema.safeParse(evalReport);
    expect(evalParsed.success).toBe(true);

    if (parsed.success) {
      expect(parsed.data.testCaseId).toBe(tc.id);
      expect(parsed.data.runs.length).toBe(2);
    }
  });
});
