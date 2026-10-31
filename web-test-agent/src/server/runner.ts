import { Page } from 'playwright';
import { PageManager } from '../executor/page-manager';
import { Observer } from '../observer/observer';
import { DomObserver } from '../observer/dom-observer';
import { GroundingEngine } from '../grounding/grounding-engine';
import { TestEvaluator } from '../evaluator/evaluator';
import type { EvaluationResult } from '../evaluator/types';
import { TestReporter } from '../reporter/reporter';
import { setRunPlan, updateRun } from './runs-store';
import { logStreamManager } from './log-stream';
import { getLogger } from '../logger';
import { TestCase, TestReplayResult, ReplayStepResult, AssertionResult } from '../generator/types';
import { evaluateTestAssertion } from '../generator/replay';
import { RequirementTestGenerator } from '../generator/requirement-generator';
import { withStepLocators } from '../experiment/experiment-runner';
import { createDefaultLlmClient } from '../llm/default-client';
import { LLMClient } from '../llm/types';
import { CompactElement, PageSignal } from '../observer/types';
import { SafetyGuard } from '../safety/safety-guard';
import { GuardedExecutor } from '../safety/guarded-executor';
import { BudgetedLlmClient } from '../safety/budgeted-llm-client';
import { isOwnSite, loadOriginPolicy, normalizeTargetUrl } from '../safety/origin-policy';
import { TestAction } from '../models/schemas';
import { LibraryEntry, loadLibrary, PlanMode, planFromLibrary } from './command-planner';

// ============================================================
// Server Runner – web-test-agent / src/server/runner.ts
// Executes a dashboard test command asynchronously.
//
// The objective is a free-text test command ("kiểm thử trang Login").
// command-planner picks the matching hand-written scenarios for the page;
// if none match, the RQ1 requirement generator writes test cases with the
// LLM ('auto'). 'library' mode never calls an LLM, 'generate' mode always
// does. Every test case runs in a fresh browser, and all results go into
// one report.
//
// Every run, library or generated, goes through the Phase 3b safety layer:
// one SafetyGuard per run (action / LLM / time budgets, network guard),
// GuardedExecutor for every step, BudgetedLlmClient for generation and
// grounding. The network is read-only unless the target is one of the
// project's own sites (demo-site files, ownOrigins). The API only starts runs whose origin the origin policy
// allows (src/safety/origin-policy.ts).
// ============================================================

const log = getLogger('server-runner');

const EXECUTOR_OPTIONS = { timeoutMs: 15_000, retryCount: 1 };

type PlanSource = 'library' | 'generate';

export interface PlannedTests {
  source: PlanSource;
  testCases: TestCase[];
  scenarioIds: string[];
  partial: boolean;
  uncoveredTerms: string[];
}

interface PageSnapshot {
  title: string;
  elements: CompactElement[];
  pageSignals: PageSignal[];
}

/** What planning needs from the outside world; tests replace these with stubs */
export interface PlanDeps {
  library: () => LibraryEntry[];
  createLlmClient: () => LLMClient | null;
  observePage: (url: string, guard?: SafetyGuard) => Promise<PageSnapshot>;
}

async function observePage(url: string, guard?: SafetyGuard): Promise<PageSnapshot> {
  const pageManager = new PageManager({ headless: true });
  try {
    const page = await pageManager.launch();
    if (guard) await guard.attach(page);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    return await new DomObserver().observeCompact(page);
  } finally {
    await pageManager.close().catch(() => {});
  }
}

const DEFAULT_PLAN_DEPS: PlanDeps = {
  library: () => loadLibrary(),
  createLlmClient: createDefaultLlmClient,
  observePage,
};

function addLog(runId: string, level: string, module: string, event: string, msg: string, extra: object = {}): void {
  logStreamManager.addLog(runId, { time: new Date().toISOString(), level, module, event, msg, ...extra });
}

async function resetDemoSite(page: Page): Promise<void> {
  await page
    .evaluate(() => {
      if ((window as any).applyMutation) {
        (window as any).applyMutation('reset');
      }
    })
    .catch(() => {});
}

