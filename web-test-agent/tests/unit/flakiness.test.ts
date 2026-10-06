/**
 * M7 Unit Tests – FlakinessEngine Suite
 *
 * Tests FlakinessEngine with mocked TestCaseReplayer and Playwright Page.
 * No real browser is launched; all replay results are scripted.
 *
 * Scenarios:
 *  1. stable_pass – all N runs pass → classification: stable_pass
 *  2. stable_fail – all N runs fail → classification: stable_fail
 *  3. flaky – mixed pass/fail → classification: flaky
 *  4. flakiness metrics – passRate, failRate, flakyRate correct
 *  5. duration metrics – min, max, average, variance computed
 *  6. failure distribution populated from runs
 *  7. runs array length matches runCount
 *  8. FlakinessReport validates Zod schema
 *  9. cleanPageBeforeRun callback is called before each run
 * 10. runCount clamped to max (MAX_RUN_COUNT)
 * 11. custom runCount = 3 produces 3 run entries
 * 12. inconclusive – runCount = 0 edge case
 */

import { Page } from 'playwright';
import { FlakinessEngine, DEFAULT_RUN_COUNT, MAX_RUN_COUNT } from '../../src/evaluator/flakiness';
import { TestEvaluator } from '../../src/evaluator/evaluator';
import { TestCaseReplayer } from '../../src/generator/replay';
import { TestCase, TestReplayResult } from '../../src/generator/types';
import { FlakinessReportSchema } from '../../src/evaluator/types';

// ─── Helper Factories ─────────────────────────────────────────────────────

function makeMockTestCase(): TestCase {
  return {
    id: 'cccccccc-0000-0000-0000-000000000001',
    name: 'Flakiness Test Case',
    description: 'For flakiness engine testing',
    startUrl: 'https://example.com/',
    preconditions: [],
    steps: [
      {
        order: 1,
        action: {
          id: 'dddddddd-0000-0000-0000-000000000001',
          type: 'click',
          target_description: '#btn',
        },
        locator: '#btn',
        targetDescription: 'Button',
      },
    ],
    assertions: [],
    metadata: {
      generatedAt: '2026-09-30T00:00:00.000Z',
      agentGoal: 'Click button',
      stepCount: 1,
      durationMs: 100,
      framework: 'playwright',
      tags: [],
    },
  };
}

function makePassReplayResult(): TestReplayResult {
  return {
    testCaseId: 'cccccccc-0000-0000-0000-000000000001',
    status: 'passed',
    steps: [{ order: 1, status: 'passed', locator: '#btn', durationMs: 50 }],
    assertions: [],
    durationMs: 50,
  };
}

function makeFailReplayResult(error = 'Element not found: #btn'): TestReplayResult {
  return {
    testCaseId: 'cccccccc-0000-0000-0000-000000000001',
    status: 'failed',
    steps: [{ order: 1, status: 'failed', locator: '#btn', durationMs: 30, error }],
    assertions: [],
    durationMs: 30,
    error: `Step 1 failed: ${error}`,
  };
}

function makeMockPage(): jest.Mocked<Page> {
  return {
    url: jest.fn().mockReturnValue('https://example.com/'),
    goto: jest.fn().mockResolvedValue(null as any),
    title: jest.fn().mockResolvedValue('Example'),
  } as unknown as jest.Mocked<Page>;
}

// ─── Test Suite ───────────────────────────────────────────────────────────

