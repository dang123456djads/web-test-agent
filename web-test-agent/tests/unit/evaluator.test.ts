/**
 * M7 Unit Tests – TestEvaluator Suite
 *
 * Tests the TestEvaluator in isolation (no Playwright, no browser).
 * All dependencies (Page, TestCase, TestReplayResult) are fully mocked.
 *
 * Scenarios:
 *  1. classifyFailure – timeout detection
 *  2. classifyFailure – navigation failure detection
 *  3. classifyFailure – grounding failure detection
 *  4. classifyFailure – assertion failure (isAssertion flag)
 *  5. classifyFailure – assertion failure (keyword match)
 *  6. classifyFailure – locator failure (not found)
 *  7. classifyFailure – locator failure (strict mode violation)
 *  8. classifyFailure – execution error
 *  9. classifyFailure – unexpected state (404)
 * 10. classifyFailure – unknown fallback
 * 11. evaluate – all steps pass, assertion passes → status passed
 * 12. evaluate – step failure → status failed, correct classification
 * 13. evaluate – assertion failure → status failed
 * 14. evaluate – top-level replayResult error → status failed
 * 15. evaluate – metrics computed correctly
 * 16. evaluate – without TestCase (raw steps) → works
 * 17. evaluate – skipped steps when previous step failed
 * 18. evaluate – EvaluationResult validates Zod schema
 * 19. evaluate – multiple failures produce all classifications
 * 20. evaluate – timeout error classified as timeout
 */

import { TestEvaluator } from '../../src/evaluator/evaluator';
import { TestCase, TestReplayResult } from '../../src/generator/types';
import { EvaluationResultSchema } from '../../src/evaluator/types';

// ─── Helper Factories ─────────────────────────────────────────────────────

function makeMockTestCase(overrides: Partial<TestCase> = {}): TestCase {
  return {
    id: 'aaaaaaaa-0000-0000-0000-000000000001',
    name: 'Mock Test Case',
    description: 'Unit test mock',
    startUrl: 'https://example.com/',
    preconditions: [],
    steps: [
      {
        order: 1,
        action: {
          id: 'bbbbbbbb-0000-0000-0000-000000000001',
          type: 'fill',
          target_description: '#email',
          value: 'user@test.com',
        },
        locator: '#email',
        targetDescription: 'Email field',
        value: 'user@test.com',
        expectedOutcome: 'Email field is filled',
      },
      {
        order: 2,
        action: {
          id: 'bbbbbbbb-0000-0000-0000-000000000002',
          type: 'click',
          target_description: '#submit',
        },
        locator: '#submit',
        targetDescription: 'Submit button',
        expectedOutcome: 'Form submitted',
      },
    ],
    assertions: [
      {
        type: 'url_contains',
        expected: '#dashboard',
        description: 'URL contains dashboard hash',
      },
    ],
    metadata: {
      generatedAt: '2026-09-30T00:00:00.000Z',
      agentGoal: 'Login',
      stepCount: 2,
      durationMs: 300,
      framework: 'playwright',
      tags: [],
    },
    ...overrides,
  };
}

function makeMockReplayResult(overrides: Partial<TestReplayResult> = {}): TestReplayResult {
  return {
    testCaseId: 'aaaaaaaa-0000-0000-0000-000000000001',
    status: 'passed',
    steps: [
      { order: 1, status: 'passed', locator: '#email', durationMs: 50 },
      { order: 2, status: 'passed', locator: '#submit', durationMs: 30 },
    ],
    assertions: [
      {
        assertion: {
          type: 'url_contains',
          expected: '#dashboard',
          description: 'URL contains dashboard hash',
        },
        passed: true,
        actual: 'https://example.com/#dashboard',
      },
    ],
    durationMs: 350,
    ...overrides,
  };
}

// ─── Test Suite ───────────────────────────────────────────────────────────

