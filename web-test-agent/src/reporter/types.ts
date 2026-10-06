import { z } from 'zod';
import {
  FailureClassificationSchema,
  FailureClassification,
  FailureDetailSchema,
  FailureDetail,
  FlakinessClassificationSchema,
  FlakinessClassification,
  EvaluationResult,
  FlakinessReport,
} from '../evaluator/types';

// ============================================================
// Reporter Types – web-test-agent / src/reporter/types.ts
// Data contracts and Zod schemas for M8 Test Reporter.
// ============================================================

// ─── Test Report Entry ───────────────────────────────────────
export const TestReportEntrySchema = z.object({
  testCaseId: z.string(),
  name: z.string(),
  status: z.enum(['passed', 'failed', 'skipped']),
  durationMs: z.number().nonnegative(),
  stepsExecuted: z.number().int().nonnegative(),
  assertionsEvaluated: z.number().int().nonnegative(),
  failureClassifications: z.array(FailureClassificationSchema),
  flakinessClassification: FlakinessClassificationSchema.optional(),
  passRate: z.number().min(0).max(100).optional(),
  failures: z.array(FailureDetailSchema).optional(),
});
export type TestReportEntry = z.infer<typeof TestReportEntrySchema>;

// ─── Failure Report Entry ────────────────────────────────────
export const FailureReportEntrySchema = z.object({
  testCaseId: z.string(),
  testCaseName: z.string(),
  stepOrder: z.number().int().positive().optional(),
  classification: FailureClassificationSchema,
  message: z.string(),
  locator: z.string().optional(),
  target: z.string().optional(),
  expected: z.string().optional(),
  actual: z.string().optional(),
});
export type FailureReportEntry = z.infer<typeof FailureReportEntrySchema>;

// ─── Flakiness Report Entry ──────────────────────────────────
export const FlakinessReportEntrySchema = z.object({
  testCaseId: z.string(),
  testCaseName: z.string(),
  classification: FlakinessClassificationSchema,
  totalRuns: z.number().int().nonnegative(),
  passedRuns: z.number().int().nonnegative(),
  failedRuns: z.number().int().nonnegative(),
  passRate: z.number().min(0).max(100),
  failRate: z.number().min(0).max(100),
  failureDistribution: z.record(z.string(), z.number().int().nonnegative()),
});
export type FlakinessReportEntry = z.infer<typeof FlakinessReportEntrySchema>;

// ─── Report Summary ──────────────────────────────────────────
export const ReportSummarySchema = z.object({
  total: z.number().int().nonnegative(),
  passed: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  passRate: z.number().min(0).max(100),
  failureRate: z.number().min(0).max(100),
  flakyCount: z.number().int().nonnegative(),
});
export type ReportSummary = z.infer<typeof ReportSummarySchema>;

// ─── Report Metrics ──────────────────────────────────────────
export const ReportMetricsSchema = z.object({
  totalTests: z.number().int().nonnegative(),
  passedTests: z.number().int().nonnegative(),
  failedTests: z.number().int().nonnegative(),
  skippedTests: z.number().int().nonnegative(),
  passRate: z.number().min(0).max(100),
  failureRate: z.number().min(0).max(100),
  flakyTests: z.number().int().nonnegative(),
  totalDurationMs: z.number().nonnegative(),
  averageDurationMs: z.number().nonnegative(),
  totalSteps: z.number().int().nonnegative(),
  totalAssertions: z.number().int().nonnegative(),
  failureDistribution: z.record(z.string(), z.number().int().nonnegative()),
  flakinessDistribution: z.record(z.string(), z.number().int().nonnegative()),
});
export type ReportMetrics = z.infer<typeof ReportMetricsSchema>;

// ─── Healing Summary ──────────────────────────────────────────
export const HealingSummarySchema = z.object({
  healingAttempts: z.number().int().nonnegative(),
  healingSuccesses: z.number().int().nonnegative(),
  healingFailures: z.number().int().nonnegative(),
  healingRate: z.number().min(0).max(100),
});
export type HealingSummary = z.infer<typeof HealingSummarySchema>;

// ─── Central Report Model ────────────────────────────────────
export const ReportSchema = z.object({
  reportId: z.string().uuid(),
  projectName: z.string(),
  startedAt: z.string().datetime(),
  finishedAt: z.string().datetime(),
  durationMs: z.number().nonnegative(),
  summary: ReportSummarySchema,
  testResults: z.array(TestReportEntrySchema),
  failures: z.array(FailureReportEntrySchema),
  flakiness: z.array(FlakinessReportEntrySchema),
  metrics: ReportMetricsSchema,
  healingSummary: HealingSummarySchema.optional().default({
    healingAttempts: 0,
    healingSuccesses: 0,
    healingFailures: 0,
    healingRate: 0,
  }),
  healingAttempts: z.array(z.any()).optional().default([]),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type Report = z.infer<typeof ReportSchema>;

// ─── Skipped Test Specification ──────────────────────────────
export interface SkippedTestCase {
  testCaseId: string;
  name: string;
  reason?: string;
  durationMs?: number;
}

// ─── Builder & Reporter Inputs ───────────────────────────────
export interface ReportBuilderInput {
  evaluationResults?: EvaluationResult[];
  flakinessReports?: FlakinessReport[];
  skippedTests?: SkippedTestCase[];
  projectName?: string;
  reportId?: string;
  startedAt?: string;
  finishedAt?: string;
  healingAttempts?: any[];
  healingSummary?: HealingSummary;
  metadata?: Record<string, unknown>;
}

export interface ReporterOptions {
  outputDir?: string;
  projectName?: string;
}