describe('M7 Unit: FlakinessEngine', () => {
  let mockPage: jest.Mocked<Page>;
  let mockReplayer: jest.Mocked<TestCaseReplayer>;
  let evaluator: TestEvaluator;
  let engine: FlakinessEngine;

  beforeEach(() => {
    mockPage = makeMockPage();
    evaluator = new TestEvaluator();

    mockReplayer = {
      replay: jest.fn(),
    } as unknown as jest.Mocked<TestCaseReplayer>;

    engine = new FlakinessEngine(mockReplayer, evaluator);
  });

  it('1. stable_pass – all runs pass → classification stable_pass', async () => {
    mockReplayer.replay.mockResolvedValue(makePassReplayResult());

    const report = await engine.run(makeMockTestCase(), mockPage, {
      runCount: 3,
      stepDelayMs: 0,
    });

    expect(report.classification).toBe('stable_pass');
    expect(report.metrics.passedRuns).toBe(3);
    expect(report.metrics.failedRuns).toBe(0);
    expect(report.metrics.passRate).toBe(1);
    expect(report.metrics.failRate).toBe(0);
    expect(report.metrics.flakyRate).toBe(0);
  });

  it('2. stable_fail – all runs fail → classification stable_fail', async () => {
    mockReplayer.replay.mockResolvedValue(makeFailReplayResult());

    const report = await engine.run(makeMockTestCase(), mockPage, {
      runCount: 3,
      stepDelayMs: 0,
    });

    expect(report.classification).toBe('stable_fail');
    expect(report.metrics.passedRuns).toBe(0);
    expect(report.metrics.failedRuns).toBe(3);
    expect(report.metrics.passRate).toBe(0);
    expect(report.metrics.failRate).toBe(1);
    expect(report.metrics.flakyRate).toBe(0);
  });

  it('3. flaky – mixed pass/fail → classification flaky', async () => {
    mockReplayer.replay
      .mockResolvedValueOnce(makePassReplayResult())
      .mockResolvedValueOnce(makeFailReplayResult())
      .mockResolvedValueOnce(makePassReplayResult())
      .mockResolvedValueOnce(makeFailReplayResult())
      .mockResolvedValueOnce(makePassReplayResult());

    const report = await engine.run(makeMockTestCase(), mockPage, {
      runCount: 5,
      stepDelayMs: 0,
    });

    expect(report.classification).toBe('flaky');
    expect(report.metrics.passedRuns).toBe(3);
    expect(report.metrics.failedRuns).toBe(2);
    expect(report.metrics.flakyRate).toBeGreaterThan(0);
  });

  it('4. passRate and failRate sum to 1.0', async () => {
    mockReplayer.replay
      .mockResolvedValueOnce(makePassReplayResult())
      .mockResolvedValueOnce(makePassReplayResult())
      .mockResolvedValueOnce(makeFailReplayResult());

    const report = await engine.run(makeMockTestCase(), mockPage, {
      runCount: 3,
      stepDelayMs: 0,
    });

    const sum = report.metrics.passRate + report.metrics.failRate;
    expect(Math.abs(sum - 1.0)).toBeLessThan(0.01);
    expect(report.metrics.passRate).toBeCloseTo(2 / 3, 2);
    expect(report.metrics.failRate).toBeCloseTo(1 / 3, 2);
  });

  it('5. duration metrics – min, max, average computed correctly', async () => {
    mockReplayer.replay
      .mockResolvedValueOnce({ ...makePassReplayResult(), durationMs: 100 })
      .mockResolvedValueOnce({ ...makePassReplayResult(), durationMs: 200 })
      .mockResolvedValueOnce({ ...makePassReplayResult(), durationMs: 300 });

    const report = await engine.run(makeMockTestCase(), mockPage, {
      runCount: 3,
      stepDelayMs: 0,
    });

    expect(report.metrics.minDurationMs).toBe(100);
    expect(report.metrics.maxDurationMs).toBe(300);
    expect(report.metrics.averageDurationMs).toBe(200);
    expect(report.metrics.durationVariance).toBeGreaterThanOrEqual(0);
  });

  it('6. failure distribution populated from failed runs', async () => {
    mockReplayer.replay
      .mockResolvedValueOnce(makeFailReplayResult('Element not found: #btn'))
      .mockResolvedValueOnce(makeFailReplayResult('Timeout exceeded while waiting'))
      .mockResolvedValueOnce(makePassReplayResult());

    const report = await engine.run(makeMockTestCase(), mockPage, {
      runCount: 3,
      stepDelayMs: 0,
    });

    // Should have some failure distribution populated
    const dist = report.metrics.failureDistribution;
    const totalDistribution = Object.values(dist).reduce((a, b) => a + b, 0);
    expect(totalDistribution).toBe(2); // 2 failed runs
  });

  it('7. runs array length matches runCount', async () => {
    mockReplayer.replay.mockResolvedValue(makePassReplayResult());

    const report = await engine.run(makeMockTestCase(), mockPage, {
      runCount: 4,
      stepDelayMs: 0,
    });

    expect(report.runs).toHaveLength(4);
    expect(report.runs[0].runIndex).toBe(1);
    expect(report.runs[3].runIndex).toBe(4);
  });

  it('8. FlakinessReport validates against Zod schema', async () => {
    mockReplayer.replay.mockResolvedValue(makePassReplayResult());

    const report = await engine.run(makeMockTestCase(), mockPage, {
      runCount: 2,
      stepDelayMs: 0,
    });

    const parsed = FlakinessReportSchema.safeParse(report);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      );
      expect(parsed.data.classification).toBe('stable_pass');
    }
  });

  it('9. cleanPageBeforeRun callback is invoked before each run', async () => {
    mockReplayer.replay.mockResolvedValue(makePassReplayResult());
    const cleanFn = jest.fn().mockResolvedValue(undefined);

    await engine.run(makeMockTestCase(), mockPage, {
      runCount: 3,
      stepDelayMs: 0,
      cleanPageBeforeRun: cleanFn,
    });

    // Should be called once per run
    expect(cleanFn).toHaveBeenCalledTimes(3);
    expect(cleanFn).toHaveBeenCalledWith(mockPage);
  });

  it('10. runCount clamped to MAX_RUN_COUNT', async () => {
    mockReplayer.replay.mockResolvedValue(makePassReplayResult());

    const report = await engine.run(makeMockTestCase(), mockPage, {
      runCount: MAX_RUN_COUNT + 999,
      stepDelayMs: 0,
    });

    expect(report.runs).toHaveLength(MAX_RUN_COUNT);
    expect(report.metrics.runCount).toBe(MAX_RUN_COUNT);
  });

  it('11. custom runCount = 3 produces exactly 3 run entries', async () => {
    mockReplayer.replay.mockResolvedValue(makePassReplayResult());

    const report = await engine.run(makeMockTestCase(), mockPage, {
      runCount: 3,
      stepDelayMs: 0,
    });

    expect(mockReplayer.replay).toHaveBeenCalledTimes(3);
    expect(report.metrics.runCount).toBe(3);
    expect(report.runs).toHaveLength(3);
  });

  it('12. default runCount equals DEFAULT_RUN_COUNT', async () => {
    mockReplayer.replay.mockResolvedValue(makePassReplayResult());

    const report = await engine.run(makeMockTestCase(), mockPage, {
      stepDelayMs: 0,
      // No runCount → defaults to DEFAULT_RUN_COUNT
    });

    expect(report.metrics.runCount).toBe(DEFAULT_RUN_COUNT);
    expect(report.runs).toHaveLength(DEFAULT_RUN_COUNT);
    expect(mockReplayer.replay).toHaveBeenCalledTimes(DEFAULT_RUN_COUNT);
  });
});
