import { Page } from 'playwright';
import { getLogger } from '../logger';
import { TestReplayResult, TestCase } from '../generator/types';
import {
  EvaluationResult,
  EvaluationResultSchema,
  StepEvaluation,
  AssertionEvaluation,
  FailureClassification,
  FailureDetail,
  FailureEvidence,
  EvaluationMetrics,
  EvaluatorOptions,
} from './types';

// ============================================================
// Test Evaluator – web-test-agent / src/evaluator/evaluator.ts
// Deterministic evaluation of TestReplayResult against TestCase
// and page state, with failure classification and metrics.
// ============================================================

const log = getLogger('test-evaluator');

export class TestEvaluator {
  private readonly options: EvaluatorOptions;

  constructor(options: EvaluatorOptions = {}) {
    this.options = { includeEvidence: true, ...options };
  }

  /**
   * Classifies a failure message deterministically into a FailureClassification.
   */
  classifyFailure(errorMessage: string, isAssertion = false): FailureClassification {
    const lower = errorMessage.toLowerCase();

    // 1. Timeout takes precedence
    if (lower.includes('timeout') || lower.includes('timed out')) {
      return 'timeout';
    }

    // 2. Navigation failures
    if (
      lower.includes('net::err') ||
      lower.includes('navigation failed') ||
      lower.includes('failed to navigate') ||
      lower.includes('navigation to starturl')
    ) {
      return 'navigation_failure';
    }

    // 3. Grounding failures
    if (lower.includes('grounding failed') || lower.includes('grounding error')) {
      return 'grounding_failure';
    }

    // 4. Assertion failures
    if (isAssertion || lower.includes('assertion') || lower.includes('expected') && lower.includes('to contain')) {
      return 'assertion_failure';
    }

    // 5. Locator failures (element not found, invisible, stale)
    if (
      lower.includes('not found') ||
      lower.includes('no element matching') ||
      lower.includes('waiting for selector') ||
      lower.includes('element is not visible') ||
      lower.includes('not visible') ||
      lower.includes('not interactable') ||
      lower.includes('stale locator') ||
      lower.includes('locator failed') ||
      lower.includes('strict mode violation')
    ) {
      return 'locator_failure';
    }

    // 6. Execution errors (interception, protocol, script crashes)
    if (
      lower.includes('intercepted') ||
      lower.includes('protocol error') ||
      lower.includes('evaluation failed') ||
      lower.includes('target closed') ||
      lower.includes('execution error') ||
      lower.includes('execution failed')
    ) {
      return 'execution_error';
    }

    // 7. Unexpected state (404, 500, wrong page)
    if (lower.includes('unexpected state') || lower.includes('unexpected page') || lower.includes('404') || lower.includes('500')) {
      return 'unexpected_state';
    }

    return isAssertion ? 'assertion_failure' : 'unknown';
  }

