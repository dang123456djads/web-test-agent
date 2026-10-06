import { z } from 'zod';
import { TestReplayResult, TestCase } from '../generator/types';

// ============================================================
// Evaluator Types – web-test-agent / src/evaluator/types.ts
// Data contracts and Zod schemas for M7 Test Evaluator &
// Flakiness Engine.
// ============================================================

// ─── Failure Classification ──────────────────────────────────
export const FailureClassificationSchema = z.enum([
  'assertion_failure',
  'locator_failure',
  'navigation_failure',
  'timeout',
  'execution_error',
  'grounding_failure',
  'unexpected_state',
  'unknown',
]);
export type FailureClassification = z.infer<typeof FailureClassificationSchema>;

// ─── Failure Evidence ────────────────────────────────────────
export const FailureEvidenceSchema = z.object({
  url: z.string().optional(),
  pageTitle: z.string().optional(),
  stepOrder: z.number().int().positive().optional(),
  actionType: z.string().optional(),
  locator: z.string().optional(),
  target: z.string().optional(),
  expected: z.string().optional(),
  actual: z.string().optional(),
  screenshotPath: z.string().optional(),
  consoleErrors: z.array(z.string()).optional(),
  timestamp: z.string().datetime().optional(),
});
export type FailureEvidence = z.infer<typeof FailureEvidenceSchema>;

// ─── Failure Detail ──────────────────────────────────────────
export const FailureDetailSchema = z.object({
  classification: FailureClassificationSchema,
  message: z.string(),
  stepOrder: z.number().int().positive().optional(),
  locator: z.string().optional(),
  target: z.string().optional(),
  expected: z.string().optional(),
  actual: z.string().optional(),
  evidence: FailureEvidenceSchema.optional(),
});
export type FailureDetail = z.infer<typeof FailureDetailSchema>;

// ─── Step Evaluation ─────────────────────────────────────────
export const StepEvaluationSchema = z.object({
  order: z.number().int().positive(),
  status: z.enum(['passed', 'failed', 'skipped']),
  actionType: z.string().optional(),
  target: z.string().optional(),
  locator: z.string().optional(),
  durationMs: z.number().nonnegative(),
  error: z.string().optional(),
  failureClassification: FailureClassificationSchema.optional(),
});
export type StepEvaluation = z.infer<typeof StepEvaluationSchema>;

// ─── Assertion Evaluation ────────────────────────────────────
export const AssertionEvaluationSchema = z.object({
  type: z.string(),
  description: z.string(),
  passed: z.boolean(),
  target: z.string().optional(),
  expected: z.string().optional(),
  actual: z.string().optional(),
  error: z.string().optional(),
  failureClassification: FailureClassificationSchema.optional(),
});
export type AssertionEvaluation = z.infer<typeof AssertionEvaluationSchema>;

// ─── Evaluation Metrics ──────────────────────────────────────
export const EvaluationMetricsSchema = z.object({
  totalSteps: z.number().int().nonnegative(),
  passedSteps: z.number().int().nonnegative(),
  failedSteps: z.number().int().nonnegative(),
  skippedSteps: z.number().int().nonnegative(),
  totalAssertions: z.number().int().nonnegative(),
  passedAssertions: z.number().int().nonnegative(),
  failedAssertions: z.number().int().nonnegative(),
  executionDurationMs: z.number().nonnegative(),
  failureCount: z.number().int().nonnegative(),
  failureTypes: z.array(FailureClassificationSchema),
});
export type EvaluationMetrics = z.infer<typeof EvaluationMetricsSchema>;

// ─── Evaluation Result ───────────────────────────────────────
export const EvaluationResultSchema = z.object({
  evaluationId: z.string().uuid(),
  testCaseId: z.string(),
  testCaseName: z.string().optional(),
  status: z.enum(['passed', 'failed']),
  failureClassifications: z.array(FailureClassificationSchema),
  failures: z.array(FailureDetailSchema),
  stepEvaluations: z.array(StepEvaluationSchema),
  assertionEvaluations: z.array(AssertionEvaluationSchema),
  metrics: EvaluationMetricsSchema,
  evaluatedAt: z.string().datetime(),
  durationMs: z.number().nonnegative(),
});
export type EvaluationResult = z.infer<typeof EvaluationResultSchema>;

// ─── Flakiness Classification ────────────────────────────────
export const FlakinessClassificationSchema = z.enum([
  'stable_pass',
  'stable_fail',
  'flaky',
  'inconclusive',
]);
export type FlakinessClassification = z.infer<typeof FlakinessClassificationSchema>;

// ─── Flakiness Run Result ────────────────────────────────────
export const FlakinessRunResultSchema = z.object({
  runIndex: z.number().int().positive(),
  status: z.enum(['passed', 'failed']),
  durationMs: z.number().nonnegative(),
  failedStepOrder: z.number().int().positive().optional(),
  failedAssertion: z.string().optional(),
  failureClassification: FailureClassificationSchema.optional(),
  errorMessage: z.string().optional(),
  evidence: FailureEvidenceSchema.optional(),
});
export type FlakinessRunResult = z.infer<typeof FlakinessRunResultSchema>;

// ─── Flakiness Metrics ───────────────────────────────────────
export const FlakinessMetricsSchema = z.object({
  runCount: z.number().int().nonnegative(),
  passedRuns: z.number().int().nonnegative(),
  failedRuns: z.number().int().nonnegative(),
  passRate: z.number().min(0).max(1),
  failRate: z.number().min(0).max(1),
  flakyRate: z.number().min(0).max(1),
  averageDurationMs: z.number().nonnegative(),
  minDurationMs: z.number().nonnegative(),
  maxDurationMs: z.number().nonnegative(),
  durationVariance: z.number().nonnegative(),
  classification: FlakinessClassificationSchema,
  failureDistribution: z.record(z.string(), z.number().int().nonnegative()),
});
export type FlakinessMetrics = z.infer<typeof FlakinessMetricsSchema>;

// ─── Flakiness Report ────────────────────────────────────────
export const FlakinessReportSchema = z.object({
  id: z.string().uuid(),
  testCaseId: z.string(),
  testCaseName: z.string().optional(),
  classification: FlakinessClassificationSchema,
  metrics: FlakinessMetricsSchema,
  runs: z.array(FlakinessRunResultSchema),
  createdAt: z.string().datetime(),
  totalDurationMs: z.number().nonnegative(),
});
export type FlakinessReport = z.infer<typeof FlakinessReportSchema>;

// ─── Evaluator & Flakiness Engine Options ────────────────────
export interface EvaluatorOptions {
  includeEvidence?: boolean;
}

export interface FlakinessOptions {
  runCount?: number;
  timeoutMs?: number;
  stepDelayMs?: number;
  cleanPageBeforeRun?: (page: any) => Promise<void>;
}
