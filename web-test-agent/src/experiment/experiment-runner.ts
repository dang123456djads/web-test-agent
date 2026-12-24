import { randomUUID } from 'node:crypto';
import { Page } from 'playwright';
import { getLogger } from '../logger';
import { Executor } from '../executor/executor';
import { Observer } from '../observer/observer';
import { PageManager } from '../executor/page-manager';
import { GroundingEngine } from '../grounding/grounding-engine';
import { SelfHealingEngine } from '../healing/self-healing-engine';
import { TestCaseReplayer, evaluateTestAssertion } from '../generator/replay';
import { TestEvaluator } from '../evaluator/evaluator';
import { TestAction } from '../models/schemas';
import { TestReplayResult, ReplayStepResult, AssertionResult } from '../generator/types';
import { HealingResult } from '../healing/types';
import { getDb } from '../db/db';
import { GroundingOverrides, groundingConfigFrom, healingConfigFrom } from './grounding-constants';
import { LLMClient } from '../llm/types';
import { createDefaultLlmClient, describeLlmClient } from '../llm/default-client';
import {
  ExperimentScenario,
  ExperimentConfiguration,
  ExperimentResult,
  MutationType,
} from './types';
import type { EvaluationResult } from '../evaluator/types';

// ============================================================
// Experiment Runner -- web-test-agent / src/experiment/experiment-runner.ts
// Step 3a: runs scenarios under 3 configurations.
//
//  baseline      -- Replayer without GroundingEngine, no healing
//  grounding-only -- Replayer WITH GroundingEngine (M3 only)
//  full-agent    -- Design A: Replayer WITHOUT GroundingEngine,
//                   runner calls healingEngine.executeWithHealing
//                   directly on each step failure
// ============================================================

const log = getLogger('experiment-runner');

/**
 * Requirement-generated scenarios (RQ1) carry the CSS selector only in
 * action.target_description, without step.locator. Full-agent already
 * falls back to target_description; apply the same rule up front so all
 * three configurations replay identical input.
 */
export function withStepLocators(scenario: ExperimentScenario): ExperimentScenario {
  if (scenario.testCase.steps.every((s) => s.locator)) return scenario;
  return {
    ...scenario,
    testCase: {
      ...scenario.testCase,
      steps: scenario.testCase.steps.map((s) => (s.locator ? s : { ...s, locator: s.action.target_description })),
    },
  };
}

export interface RunnerOptions {
  timeoutMs?: number;
  stepDelayMs?: number;
  headless?: boolean;
  /** Executor attempts per step, including the first (Executor default: 3; must be >= 1) */
  retryCount?: number;
  /**
   * LLM used by the grounding / healing fallback.
   * undefined = Gemini if GEMINI_API_KEY is set; null = deterministic only.
   */
  llmClient?: LLMClient | null;
  /**
   * Sensitivity analysis only: override grounding / healing constants.
   * Undefined or empty = the engines' own defaults (RQ2 official setting).
   */
  groundingOverrides?: GroundingOverrides;
}

/** Per-run context beyond the scenario itself (Phase 5 seeded defects). */
export interface RunContext {
  /** Seeded defect id injected via window.applyDefect after page load; null/undefined = clean build */
  defect?: string | null;
  /** Changes the loaded page before the first step (self-healing masking experiment); an error stops the run */
  prepare?: (page: Page) => Promise<void>;
  /** Reads the page and the step results after the verdict, before the browser closes */
  inspect?: (page: Page, replay: TestReplayResult) => Promise<void>;
}

const DEFAULT_OPTIONS: Required<Omit<RunnerOptions, 'llmClient' | 'groundingOverrides'>> = {
  timeoutMs: 30_000,
  stepDelayMs: 150,
  headless: true,
  retryCount: 3,
};

export class ExperimentRunner {
  private readonly options: Required<Omit<RunnerOptions, 'llmClient' | 'groundingOverrides'>>;
  private readonly groundingOverrides: GroundingOverrides;
  private readonly evaluator: TestEvaluator;
  private readonly llmClient: LLMClient | null;

  constructor(options: RunnerOptions = {}) {
    const { llmClient, groundingOverrides, ...rest } = options;
    this.options = { ...DEFAULT_OPTIONS, ...rest };
    this.groundingOverrides = groundingOverrides ?? {};
    this.evaluator = new TestEvaluator({ includeEvidence: true });
    this.llmClient = llmClient === undefined ? createDefaultLlmClient() : llmClient;
  }