  /**
   * Evaluates a TestReplayResult against an optional TestCase and live Page context.
   */
  async evaluate(
    replayResult: TestReplayResult,
    testCase?: TestCase,
    page?: Page
  ): Promise<EvaluationResult> {
    const startTime = Date.now();
    log.info(
      { event: 'evaluator_start', testCaseId: replayResult.testCaseId, status: replayResult.status },
      `Evaluating replay result for testCaseId: ${replayResult.testCaseId}`
    );

    // Live page evidence (if provided)
    let liveUrl: string | undefined;
    let liveTitle: string | undefined;
    if (page) {
      try {
        liveUrl = page.url();
        liveTitle = await page.title().catch(() => undefined);
      } catch {
        // Page might be closed; ignore
      }
    }

    const stepEvaluations: StepEvaluation[] = [];
    const assertionEvaluations: AssertionEvaluation[] = [];
    const failures: FailureDetail[] = [];
    const failureClassificationsSet = new Set<FailureClassification>();

    // ── 1. Evaluate Steps ─────────────────────────────────────────
    const replayStepMap = new Map(replayResult.steps.map((s) => [s.order, s]));

    if (testCase && testCase.steps.length > 0) {
      for (const tcStep of testCase.steps) {
        const replayStep = replayStepMap.get(tcStep.order);
        if (replayStep) {
          const isPassed = replayStep.status === 'passed';
          let classification: FailureClassification | undefined;

          if (!isPassed) {
            const errorMsg = replayStep.error ?? 'Step failed';
            classification = this.classifyFailure(errorMsg, false);
            failureClassificationsSet.add(classification);

            const evidence: FailureEvidence = {
              url: liveUrl ?? testCase.startUrl,
              pageTitle: liveTitle,
              stepOrder: tcStep.order,
              actionType: tcStep.action.type,
              locator: replayStep.locator ?? tcStep.locator,
              target: tcStep.targetDescription,
              expected: tcStep.expectedOutcome,
              actual: errorMsg,
              timestamp: new Date().toISOString(),
            };

            failures.push({
              classification,
              message: `Step ${tcStep.order} failed: ${errorMsg}`,
              stepOrder: tcStep.order,
              locator: replayStep.locator ?? tcStep.locator,
              target: tcStep.targetDescription,
              expected: tcStep.expectedOutcome,
              actual: errorMsg,
              evidence,
            });
          }

          stepEvaluations.push({
            order: tcStep.order,
            status: isPassed ? 'passed' : 'failed',
            actionType: tcStep.action.type,
            target: tcStep.targetDescription,
            locator: replayStep.locator ?? tcStep.locator,
            durationMs: replayStep.durationMs,
            error: replayStep.error,
            failureClassification: classification,
          });
        } else {
          // Step was skipped because previous step failed
          stepEvaluations.push({
            order: tcStep.order,
            status: 'skipped',
            actionType: tcStep.action.type,
            target: tcStep.targetDescription,
            locator: tcStep.locator,
            durationMs: 0,
          });
        }
      }
    } else {
      // No TestCase provided: evaluate raw steps from replayResult
      for (const rStep of replayResult.steps) {
        const isPassed = rStep.status === 'passed';
        let classification: FailureClassification | undefined;

        if (!isPassed) {
          const errorMsg = rStep.error ?? 'Step failed';
          classification = this.classifyFailure(errorMsg, false);
          failureClassificationsSet.add(classification);

          failures.push({
            classification,
            message: `Step ${rStep.order} failed: ${errorMsg}`,
            stepOrder: rStep.order,
            locator: rStep.locator,
            actual: errorMsg,
            evidence: {
              url: liveUrl,
              pageTitle: liveTitle,
              stepOrder: rStep.order,
              locator: rStep.locator,
              actual: errorMsg,
              timestamp: new Date().toISOString(),
            },
          });
        }

        stepEvaluations.push({
          order: rStep.order,
          status: isPassed ? 'passed' : 'failed',
          locator: rStep.locator,
          durationMs: rStep.durationMs,
          error: rStep.error,
          failureClassification: classification,
        });
      }
    }

    // ── 2. Evaluate Assertions ────────────────────────────────────
    for (const aResult of replayResult.assertions) {
      let classification: FailureClassification | undefined;

      if (!aResult.passed) {
        const errorMsg = aResult.error ?? `Assertion failed: ${aResult.assertion.description}`;
        classification = this.classifyFailure(errorMsg, true);
        failureClassificationsSet.add(classification);

        const evidence: FailureEvidence = {
          url: liveUrl,
          pageTitle: liveTitle,
          target: aResult.assertion.target,
          expected: aResult.assertion.expected,
          actual: aResult.actual ?? errorMsg,
          timestamp: new Date().toISOString(),
        };

        failures.push({
          classification,
          message: errorMsg,
          target: aResult.assertion.target,
          expected: aResult.assertion.expected,
          actual: aResult.actual ?? errorMsg,
          evidence,
        });
      }

      assertionEvaluations.push({
        type: aResult.assertion.type,
        description: aResult.assertion.description,
        passed: aResult.passed,
        target: aResult.assertion.target,
        expected: aResult.assertion.expected,
        actual: aResult.actual,
        error: aResult.error,
        failureClassification: classification,
      });
    }

    // ── 3. Top-level error check (e.g. navigation to startUrl failed)
    if (replayResult.error && failures.length === 0 && replayResult.status === 'failed') {
      const classification = this.classifyFailure(replayResult.error, false);
      failureClassificationsSet.add(classification);
      failures.push({
        classification,
        message: replayResult.error,
        evidence: {
          url: liveUrl,
          pageTitle: liveTitle,
          actual: replayResult.error,
          timestamp: new Date().toISOString(),
        },
      });
    }

    // ── 4. Metrics Calculation ────────────────────────────────────
    const totalSteps = stepEvaluations.length;
    const passedSteps = stepEvaluations.filter((s) => s.status === 'passed').length;
    const failedSteps = stepEvaluations.filter((s) => s.status === 'failed').length;
    const skippedSteps = stepEvaluations.filter((s) => s.status === 'skipped').length;

    const totalAssertions = assertionEvaluations.length;
    const passedAssertions = assertionEvaluations.filter((a) => a.passed).length;
    const failedAssertions = assertionEvaluations.filter((a) => !a.passed).length;

    const failureTypes = Array.from(failureClassificationsSet);

    const metrics: EvaluationMetrics = {
      totalSteps,
      passedSteps,
      failedSteps,
      skippedSteps,
      totalAssertions,
      passedAssertions,
      failedAssertions,
      executionDurationMs: replayResult.durationMs,
      failureCount: failures.length,
      failureTypes,
    };

    const overallStatus: 'passed' | 'failed' =
      replayResult.status === 'passed' && failedSteps === 0 && failedAssertions === 0
        ? 'passed'
        : 'failed';

    const evaluationResult: EvaluationResult = {
      evaluationId: crypto.randomUUID(),
      testCaseId: replayResult.testCaseId,
      testCaseName: testCase?.name,
      status: overallStatus,
      failureClassifications: failureTypes,
      failures,
      stepEvaluations,
      assertionEvaluations,
      metrics,
      evaluatedAt: new Date().toISOString(),
      durationMs: Date.now() - startTime,
    };

    // Ensure valid against Zod schema
    const validated = EvaluationResultSchema.parse(evaluationResult);

    log.info(
      {
        event: 'evaluator_complete',
        testCaseId: validated.testCaseId,
        status: validated.status,
        failures: validated.failures.length,
        durationMs: validated.durationMs,
      },
      `Evaluation complete: ${validated.status.toUpperCase()} (${validated.failures.length} failures)`
    );

    return validated;
  }
}