// ----------------------------------------------------------------
// 1. Command -> test cases
// ----------------------------------------------------------------
export async function planTestCases(
  runId: string,
  url: string,
  command: string,
  mode: PlanMode = 'auto',
  deps: PlanDeps = DEFAULT_PLAN_DEPS,
  guard?: SafetyGuard
): Promise<PlannedTests> {
  const plan = planFromLibrary(command, url, deps.library(), { mode });
  addLog(
    runId,
    'info',
    'command-planner',
    'command_parsed',
    `Mode ${mode}; command topics: ${plan.command.topics.join(', ') || 'none'}; ${plan.reason}`
  );
  if (plan.partial) {
    addLog(runId, 'warn', 'command-planner', 'plan_partial', `Partial run: no hand-written test for ${plan.uncoveredTerms.join(', ')}`);
  }

  if (plan.source === 'library') {
    if (plan.scenarios.length === 0) {
      throw new Error(`No tests to run: ${plan.reason}`);
    }
    return {
      source: 'library',
      testCases: plan.scenarios.map((s) => ({ ...JSON.parse(JSON.stringify(s.testCase)), startUrl: url })),
      scenarioIds: plan.scenarios.map((s) => s.id),
      partial: plan.partial,
      uncoveredTerms: plan.uncoveredTerms,
    };
  }

  const rawLlm = deps.createLlmClient();
  if (!rawLlm) {
    throw new Error(
      `${plan.reason}, and no LLM is configured to generate tests (GEMINI_API_KEY). ` +
        'Try a command such as "kiểm thử đăng nhập", "đăng nhập sai", "đăng xuất", "counter", "vai trò", "điều hướng" or "toàn bộ".'
    );
  }

  // Generation calls count against the run's LLM budget
  const llmClient = guard ? new BudgetedLlmClient(rawLlm, guard) : rawLlm;
  addLog(runId, 'info', 'requirement-generator', 'generation_start', `Generating test cases with ${llmClient.getEffectiveModel?.() ?? 'LLM'}`);
  const observation = await deps.observePage(url, guard);

  // Labelled so these runs stay apart from the RQ1 records in data/generation-runs
  const generatorOptions = { saveScenarios: false, label: 'dashboard' };
  const generation = await new RequirementTestGenerator(llmClient).generateFromRequirement(
    url,
    observation.title,
    command,
    observation.elements,
    observation.pageSignals,
    undefined,
    undefined,
    generatorOptions
  );
  const accepted = generation.scenarios.filter((s) => s.verdict.accepted && s.verdict.runnable);
  addLog(
    runId,
    'info',
    'requirement-generator',
    'generation_done',
    `LLM generated ${generation.scenarios.length} test case(s), ${accepted.length} passed validation`
  );
  if (accepted.length === 0) {
    throw new Error(`The LLM generated ${generation.scenarios.length} test case(s) but none passed validation`);
  }
  return {
    source: 'generate',
    testCases: accepted.map((s) => ({ ...withStepLocators(s.scenario).testCase, startUrl: url })),
    scenarioIds: accepted.map((s) => String(s.scenario.id)),
    // The generator answers the whole command
    partial: false,
    uncoveredTerms: [],
  };
}

