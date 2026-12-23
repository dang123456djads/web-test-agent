import { Page } from 'playwright';
import { PageManager } from '../executor/page-manager';
import { Observer } from '../observer/observer';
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
import { createDashboardLlmClient, dashboardGenerationRunsDir, LlmChoice, missingLlmMessage } from './dashboard-llm';
import { LLMClient } from '../llm/types';
import { countDisplayedValues, loginAsTestData, observeForGeneration, PageSnapshot, TestLogin } from './page-observation';
import { SafetyGuard } from '../safety/safety-guard';
import { GuardedExecutor } from '../safety/guarded-executor';
import { BudgetedLlmClient } from '../safety/budgeted-llm-client';
import { isOwnSite, loadOriginPolicy, normalizeTargetUrl } from '../safety/origin-policy';
import { TestAction } from '../models/schemas';
import { LibraryEntry, loadLibrary, PlanMode, planFromLibrary } from './command-planner';
import { execSync } from 'child_process';
import * as path from 'path';
import { PROJECT_ROOT } from '../experiment/project-paths';
import { GroundingResult } from '../models/schemas';
import { buildReportV2, CollectedTest, reproduceCommand, shortError } from '../report-v2/builder';
import { distinctCandidates } from '../report-v2/healing';
import type { HealingCandidate } from '../report-v2/model';
import { EvidenceBudget, EvidenceOptions, EvidenceRecorder } from '../report-v2/evidence';
import { LlmUsageRecorder } from '../report-v2/llm-usage';
import { DEFAULT_REPORTS_ROOT, reportDirOf, writeReportV2 } from '../report-v2/writer';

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
// Report v2 (src/report-v2): every dashboard run also writes
// reports/<runId>/{report.json, report.html, junit.xml, screenshots/} with
// per-step evidence, healing and safety events; the v1 files stay as they were.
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

type PlanSource = 'library' | 'generate' | 'heuristic';

export interface PlannedTests {
  source: PlanSource;
  testCases: TestCase[];
  scenarioIds: string[];
  partial: boolean;
  uncoveredTerms: string[];
}

/** What planning needs from the outside world; tests replace these with stubs */
export interface PlanDeps {
  library: () => LibraryEntry[];
  createLlmClient: (choice?: LlmChoice) => LLMClient | null;
  observePage: (url: string, guard?: SafetyGuard, login?: TestLogin) => Promise<PageSnapshot>;
}

