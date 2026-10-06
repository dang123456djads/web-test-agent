import { z } from 'zod';
import { ExecutionResult } from '../models/schemas';
import { FailureClassification, FailureClassificationSchema } from '../evaluator/types';
import { HealingStatus, HealingStatusSchema, HealingStrategy, HealingStrategySchema } from '../healing/types';
import { TestCase, TestCaseSchema } from '../generator/types';

// ============================================================
// Experiment Types – web-test-agent / src/experiment/types.ts
// Data contracts and Zod schemas for M10 Experiment Harness.
// ============================================================

export const ExperimentConfigurationSchema = z.enum([
  'baseline',
  'grounding-only',
  'full-agent',
]);
export type ExperimentConfiguration = z.infer<typeof ExperimentConfigurationSchema>;

export const MutationTypeSchema = z.enum([
  'id',
  'class',
  'aria-label',
  'placeholder',
  'text',
]).nullable();
export type MutationType = z.infer<typeof MutationTypeSchema>;

// ─── Scenario Schema (Lightweight Wrapper around TestCase) ──
export const ExperimentScenarioSchema = z.object({
  id: z.string(),
  category: z.string(),
  mutation: MutationTypeSchema,
  mutationTarget: z.string().optional(),
  expectedSelectors: z.record(z.string(), z.string()).optional(), // key is step order as string
  testCase: TestCaseSchema,
});
export type ExperimentScenario = z.infer<typeof ExperimentScenarioSchema>;

// ─── Experiment Result Schema ────────────────────────────────
export const ExperimentResultSchema = z.object({
  experimentId: z.string().uuid(),
  scenarioId: z.string(),
  configuration: ExperimentConfigurationSchema,
  startedAt: z.number().int().positive(),
  durationMs: z.number().nonnegative(),
  execution: z.object({
    status: z.enum(['passed', 'failed', 'skipped', 'error']),
    failureClassifications: z.array(FailureClassificationSchema),
    stepsCompleted: z.number().int().nonnegative(),
    totalSteps: z.number().int().nonnegative(),
  }),
  evaluation: z.object({
    verdict: z.enum(['PASS', 'FAIL', 'UNKNOWN']),
    confidence: z.number().min(0).max(1),
    evidenceCount: z.number().int().nonnegative(),
  }),
  healing: z
    .object({
      attempted: z.boolean(),
      status: HealingStatusSchema.nullable(),
      strategy: HealingStrategySchema.nullable(),
      originalLocator: z.string().nullable(),
      healedLocator: z.string().nullable(),
      durationMs: z.number().nonnegative().nullable(),
    })
    .nullable(),
  mutation: z.object({
    applied: z.boolean(),
    type: MutationTypeSchema,
  }),
});
export type ExperimentResult = z.infer<typeof ExperimentResultSchema>;