// ----------------------------------------------------------------
// 2. One test case in a fresh browser
// ----------------------------------------------------------------
export async function runTestCase(
  runId: string,
  testCase: TestCase,
  index: number,
  total: number,
  mode: PlanMode,
  guard: SafetyGuard
): Promise<EvaluationResult> {
  const testStart = Date.now();
  const pageManager = new PageManager({ headless: true });
  try {
    const page = await pageManager.launch();
    addLog(runId, 'info', 'scenario-loader', 'test_start', `Test ${index}/${total}: "${testCase.name}" (${testCase.steps.length} steps)`, {
      scenarioId: testCase.id,
    });
    // Network guard before the first request, so the page load is covered too
    await guard.attach(page);
    await page.goto(testCase.startUrl, { waitUntil: 'domcontentloaded' });
    await resetDemoSite(page);

    const executor = new GuardedExecutor(guard, EXECUTOR_OPTIONS);
    const observer = new Observer();
    // Library-only mode never calls an LLM, grounding fallback included
    const rawGroundingLlm = mode === 'library' ? null : createDefaultLlmClient();
    const groundingLlm = rawGroundingLlm ? new BudgetedLlmClient(rawGroundingLlm, guard) : null;
    const groundingEngine = new GroundingEngine({ enableLlmFallback: groundingLlm !== null }, groundingLlm ?? undefined);

    const stepResults: ReplayStepResult[] = [];

    for (const step of testCase.steps) {
      const stepStart = Date.now();
      const locatorDesc = step.locator ?? step.targetDescription ?? step.action.target_description;
      addLog(runId, 'info', 'executor', 'action_start', `Step ${step.order}: Executing ${step.action.type} on "${locatorDesc}"`, {
        actionId: step.action.id,
      });

      const action: TestAction = {
        id: step.action.id ?? crypto.randomUUID(),
        type: step.action.type,
        target_description: step.locator ?? step.action.target_description,
        value: step.value ?? step.action.value,
      };

      let stepPassed = false;
      let usedLocator = step.locator;
      let stepErrorMessage: string | undefined;

      const res = await executor.execute(action, page, runId);
      if (res.status === 'passed') {
        stepPassed = true;
        addLog(runId, 'info', 'executor', 'action_pass', `Step ${step.order} PASSED (${res.duration_ms}ms)`, { actionId: step.action.id });
      } else if (res.status !== 'skipped' && step.targetDescription) {
        // Fallback to GroundingEngine (never for actions the safety guard refused)
        addLog(runId, 'warn', 'grounding', 'grounding_fallback', `Direct locator failed, attempting grounding fallback for "${step.targetDescription}"`);
        try {
          const obs = await observer.observe(page);
          const grounded = await groundingEngine.groundAction({ ...action, target_description: step.targetDescription }, obs, page);
          if (grounded.success && grounded.action) {
            usedLocator = grounded.action.target_description;
            const retryRes = await executor.execute(grounded.action, page, runId);
            if (retryRes.status === 'passed') {
              stepPassed = true;
              addLog(runId, 'info', 'grounding', 'grounding_success', `Step ${step.order} recovered via GroundingEngine -> "${usedLocator}"`);
            } else {
              stepErrorMessage = retryRes.error_message;
            }
          } else {
            stepErrorMessage = 'Grounding fallback failed to resolve locator';
          }
        } catch (err) {
          stepErrorMessage = String(err);
        }
      } else {
        stepErrorMessage = res.error_message;
      }

      if (!stepPassed) {
        addLog(runId, 'error', 'executor', 'action_fail', `Step ${step.order} FAILED: ${stepErrorMessage}`, { actionId: step.action.id });
      }

      stepResults.push({
        order: step.order,
        status: stepPassed ? 'passed' : 'failed',
        locator: usedLocator,
        durationMs: Date.now() - stepStart,
        error: stepErrorMessage,
      });

      if (!stepPassed) break;
    }

    const allStepsPassed = stepResults.every((s) => s.status === 'passed');
    const assertionResults: AssertionResult[] = [];
    if (allStepsPassed && testCase.assertions) {
      // Assertions check once, without waiting; the network guard's request routing delays rendering
      // after a navigating click, so let the page finish loading first (no-op when nothing navigated)
      await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
      for (const assertion of testCase.assertions) {
        assertionResults.push(await evaluateTestAssertion(assertion, page));
      }
    }
    for (const a of assertionResults.filter((r) => !r.passed)) {
      addLog(runId, 'error', 'test-evaluator', 'assertion_fail', `Assertion failed: ${a.assertion.description ?? a.assertion.type} (${a.error ?? a.actual ?? ''})`);
    }

    const replayResult: TestReplayResult = {
      testCaseId: testCase.id,
      status: allStepsPassed && assertionResults.every((a) => a.passed) ? 'passed' : 'failed',
      steps: stepResults,
      assertions: assertionResults,
      durationMs: Date.now() - testStart,
    };

    const evalResult = await new TestEvaluator().evaluate(replayResult, testCase, page);
    addLog(
      runId,
      evalResult.status === 'passed' ? 'info' : 'error',
      'test-evaluator',
      'test_done',
      `Test ${index}/${total} ${evalResult.status.toUpperCase()}: "${testCase.name}"`
    );
    await guard.detach(page);
    return evalResult;
  } finally {
    await pageManager.close().catch(() => {});
  }
}

// ----------------------------------------------------------------
// 3. Safety for a run
// ----------------------------------------------------------------
/** One guard per run: budgets span the run; writes only on the project's own sites */
export function createRunGuard(url: string, policy = loadOriginPolicy()): SafetyGuard {
  return new SafetyGuard({ startUrl: url, readOnlyNetwork: !isOwnSite(url, policy) });
}

function describeGuard(guard: SafetyGuard, url: string): string {
  const { limits } = guard.report();
  const network = guard.readOnlyNetwork
    ? 'network read-only (target is not one of the project own sites)'
    : 'same-origin writes allowed (project own site)';
  return `Safety guard on for ${url}: ${network}; budgets ${limits.maxActions} actions, ${limits.maxLlmCalls} LLM calls, ${Math.round(limits.maxDurationMs / 1000)}s`;
}

