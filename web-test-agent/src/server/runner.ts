import * as path from 'path';
import { Page } from 'playwright';
import { PageManager } from '../executor/page-manager';
import { Executor } from '../executor/executor';
import { Observer } from '../observer/observer';
import { GroundingEngine } from '../grounding/grounding-engine';
import { TestEvaluator } from '../evaluator/evaluator';
import { TestReporter } from '../reporter/reporter';
import { ScenarioLoader } from '../experiment/scenario-loader';
import { updateRun } from './runs-store';
import { logStreamManager } from './log-stream';
import { getLogger } from '../logger';
import { TestCase, TestReplayResult, ReplayStepResult, AssertionResult } from '../generator/types';
import { evaluateTestAssertion } from '../generator/replay';
import { createDefaultLlmClient } from '../llm/default-client';
import { TestAction } from '../models/schemas';

// ============================================================
// Server Runner – web-test-agent / src/server/runner.ts
// Executes an ad-hoc test run asynchronously for the dashboard.
//
// ⚠️ ARCHITECTURAL LIMITATION NOTE (M11 / Phase 1):
// The dashboard runner currently maps the requested objective or scenario
// ID to pre-validated scenario templates (from experiments/scenarios/login.json)
// and executes them via PageManager -> Executor -> Evaluator -> TestReporter.
// Autonomous LLM-driven planning (M5 Agent.run) and on-the-fly test case
// generation (M6 TestGenerator) require an active ANTHROPIC_API_KEY and LLM
// connectivity, which is scoped as a future extension.
// The `matchedScenario` field explicitly identifies which scenario template
// was selected (or null if the generic 3-step fallback was used).
// ============================================================

const log = getLogger('server-runner');