  /** Model behind the LLM fallback of grounding-only / full-agent, or null if none */
  get llmModel(): string | null {
    return describeLlmClient(this.llmClient);
  }

  // ----------------------------------------------------------------
  // Public: run ALL scenarios, return flat array of all results.
  // ----------------------------------------------------------------
  async runAll(
    scenarios: ExperimentScenario[],
    configurations?: ExperimentConfiguration[]
  ): Promise<ExperimentResult[]> {
    const allResults: ExperimentResult[] = [];
    for (let i = 0; i < scenarios.length; i++) {
      const scenario = scenarios[i];
      log.info(
        { event: 'scenario_progress', index: i + 1, total: scenarios.length, id: scenario.id },
        `[${i + 1}/${scenarios.length}] Running scenario: ${scenario.id}`
      );
      const results = await this.runScenario(scenario, configurations);
      allResults.push(...results);
    }
    return allResults;
  }

  // ----------------------------------------------------------------
  // Public: run one scenario under specified configs (default all 3).
  // ----------------------------------------------------------------
  async runScenario(
    scenario: ExperimentScenario,
    configurations?: ExperimentConfiguration[],
    context: RunContext = {}
  ): Promise<ExperimentResult[]> {
    const configs: ExperimentConfiguration[] =
      configurations && configurations.length > 0
        ? configurations
        : ['baseline', 'grounding-only', 'full-agent'];
    const results: ExperimentResult[] = [];

    for (const config of configs) {
      log.info(
        { event: 'run_start', scenarioId: scenario.id, config },
        `Running "${scenario.id}" [${config}]`
      );
      const result = await this.runOneConfig(scenario, config, context);
      results.push(result);
      log.info(
        { event: 'run_done', scenarioId: scenario.id, config, verdict: result.evaluation.verdict },
        `"${scenario.id}" [${config}] => ${result.evaluation.verdict} (${result.execution.status})`
      );
    }

    return results;
  }

  // ----------------------------------------------------------------
  // Per-configuration run
  // ----------------------------------------------------------------
  private async runOneConfig(
    scenario: ExperimentScenario,
    config: ExperimentConfiguration,
    context: RunContext
  ): Promise<ExperimentResult> {
    const defect = context.defect ?? null;
    scenario = withStepLocators(scenario);
    const experimentId = randomUUID();
    const startedAt = Date.now();
    const pageManager = new PageManager({ headless: this.options.headless });

    try {
      const page = await pageManager.launch();

      // 1. Navigate to startUrl
      await page.goto(scenario.testCase.startUrl, { waitUntil: 'domcontentloaded' });

      // 2. Always reset demo-site state
      await this.applyMutation(page, 'reset', undefined);

      // 3. Apply scenario mutation if any (throws if the page rejects it)
      if (scenario.mutation !== null && scenario.mutation !== undefined) {
        await this.applyMutation(page, scenario.mutation, scenario.mutationTarget, true);
      }

      // 3b. Inject seeded defect if any (throws on unknown id)
      if (defect) {
        await this.applyDefect(page, defect);
      }
      await context.prepare?.(page);

      // Clear locator_memory so each scenario execution starts with a clean memory state
      this.clearLocatorMemory();

      // 4. Execute
      let replayResult: TestReplayResult;
      let healingResult: HealingResult | undefined;

      if (config === 'baseline') {
        replayResult = await this.runBaseline(scenario, page);
      } else if (config === 'grounding-only') {
        replayResult = await this.runGroundingOnly(scenario, page);
      } else {
        // full-agent: Design A
        const fa = await this.runFullAgent(scenario, page);
        replayResult = fa.replayResult;
        healingResult = fa.healingResult;
      }

      // 5. Evaluate
      const evalResult = await this.evaluator.evaluate(replayResult, scenario.testCase, page);
      const durationMs = Date.now() - startedAt;
      await context.inspect?.(page, replayResult);

      return this.buildResult({
        experimentId,
        scenarioId: scenario.id,
        configuration: config,
        startedAt,
        durationMs,
        replayResult,
        evalResult,
        healingResult,
        mutation: scenario.mutation ?? null,
        defect,
      });
    } finally {
      await pageManager.close().catch(() => {});
    }
  }