// ----------------------------------------------------------------
// 4. Whole run: plan, execute every test case, one report
// ----------------------------------------------------------------
export async function executeRun(runId: string, url: string, objective: string, mode: PlanMode = 'auto'): Promise<string> {
  const runStart = Date.now();
  let matchedScenarioId: string | null = null;
  logStreamManager.setActiveRun(runId);

  try {
    log.info({ event: 'run_executing', runId, url, objective, mode }, `Executing run ${runId}`);
    addLog(runId, 'info', 'dashboard-server', 'run_start', `Test command: "${objective}"`);

    const normalizedUrl = normalizeTargetUrl(url);
    const guard = createRunGuard(normalizedUrl);
    addLog(runId, 'info', 'safety-guard', 'safety_config', describeGuard(guard, normalizedUrl));

    const { source, testCases, scenarioIds, partial, uncoveredTerms } = await planTestCases(
      runId,
      normalizedUrl,
      objective,
      mode,
      DEFAULT_PLAN_DEPS,
      guard
    );
    matchedScenarioId = scenarioIds.join(', ');
    setRunPlan(runId, { source, partial, uncoveredTerms });
    addLog(
      runId,
      'info',
      'scenario-loader',
      'scenario_matched',
      `${testCases.length} test case(s) from ${source === 'library' ? 'the hand-written library' : 'LLM generation'}`,
      { scenarioId: matchedScenarioId }
    );

    const evaluationResults: EvaluationResult[] = [];
    for (let i = 0; i < testCases.length; i++) {
      evaluationResults.push(await runTestCase(runId, testCases[i], i + 1, testCases.length, mode, guard));
    }
    const safety = guard.report();
    addLog(
      runId,
      safety.violations.length > 0 || safety.halted ? 'warn' : 'info',
      'safety-guard',
      'safety_report',
      `Safety: ${safety.usage.actions} action(s), ${safety.usage.llmCalls} LLM call(s), ${safety.violations.length} blocked` +
        (safety.halted ? `, halted (${safety.haltReason})` : '')
    );

    const passed = evaluationResults.filter((r) => r.status === 'passed').length;
    addLog(runId, 'info', 'test-evaluator', 'evaluator_complete', `Summary: ${passed}/${evaluationResults.length} test case(s) passed`);

    addLog(runId, 'info', 'test-reporter', 'report_generating', 'Generating HTML and JSON execution reports');
    const exportResult = await new TestReporter().generateAndExportAll(
      {
        projectName: 'Web Test Agent Dashboard Run',
        evaluationResults,
        metadata: {
          runId,
          objective,
          url: normalizedUrl,
          mode,
          source,
          partial,
          uncoveredTerms,
          matchedScenario: matchedScenarioId,
          safety,
        },
        startedAt: new Date(runStart).toISOString(),
        finishedAt: new Date().toISOString(),
      },
      {
        htmlFilename: `run-${runId}.html`,
        jsonFilename: `run-${runId}.json`,
        print: false,
      }
    );
    addLog(runId, 'info', 'test-reporter', 'report_ready', `Report generated: ${exportResult.htmlPath}`);

    const finalStatus = passed === evaluationResults.length ? 'completed' : 'failed';
    updateRun(runId, {
      status: finalStatus,
      finishedAt: Date.now(),
      reportPath: exportResult.htmlPath,
      matchedScenario: matchedScenarioId,
    });
    log.info(
      { event: 'run_completed', runId, status: finalStatus, reportPath: exportResult.htmlPath, matchedScenario: matchedScenarioId },
      `Run ${runId} finished with status: ${finalStatus} (${passed}/${evaluationResults.length} passed)`
    );
    logStreamManager.completeRun(runId, finalStatus, exportResult.htmlPath);
    return exportResult.htmlPath;
  } catch (err) {
    const errorStr = String(err);
    log.error({ event: 'run_failed', runId, error: errorStr }, `Run ${runId} threw an error: ${errorStr}`);
    // Log the actual error string to the SSE stream so it shows in the UI immediately
    addLog(runId, 'error', 'runner', 'run_error', `Run failed with error: ${errorStr}`);
    updateRun(runId, {
      status: 'failed',
      finishedAt: Date.now(),
      reportPath: null,
      matchedScenario: matchedScenarioId,
      error: errorStr,
    });
    logStreamManager.completeRun(runId, 'failed', null);
    throw err;
  }
}