export async function executeRun(
  runId: string,
  url: string,
  objective: string
): Promise<string> {
  const runStart = Date.now();
  const pageManager = new PageManager({ headless: true });
  let matchedScenarioId: string | null = null;
  logStreamManager.setActiveRun(runId);

  try {
    log.info({ event: 'run_executing', runId, url, objective }, `Executing run ${runId}`);
    logStreamManager.addLog(runId, {
      time: new Date().toISOString(),
      level: 'info',
      module: 'dashboard-server',
      event: 'run_start',
      msg: `Starting test execution for objective: "${objective}"`,
    });

    logStreamManager.addLog(runId, {
      time: new Date().toISOString(),
      level: 'info',
      module: 'page-manager',
      event: 'browser_launch',
      msg: 'Launching Chromium browser (headless mode)',
    });

    const page = await pageManager.launch();

    // 0. Normalize URL
    let normalizedUrl = url.trim();
    if (!normalizedUrl.startsWith('http://') && !normalizedUrl.startsWith('https://') && !normalizedUrl.startsWith('file://')) {
      normalizedUrl = 'https://' + normalizedUrl;
    }

    // 1. Navigate to target URL
    logStreamManager.addLog(runId, {
      time: new Date().toISOString(),
      level: 'info',
      module: 'page-manager',
      event: 'page_navigated',
      msg: `Navigating to ${normalizedUrl}`,
    });
    await page.goto(normalizedUrl, { waitUntil: 'domcontentloaded' });

    // 2. Reset any demo-site mutations
    await page.evaluate(() => {
      if ((window as any).applyMutation) {
        (window as any).applyMutation('reset');
      }
    }).catch(() => {});

    // 3. Match or build test case based on objective
    const scenariosPath = path.resolve(process.cwd(), 'experiments', 'scenarios');
    const externalScenariosPath = path.resolve(process.cwd(), 'experiments', 'external-scenarios');
    let testCase: TestCase;

    try {
      const scenarios1 = ScenarioLoader.loadFromPath(scenariosPath);
      const scenarios2 = ScenarioLoader.loadFromPath(externalScenariosPath);
      const scenarios = [...scenarios1, ...scenarios2];
      const lowerObj = objective.toLowerCase().trim();

      let matched = scenarios.find((s) => s.id === lowerObj || s.testCase.name.toLowerCase() === lowerObj);
      if (!matched) {
        matched = scenarios.find((s) =>
          lowerObj.includes('invalid') || lowerObj.includes('wrong')
            ? s.id.includes('invalid')
            : s.id === 'login-valid-001'
        );
      }

      if (!matched && scenarios.length > 0) {
        matched = scenarios[0];
      }

      if (matched) {
        matchedScenarioId = matched.id;
        testCase = JSON.parse(JSON.stringify(matched.testCase));
        testCase.startUrl = normalizedUrl;
      } else {
        throw new Error('No scenario matched');
      }
    } catch {
      // Fallback simple test case (matchedScenarioId remains null)
      testCase = {
        id: runId,
        name: `Ad-hoc Run: ${objective}`,
        description: objective,
        startUrl: normalizedUrl,
        preconditions: [],
        steps: [
          {
            order: 1,
            action: { id: 'act-1', type: 'fill', target_description: '#email', value: 'admin@example.com' },
            targetDescription: 'Email input field',
            locator: '#email',
          },
          {
            order: 2,
            action: { id: 'act-2', type: 'fill', target_description: '#password', value: 'password123' },
            targetDescription: 'Password input field',
            locator: '#password',
          },
          {
            order: 3,
            action: { id: 'act-3', type: 'click', target_description: '#login-btn' },
            targetDescription: 'Click Login button',
            locator: '#login-btn',
          },
        ],
        assertions: [],
        metadata: {
          generatedAt: new Date().toISOString(),
          agentGoal: objective,
          stepCount: 3,
          durationMs: 0,
          framework: 'playwright',
          tags: ['ad-hoc'],
        },
      };
    }

    logStreamManager.addLog(runId, {
      time: new Date().toISOString(),
      level: 'info',
      module: 'scenario-loader',
      event: 'scenario_matched',
      scenarioId: matchedScenarioId,
      msg: `Loaded test case "${testCase.name}" (${testCase.steps.length} steps)`,
    });

    // 4. Execute test case steps with Executor & Observer
    const executor = new Executor({ timeoutMs: 15_000, retryCount: 1 });
    const observer = new Observer();
    const groundingEngine = new GroundingEngine({ enableLlmFallback: true }, createDefaultLlmClient() ?? undefined);

    const stepResults: ReplayStepResult[] = [];

    for (const step of testCase.steps) {
      const stepStart = Date.now();
      const locatorDesc = step.locator ?? step.targetDescription ?? step.action.target_description;

      logStreamManager.addLog(runId, {
        time: new Date().toISOString(),
        level: 'info',
        module: 'executor',
        event: 'action_start',
        msg: `Step ${step.order}: Executing ${step.action.type} on "${locatorDesc}"`,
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
        logStreamManager.addLog(runId, {
          time: new Date().toISOString(),
          level: 'info',
          module: 'executor',
          event: 'action_pass',
          msg: `Step ${step.order} PASSED (${res.duration_ms}ms)`,
          actionId: step.action.id,
        });
      } else if (groundingEngine && step.targetDescription) {
        // Fallback to GroundingEngine
        logStreamManager.addLog(runId, {
          time: new Date().toISOString(),
          level: 'warn',
          module: 'grounding',
          event: 'grounding_fallback',
          msg: `Direct locator failed, attempting grounding fallback for "${step.targetDescription}"`,
        });

        try {
          const obs = await observer.observe(page);
          const grounded = await groundingEngine.groundAction(
            { ...action, target_description: step.targetDescription },
            obs,
            page
          );
          if (grounded.success && grounded.action) {
            usedLocator = grounded.action.target_description;
            const retryRes = await executor.execute(grounded.action, page, runId);
            if (retryRes.status === 'passed') {
              stepPassed = true;
              logStreamManager.addLog(runId, {
                time: new Date().toISOString(),
                level: 'info',
                module: 'grounding',
                event: 'grounding_success',
                msg: `Step ${step.order} recovered via GroundingEngine -> "${usedLocator}"`,
              });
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
        logStreamManager.addLog(runId, {
          time: new Date().toISOString(),
          level: 'error',
          module: 'executor',
          event: 'action_fail',
          msg: `Step ${step.order} FAILED: ${stepErrorMessage}`,
          actionId: step.action.id,
        });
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
      for (const assertion of testCase.assertions) {
        const res = await evaluateTestAssertion(assertion, page);
        assertionResults.push(res);
      }
    }

    const replayResult: TestReplayResult = {
      testCaseId: testCase.id,
      status: (allStepsPassed && assertionResults.every(a => a.passed)) ? 'passed' : 'failed',
      steps: stepResults,
      assertions: assertionResults,
      durationMs: Date.now() - runStart,
    };

    // 5. Evaluate result
    const evaluator = new TestEvaluator();
    logStreamManager.addLog(runId, {
      time: new Date().toISOString(),
      level: 'info',
      module: 'test-evaluator',
      event: 'evaluator_start',
      msg: `Evaluating test replay (${stepResults.length} steps executed)`,
    });

    const evalResult = await evaluator.evaluate(replayResult, testCase, page);

    logStreamManager.addLog(runId, {
      time: new Date().toISOString(),
      level: 'info',
      module: 'test-evaluator',
      event: 'evaluator_complete',
      msg: `Evaluation complete: ${evalResult.status.toUpperCase()} (${evalResult.failures.length} failures)`,
    });

    // 6. Generate and export reports via TestReporter
    logStreamManager.addLog(runId, {
      time: new Date().toISOString(),
      level: 'info',
      module: 'test-reporter',
      event: 'report_generating',
      msg: 'Generating HTML and JSON execution reports',
    });

    const reporter = new TestReporter();
    const exportResult = await reporter.generateAndExportAll(
      {
        projectName: 'Web Test Agent Dashboard Run',
        evaluationResults: [evalResult],
        metadata: {
          runId,
          objective,
          url: normalizedUrl,
          matchedScenario: matchedScenarioId,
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

    logStreamManager.addLog(runId, {
      time: new Date().toISOString(),
      level: 'info',
      module: 'test-reporter',
      event: 'report_ready',
      msg: `Report generated: ${exportResult.htmlPath}`,
    });

    // 7. Update run status in DB
    const finalStatus = evalResult.status === 'passed' ? 'completed' : 'failed';
    updateRun(runId, {
      status: finalStatus,
      finishedAt: Date.now(),
      reportPath: exportResult.htmlPath,
      matchedScenario: matchedScenarioId,
    });

    log.info(
      {
        event: 'run_completed',
        runId,
        status: finalStatus,
        reportPath: exportResult.htmlPath,
        matchedScenario: matchedScenarioId,
      },
      `Run ${runId} finished with status: ${finalStatus} (scenario: ${matchedScenarioId ?? 'generic-fallback'})`
    );

    logStreamManager.completeRun(runId, finalStatus, exportResult.htmlPath);

    return exportResult.htmlPath;
  } catch (err) {
    const errorStr = String(err);
    log.error({ event: 'run_failed', runId, error: errorStr }, `Run ${runId} threw an error: ${errorStr}`);
    
    // Log the actual error string to the SSE stream so it shows in the UI immediately
    logStreamManager.addLog(runId, {
      time: new Date().toISOString(),
      level: 'error',
      module: 'runner',
      event: 'run_error',
      msg: `Run failed with error: ${errorStr}`,
    });

    updateRun(runId, {
      status: 'failed',
      finishedAt: Date.now(),
      reportPath: null,
      matchedScenario: matchedScenarioId,
      error: errorStr,
    });
    logStreamManager.completeRun(runId, 'failed', null);
    throw err;
  } finally {
    await pageManager.close().catch(() => {});
  }
}