  // ----------------------------------------------------------------
  // Baseline: bare Replayer, no recovery
  // ----------------------------------------------------------------
  private async runBaseline(scenario: ExperimentScenario, page: Page): Promise<TestReplayResult> {
    const executor = new Executor({ timeoutMs: this.options.timeoutMs, retryCount: this.options.retryCount });
    const observer = new Observer();
    const replayer = new TestCaseReplayer(executor, observer);
    return replayer.replay(scenario.testCase, page, {
      stepDelayMs: this.options.stepDelayMs,
      testCaseId: scenario.testCase.id,
      navigateStartUrl: false,
    });
  }

  // ----------------------------------------------------------------
  // Grounding-only: Replayer WITH GroundingEngine (M3, no memory)
  // ----------------------------------------------------------------
  private async runGroundingOnly(
    scenario: ExperimentScenario,
    page: Page
  ): Promise<TestReplayResult> {
    const executor = new Executor({ timeoutMs: this.options.timeoutMs, retryCount: this.options.retryCount });
    const observer = new Observer();
    const groundingEngine = new GroundingEngine(
      { enableLlmFallback: true, enableMemory: false, ...groundingConfigFrom(this.groundingOverrides) },
      this.llmClient ?? undefined
    );
    const replayer = new TestCaseReplayer(executor, observer, groundingEngine);
    return replayer.replay(scenario.testCase, page, {
      stepDelayMs: this.options.stepDelayMs,
      testCaseId: scenario.testCase.id,
      navigateStartUrl: false,
    });
  }

  // ----------------------------------------------------------------
  // Full-agent (Design A): Replayer WITHOUT GroundingEngine.
  // Runner manually iterates steps; on each step failure it calls
  // healingEngine.executeWithHealing to let M9 attempt recovery.
  // ----------------------------------------------------------------
  private async runFullAgent(
    scenario: ExperimentScenario,
    page: Page
  ): Promise<{ replayResult: TestReplayResult; healingResult?: HealingResult }> {
    const executor = new Executor({ timeoutMs: this.options.timeoutMs, retryCount: this.options.retryCount });
    const observer = new Observer();
    const healingEngine = new SelfHealingEngine(
      { enableMemory: true, enableSemantic: true, enableLlmFallback: true, ...healingConfigFrom(this.groundingOverrides) },
      observer,
      undefined,
      this.llmClient ?? undefined
    );

    const startTime = Date.now();
    const stepResults: ReplayStepResult[] = [];
    let lastHealingResult: HealingResult | undefined;
    let allStepsPassed = true;
    let replayError: string | undefined;

    for (const step of scenario.testCase.steps) {
      const stepStart = Date.now();

      const action: TestAction = {
        id: step.action.id ?? randomUUID(),
        type: step.action.type,
        target_description: step.locator ?? step.action.target_description,
        value: step.value ?? step.action.value,
      };

      // executeWithHealing: tries action directly first,
      // then invokes M9 healing strategies on failure.
      const { executionResult, healingResult } = await healingEngine.executeWithHealing(
        action,
        page,
        executor,
        scenario.testCase.id,
        step.targetDescription
      );

      if (healingResult) {
        lastHealingResult = healingResult;
      }

      const stepPassed = executionResult.status === 'passed';
      stepResults.push({
        order: step.order,
        status: stepPassed ? 'passed' : 'failed',
        locator: healingResult?.healedLocator ?? action.target_description,
        durationMs: Date.now() - stepStart,
        error: stepPassed ? undefined : executionResult.error_message,
      });

      if (!stepPassed) {
        allStepsPassed = false;
        replayError = `Step ${step.order} failed: ${executionResult.error_message}`;
        break;
      }

      if (this.options.stepDelayMs > 0) {
        await new Promise<void>((r) => setTimeout(r, this.options.stepDelayMs));
      }
    }

    // Assertions (only if all steps passed)
    let assertionsPassed = true;
    const assertionResults: AssertionResult[] = [];
    if (allStepsPassed) {
      for (const assertion of scenario.testCase.assertions) {
        const res = await evaluateTestAssertion(assertion, page);
        assertionResults.push(res);
        if (!res.passed) {
          assertionsPassed = false;
          if (!replayError) replayError = `Assertion failed: ${res.error}`;
        }
      }
    }

    const totalDuration = Date.now() - startTime;
    const finalStatus: 'passed' | 'failed' = allStepsPassed && assertionsPassed ? 'passed' : 'failed';

    return {
      replayResult: {
        testCaseId: scenario.testCase.id,
        status: finalStatus,
        steps: stepResults,
        assertions: assertionResults,
        durationMs: totalDuration,
        error: replayError,
      },
      healingResult: lastHealingResult,
    };
  }