describe('M7 Unit: TestEvaluator', () => {
  let evaluator: TestEvaluator;

  beforeEach(() => {
    evaluator = new TestEvaluator({ includeEvidence: true });
  });

  // ── classifyFailure ──────────────────────────────────────────
  it('1. classifyFailure – timeout', () => {
    expect(evaluator.classifyFailure('Timeout exceeded')).toBe('timeout');
    expect(evaluator.classifyFailure('Request timed out after 30000ms')).toBe('timeout');
  });

  it('2. classifyFailure – navigation failure', () => {
    expect(evaluator.classifyFailure('net::ERR_CONNECTION_REFUSED')).toBe('navigation_failure');
    expect(evaluator.classifyFailure('Navigation failed for unknown reason')).toBe('navigation_failure');
    expect(evaluator.classifyFailure('Failed to navigate to https://example.com')).toBe('navigation_failure');
    expect(evaluator.classifyFailure('Navigation to startUrl failed: net::ERR')).toBe('navigation_failure');
  });

  it('3. classifyFailure – grounding failure', () => {
    expect(evaluator.classifyFailure('Grounding failed to resolve target')).toBe('grounding_failure');
    expect(evaluator.classifyFailure('Grounding error: no element matched')).toBe('grounding_failure');
  });

  it('4. classifyFailure – assertion failure via isAssertion flag', () => {
    expect(evaluator.classifyFailure('Something went wrong', true)).toBe('assertion_failure');
  });

  it('5. classifyFailure – assertion failure via keyword', () => {
    expect(evaluator.classifyFailure('assertion: expected value to be true')).toBe('assertion_failure');
  });

  it('6. classifyFailure – locator failure (not found)', () => {
    expect(evaluator.classifyFailure('Element not found in DOM')).toBe('locator_failure');
    expect(evaluator.classifyFailure('No element matching selector')).toBe('locator_failure');
    expect(evaluator.classifyFailure('element is not visible')).toBe('locator_failure');
    expect(evaluator.classifyFailure('not visible at all')).toBe('locator_failure');
    expect(evaluator.classifyFailure('element is not interactable')).toBe('locator_failure');
  });

  it('7. classifyFailure – locator failure (strict mode violation)', () => {
    expect(evaluator.classifyFailure('strict mode violation: more than one element matched')).toBe('locator_failure');
  });

  it('8. classifyFailure – execution error', () => {
    expect(evaluator.classifyFailure('Protocol error (Runtime.callFunctionOn)')).toBe('execution_error');
    expect(evaluator.classifyFailure('Target closed unexpectedly')).toBe('execution_error');
    expect(evaluator.classifyFailure('Evaluation failed: page crashed')).toBe('execution_error');
  });

  it('9. classifyFailure – unexpected state (404)', () => {
    expect(evaluator.classifyFailure('Received 404 response from server')).toBe('unexpected_state');
    expect(evaluator.classifyFailure('Unexpected page state detected')).toBe('unexpected_state');
  });

  it('10. classifyFailure – unknown fallback', () => {
    expect(evaluator.classifyFailure('some completely unrecognized error string')).toBe('unknown');
  });

  // ── evaluate – success path ──────────────────────────────────
  it('11. evaluate – all steps pass, assertion passes → status passed', async () => {
    const tc = makeMockTestCase();
    const replay = makeMockReplayResult();

    const result = await evaluator.evaluate(replay, tc);

    expect(result.status).toBe('passed');
    expect(result.failures).toHaveLength(0);
    expect(result.stepEvaluations).toHaveLength(2);
    expect(result.stepEvaluations.every((s) => s.status === 'passed')).toBe(true);
    expect(result.assertionEvaluations).toHaveLength(1);
    expect(result.assertionEvaluations[0].passed).toBe(true);
    expect(result.metrics.failureCount).toBe(0);
    expect(result.metrics.passedSteps).toBe(2);
    expect(result.metrics.failedSteps).toBe(0);
    expect(result.metrics.passedAssertions).toBe(1);
    expect(result.metrics.failedAssertions).toBe(0);
  });

  it('12. evaluate – step failure → status failed, correct classification', async () => {
    const tc = makeMockTestCase();
    const replay = makeMockReplayResult({
      status: 'failed',
      steps: [
        { order: 1, status: 'failed', locator: '#email', durationMs: 20, error: 'Element not found: #email' },
        { order: 2, status: 'passed', locator: '#submit', durationMs: 30 },
      ],
      assertions: [],
    });

    const result = await evaluator.evaluate(replay, tc);

    expect(result.status).toBe('failed');
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0].classification).toBe('locator_failure');
    expect(result.failureClassifications).toContain('locator_failure');
    expect(result.stepEvaluations[0].status).toBe('failed');
    expect(result.stepEvaluations[0].failureClassification).toBe('locator_failure');
    expect(result.metrics.failedSteps).toBe(1);
    expect(result.metrics.failureCount).toBe(1);
    expect(result.metrics.failureTypes).toContain('locator_failure');
  });

  it('13. evaluate – assertion failure → status failed', async () => {
    const tc = makeMockTestCase();
    const replay = makeMockReplayResult({
      status: 'failed',
      assertions: [
        {
          assertion: {
            type: 'url_contains',
            expected: '#dashboard',
            description: 'URL contains dashboard hash',
          },
          passed: false,
          actual: 'https://example.com/#login',
          error: 'Expected URL to contain "#dashboard"',
        },
      ],
    });

    const result = await evaluator.evaluate(replay, tc);

    expect(result.status).toBe('failed');
    expect(result.assertionEvaluations[0].passed).toBe(false);
    expect(result.assertionEvaluations[0].failureClassification).toBe('assertion_failure');
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0].classification).toBe('assertion_failure');
    expect(result.metrics.failedAssertions).toBe(1);
    expect(result.metrics.passedAssertions).toBe(0);
  });

  it('14. evaluate – top-level replayResult error → status failed', async () => {
    const replay: TestReplayResult = {
      testCaseId: 'aaaaaaaa-0000-0000-0000-000000000001',
      status: 'failed',
      steps: [],
      assertions: [],
      durationMs: 200,
      error: 'Navigation to startUrl failed: net::ERR_CONNECTION_REFUSED',
    };

    const result = await evaluator.evaluate(replay);

    expect(result.status).toBe('failed');
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0].classification).toBe('navigation_failure');
    expect(result.metrics.failureCount).toBe(1);
  });

  it('15. evaluate – metrics computed correctly for mixed result', async () => {
    const tc = makeMockTestCase();
    const replay = makeMockReplayResult({
      status: 'failed',
      steps: [
        { order: 1, status: 'passed', locator: '#email', durationMs: 50 },
        { order: 2, status: 'failed', locator: '#submit', durationMs: 30, error: 'element is not visible' },
      ],
      assertions: [
        {
          assertion: { type: 'url_contains', expected: '#dashboard', description: 'URL check' },
          passed: false,
          error: 'Expected URL to contain "#dashboard"',
        },
      ],
      durationMs: 80,
    });

    const result = await evaluator.evaluate(replay, tc);

    expect(result.metrics.totalSteps).toBe(2);
    expect(result.metrics.passedSteps).toBe(1);
    expect(result.metrics.failedSteps).toBe(1);
    expect(result.metrics.totalAssertions).toBe(1);
    expect(result.metrics.failedAssertions).toBe(1);
    expect(result.metrics.executionDurationMs).toBe(80);
    expect(result.metrics.failureCount).toBe(2);
  });

  it('16. evaluate – without TestCase (raw steps mode)', async () => {
    const replay = makeMockReplayResult();
    const result = await evaluator.evaluate(replay);

    expect(result.status).toBe('passed');
    expect(result.stepEvaluations).toHaveLength(2);
    expect(result.testCaseName).toBeUndefined();
    expect(result.metrics.totalSteps).toBe(2);
  });

  it('17. evaluate – skipped steps when replay has fewer steps than TestCase', async () => {
    const tc = makeMockTestCase();
    const replay = makeMockReplayResult({
      status: 'failed',
      steps: [
        { order: 1, status: 'failed', locator: '#email', durationMs: 20, error: 'Timeout exceeded' },
        // Step 2 missing – replayer stopped after step 1 failed
      ],
      assertions: [],
    });

    const result = await evaluator.evaluate(replay, tc);

    expect(result.stepEvaluations).toHaveLength(2);
    const skipped = result.stepEvaluations.find((s) => s.status === 'skipped');
    expect(skipped).toBeDefined();
    expect(skipped?.order).toBe(2);
    expect(result.metrics.skippedSteps).toBe(1);
    expect(result.metrics.failedSteps).toBe(1);
  });

  it('18. evaluate – EvaluationResult validates against Zod schema', async () => {
    const tc = makeMockTestCase();
    const replay = makeMockReplayResult();
    const result = await evaluator.evaluate(replay, tc);

    const parsed = EvaluationResultSchema.safeParse(result);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.evaluationId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      );
    }
  });

  it('19. evaluate – multiple failures produce all classifications', async () => {
    const tc = makeMockTestCase({
      steps: [
        {
          order: 1,
          action: { id: 'x1', type: 'fill', target_description: '#email', value: 'v' },
          locator: '#email',
          targetDescription: 'Email',
        },
        {
          order: 2,
          action: { id: 'x2', type: 'click', target_description: '#btn' },
          locator: '#btn',
          targetDescription: 'Button',
        },
      ],
      assertions: [
        { type: 'url_contains', expected: '/success', description: 'URL check' },
      ],
    });

    const replay = makeMockReplayResult({
      status: 'failed',
      steps: [
        { order: 1, status: 'failed', locator: '#email', durationMs: 10, error: 'element is not visible' },
        { order: 2, status: 'passed', locator: '#btn', durationMs: 5 },
      ],
      assertions: [
        {
          assertion: { type: 'url_contains', expected: '/success', description: 'URL check' },
          passed: false,
          error: 'Expected URL to contain "/success"',
        },
      ],
    });

    const result = await evaluator.evaluate(replay, tc);

    expect(result.status).toBe('failed');
    expect(result.failureClassifications).toContain('locator_failure');
    expect(result.failureClassifications).toContain('assertion_failure');
    expect(result.failures).toHaveLength(2);
    expect(result.metrics.failureCount).toBe(2);
  });

  it('20. evaluate – timeout error classified as timeout', async () => {
    const replay = makeMockReplayResult({
      status: 'failed',
      steps: [
        { order: 1, status: 'failed', locator: '#btn', durationMs: 30000, error: 'Timeout 30000ms exceeded' },
        { order: 2, status: 'passed', locator: '#submit', durationMs: 0 },
      ],
      assertions: [],
    });

    const result = await evaluator.evaluate(replay);

    expect(result.failures[0].classification).toBe('timeout');
    expect(result.metrics.failureTypes).toContain('timeout');
  });
});