const DEFAULT_PLAN_DEPS: PlanDeps = {
  library: () => loadLibrary(),
  createLlmClient: createDashboardLlmClient,
  observePage: (url, guard, login) => observeForGeneration(url, guard ?? createRunGuard(url), login),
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
  guard?: SafetyGuard,
  login?: TestLogin,
  llm?: LlmChoice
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

  const rawLlm = deps.createLlmClient(llm);
  if (!rawLlm) {
    throw new Error(
      `${plan.reason}, and no LLM is configured to generate tests. ${missingLlmMessage(llm)}. ` +
        'Try a command such as "kiểm thử đăng nhập", "đăng nhập sai", "đăng xuất", "counter", "vai trò", "điều hướng" or "toàn bộ".'
    );
  }

  // Generation calls count against the run's LLM budget
  const llmClient = guard ? new BudgetedLlmClient(rawLlm, guard) : rawLlm;
  addLog(runId, 'info', 'requirement-generator', 'generation_start', `Generating test cases with ${llmClient.getEffectiveModel?.() ?? 'LLM'}`);
  const observation = await deps.observePage(url, guard, login);
  if (observation.states) {
    addLog(
      runId,
      'info',
      'page-observer',
      'observation_done',
      `Observed ${observation.states.length} page state(s): ${observation.states.join(', ')}; ${observation.elements.length} control(s), ${countDisplayedValues(observation)} displayed value(s)`
    );
  }
  if (login && observation.login !== 'ok') {
    const why = observation.login === 'no_form' ? 'no login form was found on the page' : 'the login form did not go away';
    addLog(runId, 'warn', 'page-observer', 'login_not_used', `The test account was not used while observing: ${why}. Tests are written from what is visible without logging in.`);
  }

  const generatorOptions = { saveScenarios: false, label: 'dashboard', runsDir: dashboardGenerationRunsDir() };
  const generation = await new RequirementTestGenerator(llmClient).generateFromRequirement(
    url,
    observation.title,
    command,
    observation.elements,
    observation.pageSignals,
    loginAsTestData(login),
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
  // Say why a test was dropped: a missing account or an expected value nobody stated is for the user to fix
  const dropped = generation.scenarios
    .filter((s) => !accepted.includes(s))
    .map((s) => ({ name: s.verdict.name, reason: s.verdict.rejectionReason ?? 'it needs test data (a test account) that was not given' }));
  for (const d of dropped) addLog(runId, 'warn', 'requirement-generator', 'case_rejected', `Not run: "${d.name}": ${d.reason}`);
  if (accepted.length === 0) {
    const reasons = [...new Set(dropped.map((d) => d.reason))].join('; ');
    throw new Error(`The LLM generated ${generation.scenarios.length} test case(s) but none passed validation${reasons ? ` (${reasons})` : ''}`);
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

/** Report v2 collection for one run (shared by its test cases) */
export interface RunReportCollector {
  /** Evidence capture (screenshots, DOM snippet, console, network); null = steps and timings only */
  evidence: EvidenceOptions | null;
  budget: EvidenceBudget;
  tests: CollectedTest[];
  browserVersion: string | null;
  llmUsage: LlmUsageRecorder;
}

export interface RunTestCaseOptions {
  /** Collect report v2 details into this collector (dashboard runs); omitted = unchanged behaviour */
  report?: RunReportCollector;
  /** Reset the demo site after load (window.applyMutation('reset')). Default true; false keeps ?defect= / ?mutation= */
  resetSite?: boolean;
  /** AI that helps find a moved element. Default gemini */
  llm?: LlmChoice;
}

export function createRunCollector(evidence: EvidenceOptions | null): RunReportCollector {
  return {
    evidence,
    budget: new EvidenceBudget(evidence?.maxTotalScreenshotBytes ?? 4 * 1024 * 1024),
    tests: [],
    browserVersion: null,
    llmUsage: new LlmUsageRecorder(),
  };
}

/** Best three distinct elements (not locators) among the grounding candidates */
function candidatesOf(result: GroundingResult | undefined): { topCandidates: HealingCandidate[]; distinctElements: number } {
  const { top, distinctElements } = distinctCandidates(result?.candidates ?? []);
  return { topCandidates: top, distinctElements };
}

export async function runTestCase(
  runId: string,
  testCase: TestCase,
  index: number,
  total: number,
  mode: PlanMode,
  guard: SafetyGuard,
  options: RunTestCaseOptions = {}
): Promise<EvaluationResult> {
  const testStart = Date.now();
  const pageManager = new PageManager({ headless: true });
  const collector = options.report;
  const collected: CollectedTest | null = collector
    ? {
        testCaseId: testCase.id,
        name: testCase.name,
        startUrl: testCase.startUrl,
        durationMs: 0,
        steps: [],
        assertions: [],
        healing: [],
        finalScreenshot: null,
        runError: null,
        failureKind: null,
      }
    : null;
  let recorder: EvidenceRecorder | null = null;
  try {
    const page = await pageManager.launch();
    if (collector) {
      collector.browserVersion ??= page.context().browser()?.version() ?? null;
      if (collector.evidence) {
        recorder = new EvidenceRecorder(page, `t${index}`, collector.evidence, collector.budget);
        recorder.attach();
      }
    }
    addLog(runId, 'info', 'scenario-loader', 'test_start', `Test ${index}/${total}: "${testCase.name}" (${testCase.steps.length} steps)`, {
      scenarioId: testCase.id,
    });
    // Network guard before the first request, so the page load is covered too
    await guard.attach(page);
    await page.goto(testCase.startUrl, { waitUntil: 'domcontentloaded' });
    // The start URL may itself redirect away (server 3xx / meta / JS): never run steps there
    await page.waitForLoadState('load', { timeout: 5000 }).catch(() => {});
    const startAway = guard.checkLocation(page);
    if (startAway) throw new Error(`Blocked by safety policy: ${startAway.detail}`);
    if (options.resetSite !== false) await resetDemoSite(page);

    const executor = new GuardedExecutor(guard, EXECUTOR_OPTIONS);
    const observer = new Observer();
    // Library-only mode never calls an LLM, grounding fallback included
    const rawGroundingLlm = mode === 'library' ? null : createDashboardLlmClient(options.llm);
    const usageGroundingLlm = rawGroundingLlm && collector ? collector.llmUsage.wrap(rawGroundingLlm) : rawGroundingLlm;
    const groundingLlm = usageGroundingLlm ? new BudgetedLlmClient(usageGroundingLlm, guard) : null;
    const groundingEngine = new GroundingEngine({ enableLlmFallback: groundingLlm !== null }, groundingLlm ?? undefined);

    const stepResults: ReplayStepResult[] = [];

    for (const step of testCase.steps) {
      const stepStart = Date.now();
      const mark = recorder?.beginStep() ?? { startedAt: new Date(stepStart).toISOString(), urlBefore: collected ? page.url() : null };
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
      let blocked = false;
      let healed = false;

      const res = await executor.execute(action, page, runId);
      if (res.status === 'passed') {
        stepPassed = true;
        addLog(runId, 'info', 'executor', 'action_pass', `Step ${step.order} PASSED (${res.duration_ms}ms)`, { actionId: step.action.id });
      } else if (res.status !== 'skipped' && step.targetDescription) {
        // Fallback to GroundingEngine (never for actions the safety guard refused)
        addLog(runId, 'warn', 'grounding', 'grounding_fallback', `Direct locator failed, attempting grounding fallback for "${step.targetDescription}"`);
        const oldLocator = action.target_description;
        try {
          const obs = await observer.observe(page);
          const grounded = await groundingEngine.groundAction({ ...action, target_description: step.targetDescription }, obs, page);
          const selected = grounded.result?.selected ?? null;
          if (grounded.success && grounded.action) {
            usedLocator = grounded.action.target_description;
            const retryRes = await executor.execute(grounded.action, page, runId);
            if (retryRes.status === 'passed') {
              stepPassed = true;
              healed = true;
              addLog(runId, 'info', 'grounding', 'grounding_success', `Step ${step.order} recovered via GroundingEngine -> "${usedLocator}"`);
            } else {
              stepErrorMessage = retryRes.error_message;
              if (retryRes.status === 'skipped') blocked = true;
            }
            collected?.healing.push({
              stepOrder: step.order,
              oldLocator,
              newLocator: usedLocator ?? null,
              strategy: selected?.strategy ?? null,
              confidence: selected ? Math.round(selected.score * 1000) / 1000 : null,
              ...candidatesOf(grounded.result),
              accepted: stepPassed,
              reason: stepPassed
                ? `Ứng viên "${usedLocator}" (${selected?.strategy ?? '?'}, điểm ${selected?.score.toFixed(2) ?? '?'}) vượt ngưỡng tin cậy và bước chạy lại thành công.`
                : `Đã chọn "${usedLocator}" nhưng chạy lại vẫn lỗi: ${shortError(retryRes.error_message, 160)}`,
              usedLlm: grounded.result?.used_llm_fallback ?? false,
            });
          } else {
            stepErrorMessage = 'Grounding fallback failed to resolve locator';
            const cands = candidatesOf(grounded.result);
            const top = cands.topCandidates;
            collected?.healing.push({
              stepOrder: step.order,
              oldLocator,
              newLocator: null,
              strategy: null,
              confidence: top[0]?.score ?? null,
              ...cands,
              accepted: false,
              reason: !top.length
                ? `Không tìm được ứng viên nào cho mô tả "${step.targetDescription}".`
                : grounded.result?.ambiguous
                  ? cands.distinctElements === 1
                    ? 'Bộ grounding coi kết quả là mơ hồ vì các locator đầu có điểm sát nhau, nhưng chúng cùng trỏ tới 1 phần tử; không chọn để tránh bấm nhầm.'
                    : 'Các ứng viên đầu có điểm quá sát nhau (mơ hồ), nên không chọn để tránh bấm nhầm.'
                  : `Không ứng viên nào đạt ngưỡng tin cậy (cao nhất ${top[0].score.toFixed(2)}).`,
              usedLlm: grounded.result?.used_llm_fallback ?? false,
            });
          }
        } catch (err) {
          stepErrorMessage = String(err);
          collected?.healing.push({
            stepOrder: step.order,
            oldLocator,
            newLocator: null,
            strategy: null,
            confidence: null,
            topCandidates: [],
            distinctElements: 0,
            accepted: false,
            reason: `Tìm lại phần tử gặp lỗi: ${shortError(String(err), 160)}`,
            usedLlm: false,
          });
        }
      } else {
        stepErrorMessage = res.error_message;
        if (res.status === 'skipped') blocked = true;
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

      if (collected) {
        const ev = recorder ? await recorder.endStep(step.order, stepPassed, usedLocator ?? action.target_description) : null;
        collected.steps.push({
          order: step.order,
          action: step.action.type,
          target: step.targetDescription ?? step.action.target_description,
          locator: usedLocator ?? action.target_description ?? null,
          value: action.value ?? null,
          outcome: stepPassed ? 'passed' : blocked ? 'blocked' : 'failed',
          startedAt: mark.startedAt,
          durationMs: Date.now() - stepStart,
          urlBefore: mark.urlBefore,
          urlAfter: ev?.urlAfter ?? page.url(),
          error: stepErrorMessage ? shortError(stepErrorMessage, 400) : null,
          healed,
          evidence: ev?.evidence ?? null,
        });
      }

      if (!stepPassed) break;
    }

    if (collected) {
      for (const step of testCase.steps.slice(stepResults.length)) {
        collected.steps.push({
          order: step.order,
          action: step.action.type,
          target: step.targetDescription ?? step.action.target_description,
          locator: step.locator ?? null,
          value: step.value ?? step.action.value ?? null,
          outcome: 'not_run',
          startedAt: null,
          durationMs: 0,
          urlBefore: null,
          urlAfter: null,
          error: null,
          healed: false,
          evidence: null,
        });
      }
    }

    const allStepsPassed = stepResults.every((s) => s.status === 'passed');
    const assertionResults: AssertionResult[] = [];
    if (allStepsPassed && testCase.assertions) {
      // Assertions check once, without waiting; the network guard's request routing delays rendering
      // after a navigating click, so let the page finish loading first (no-op when nothing navigated)
      await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
      // Assertions are never judged on a page a redirect took off-origin: the test is UNKNOWN instead
      const away = guard.checkLocation(page);
      if (away) throw new Error(`Blocked by safety policy: ${away.detail}`);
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
    if (collected && collector) {
      collected.assertions = assertionResults.map((a) => ({
        type: a.assertion.type,
        description: a.assertion.description,
        target: a.assertion.target,
        expected: a.assertion.expected,
        actual: a.actual,
        passed: a.passed,
        error: a.error,
      }));
      collected.finalScreenshot = recorder ? await recorder.finalScreenshot() : null;
      collected.failureKind = evalResult.failureClassifications[0] ?? null;
      collected.durationMs = Date.now() - testStart;
      collector.tests.push(collected);
    }
    await guard.detach(page);
    return evalResult;
  } catch (err) {
    if (collected && collector) {
      collected.runError = String((err as Error)?.message ?? err);
      collected.durationMs = Date.now() - testStart;
      collected.finalScreenshot = recorder ? await recorder.finalScreenshot().catch(() => null) : null;
      collector.tests.push(collected);
    }
    throw err;
  } finally {
    recorder?.detach();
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

export interface ExecuteRunOptions {
  /** Evidence capture settings (defaults: screenshots for failed steps and after the last step); null = off */
  evidence?: Omit<EvidenceOptions, 'reportDir'> | null;
  /** Root of the report folders (default <cwd>/reports) */
  reportsRoot?: string;
  /** Reset the demo site after load. Default true */
  resetSite?: boolean;
  /** Planning dependencies (tests); default: library on disk, Gemini when configured */
  planDeps?: PlanDeps;
  /** Test cases already chosen (reviewed generated tests): planning is skipped */
  preplanned?: PlannedTests;
  /** Test account for the AI mode: used to observe the page after login and given to the generator as test data */
  login?: TestLogin;
  /** AI that writes the tests and helps find moved elements. Default gemini */
  llm?: LlmChoice;
  /** How to replay this run, when the default (run:command with the objective) does not apply */
  reproduce?: { command: string; note: string };
}

let cachedCommit: string | null | undefined;
/** HEAD of the checkout the dashboard runs from, or null outside git */
export function currentCommitHash(): string | null {
  if (cachedCommit !== undefined) return cachedCommit;
  try {
    cachedCommit = execSync('git rev-parse HEAD', { cwd: PROJECT_ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null;
  } catch {
    cachedCommit = null;
  }
  return cachedCommit;
}

export async function executeRun(runId: string, url: string, objective: string, mode: PlanMode = 'auto', runOptions: ExecuteRunOptions = {}): Promise<string> {
  const runStart = Date.now();
  let matchedScenarioId: string | null = null;
  logStreamManager.setActiveRun(runId);
  const reportsRoot = runOptions.reportsRoot ?? DEFAULT_REPORTS_ROOT;
  const evidence = runOptions.evidence === null ? null : { ...(runOptions.evidence ?? {}), reportDir: reportDirOf(runId, reportsRoot) };
  const collector = createRunCollector(evidence);
  const baseDeps = runOptions.planDeps ?? DEFAULT_PLAN_DEPS;
  const planDeps: PlanDeps = {
    ...baseDeps,
    createLlmClient: () => {
      const llm = baseDeps.createLlmClient(runOptions.llm);
      return llm ? collector.llmUsage.wrap(llm) : null;
    },
  };

  try {
    log.info({ event: 'run_executing', runId, url, objective, mode }, `Executing run ${runId}`);
    addLog(runId, 'info', 'dashboard-server', 'run_start', `Test command: "${objective}"`);

    const normalizedUrl = normalizeTargetUrl(url);
    const guard = createRunGuard(normalizedUrl);
    addLog(runId, 'info', 'safety-guard', 'safety_config', describeGuard(guard, normalizedUrl));

    const { source, testCases, scenarioIds, partial, uncoveredTerms } =
      runOptions.preplanned ?? (await planTestCases(runId, normalizedUrl, objective, mode, planDeps, guard, runOptions.login, runOptions.llm));
    if (runOptions.preplanned) {
      addLog(runId, 'info', 'command-planner', 'command_parsed', `${testCases.length} reviewed test case(s) given; planning skipped`);
    }
    matchedScenarioId = scenarioIds.join(', ');
    setRunPlan(runId, { source, partial, uncoveredTerms });
    addLog(
      runId,
      'info',
      'scenario-loader',
      'scenario_matched',
      `${testCases.length} test case(s) from ${source === 'library' ? 'the hand-written library' : source === 'heuristic' ? 'heuristic generation (no LLM)' : 'LLM generation'}`,
      { scenarioId: matchedScenarioId }
    );

    const evaluationResults: EvaluationResult[] = [];
    for (let i = 0; i < testCases.length; i++) {
      try {
        evaluationResults.push(
          await runTestCase(runId, testCases[i], i + 1, testCases.length, mode, guard, { report: collector, resetSite: runOptions.resetSite, llm: runOptions.llm })
        );
      } catch (err) {
        // One test that cannot start no longer aborts the run: it is reported as UNKNOWN with its error
        addLog(runId, 'error', 'runner', 'test_error', `Test ${i + 1}/${testCases.length} could not run: ${shortError(String(err))}`);
      }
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
    addLog(runId, 'info', 'test-evaluator', 'evaluator_complete', `Summary: ${passed}/${testCases.length} test case(s) passed`);

    addLog(runId, 'info', 'test-reporter', 'report_generating', 'Generating HTML and JSON execution reports');
    const finishedAt = new Date().toISOString();
    const exportResult = await new TestReporter(runOptions.reportsRoot ? { outputDir: reportsRoot } : undefined).generateAndExportAll(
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
        finishedAt,
      },
      {
        htmlFilename: `run-${runId}.html`,
        jsonFilename: `run-${runId}.json`,
        print: false,
      }
    );
    addLog(runId, 'info', 'test-reporter', 'report_ready', `Report generated: ${exportResult.htmlPath}`);

    // Report v2 next to the v1 files; a failure here never fails the run
    try {
      const v2 = buildReportV2({
        runId,
        command: objective,
        source,
        mode,
        url: normalizedUrl,
        startedAt: new Date(runStart).toISOString(),
        finishedAt,
        commitHash: currentCommitHash(),
        browserVersion: collector.browserVersion,
        tests: collector.tests,
        safety,
        readOnlyNetwork: guard.readOnlyNetwork,
        llm: collector.llmUsage.snapshot(),
        legacyHtml: path.basename(exportResult.htmlPath),
        reproduce: runOptions.reproduce ?? reproduceCommand(normalizedUrl, objective, mode, runOptions.llm),
      });
      const written = writeReportV2(v2, reportsRoot);
      addLog(runId, 'info', 'test-reporter', 'report_v2_ready', `Detailed report: ${written.html} (JSON, JUnit XML in the same folder)`);
    } catch (err) {
      addLog(runId, 'warn', 'test-reporter', 'report_v2_failed', `Detailed report could not be written: ${shortError(String(err))}`);
    }

    const finalStatus = passed === testCases.length ? 'completed' : 'failed';
    updateRun(runId, {
      status: finalStatus,
      finishedAt: Date.now(),
      reportPath: exportResult.htmlPath,
      matchedScenario: matchedScenarioId,
    });
    log.info(
      { event: 'run_completed', runId, status: finalStatus, reportPath: exportResult.htmlPath, matchedScenario: matchedScenarioId },
      `Run ${runId} finished with status: ${finalStatus} (${passed}/${testCases.length} passed)`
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