  // ----------------------------------------------------------------
  // Apply demo-site mutation via page.evaluate
  // ----------------------------------------------------------------
  private async applyMutation(
    page: Page,
    mutationType: string,
    mutationTarget: string | undefined,
    required = false
  ): Promise<void> {
    let accepted: boolean | null = null;
    try {
      accepted = await page.evaluate(
        ({ type, target }: { type: string; target: string | undefined }) => {
          if (typeof (window as any).applyMutation !== 'function') return null;
          return (window as any).applyMutation(type, target) !== false;
        },
        { type: mutationType, target: mutationTarget }
      );
    } catch (err) {
      log.warn({ event: 'mutation_error', type: mutationType }, `Mutation error: ${String(err)}`);
      accepted = false;
    }
    // A scenario mutation that silently did not apply would be scored as
    // "robust"; only the best-effort reset may be skipped.
    if (required && accepted !== true) {
      throw new Error(`Page under test rejected UI mutation "${mutationType}" (missing window.applyMutation or unknown id)`);
    }
  }

  // ----------------------------------------------------------------
  // Inject a seeded defect. Unlike mutations, failure here is fatal:
  // a defect that silently did not apply would count as "not detected".
  // ----------------------------------------------------------------
  private async applyDefect(page: Page, defectId: string): Promise<void> {
    const accepted = await page.evaluate((id: string) => {
      const fn = (window as any).applyDefect;
      return typeof fn === 'function' ? fn(id) !== false : false;
    }, defectId);
    if (!accepted) {
      throw new Error(`Page under test rejected seeded defect "${defectId}" (missing window.applyDefect or unknown id)`);
    }
  }

  // ----------------------------------------------------------------
  // Build ExperimentResult from raw replay + evaluation data
  // ----------------------------------------------------------------
  private buildResult(params: {
    experimentId: string;
    scenarioId: string;
    configuration: ExperimentConfiguration;
    startedAt: number;
    durationMs: number;
    replayResult: TestReplayResult;
    evalResult: EvaluationResult;
    healingResult: HealingResult | undefined;
    mutation: MutationType;
    defect: string | null;
  }): ExperimentResult {
    const {
      experimentId, scenarioId, configuration, startedAt, durationMs,
      replayResult, evalResult, healingResult, mutation, defect,
    } = params;

    // If replay failed with no steps attempted, classify as 'error'
    const execStatus: 'passed' | 'failed' | 'skipped' | 'error' =
      replayResult.error && replayResult.status === 'failed' && replayResult.steps.length === 0
        ? 'error'
        : replayResult.status;

    const stepsCompleted = replayResult.steps.filter((s) => s.status === 'passed').length;
    const totalSteps =
      replayResult.steps.length > 0
        ? Math.max(...replayResult.steps.map((s) => s.order))
        : 0;

    const verdict: 'PASS' | 'FAIL' | 'UNKNOWN' =
      evalResult.status === 'passed' ? 'PASS' : 'FAIL';

    const confidence =
      evalResult.metrics.totalSteps > 0
        ? evalResult.metrics.passedSteps / evalResult.metrics.totalSteps
        : evalResult.status === 'passed' ? 1 : 0;

    return {
      experimentId,
      scenarioId,
      configuration,
      startedAt,
      durationMs,
      execution: {
        status: execStatus,
        failureClassifications: evalResult.failureClassifications,
        stepsCompleted,
        totalSteps,
      },
      evaluation: {
        verdict,
        confidence,
        evidenceCount: evalResult.failures.length + evalResult.stepEvaluations.length,
      },
      healing: healingResult
        ? {
            attempted: true,
            status: healingResult.status,
            strategy: healingResult.strategy ?? null,
            originalLocator: healingResult.originalLocator,
            healedLocator: healingResult.healedLocator ?? null,
            durationMs: healingResult.durationMs,
          }
        : null,
      mutation: {
        applied: mutation !== null,
        type: mutation,
      },
      defect,
    };
  }

  private clearLocatorMemory(): void {
    try {
      const db = getDb();
      db.prepare('DELETE FROM locator_memory').run();
      log.debug({ event: 'locator_memory_cleared' }, 'Cleared locator_memory for clean scenario execution');
    } catch (err) {
      log.warn({ event: 'clear_locator_memory_error', error: String(err) }, 'Failed to clear locator_memory');
    }
  }
}
