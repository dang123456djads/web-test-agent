import { z } from 'zod';
import { TestAction, TestActionSchema } from '../models/schemas';

// ============================================================
// Healing Types – web-test-agent / src/healing/types.ts
// Data contracts and Zod schemas for M9 Self-Healing Engine.
// ============================================================

// ─── Healing Strategy Enum ───────────────────────────────────
export const HealingStrategySchema = z.enum([
  'memory',
  'semantic_grounding',
  'attribute_match',
  'text_match',
  'role_match',
  'llm_fallback',
]);
export type HealingStrategy = z.infer<typeof HealingStrategySchema>;

// ─── Healing Status Enum ─────────────────────────────────────
export const HealingStatusSchema = z.enum([
  'healed',
  'not_healed',
  'rejected',
]);
export type HealingStatus = z.infer<typeof HealingStatusSchema>;

// ─── Validation Result ───────────────────────────────────────
export const ValidationResultSchema = z.object({
  matchingElementCount: z.number().int().nonnegative(),
  isValid: z.boolean(),
  isUnique: z.boolean(),
  error: z.string().optional(),
});
export type ValidationResult = z.infer<typeof ValidationResultSchema>;

// ─── Healing Candidate ───────────────────────────────────────
export const HealingCandidateSchema = z.object({
  locator: z.string(),
  strategy: HealingStrategySchema,
  score: z.number().min(0).max(1),
  confidence: z.number().min(0).max(1),
  evidence: z.array(z.string()),
  validationResult: ValidationResultSchema.optional(),
});
export type HealingCandidate = z.infer<typeof HealingCandidateSchema>;

// ─── Healing Request ─────────────────────────────────────────
export const HealingRequestSchema = z.object({
  testCaseId: z.string().optional(),
  actionId: z.string().optional(),
  action: TestActionSchema,
  failedLocator: z.string(),
  targetDescription: z.string(),
  previousError: z.string().optional(),
  url: z.string().optional(),
});
export type HealingRequest = z.infer<typeof HealingRequestSchema>;

// ─── Healing Result ──────────────────────────────────────────
export const HealingResultSchema = z.object({
  status: HealingStatusSchema,
  originalLocator: z.string(),
  healedLocator: z.string().optional(),
  strategy: HealingStrategySchema.optional(),
  confidence: z.number().min(0).max(1),
  attempts: z.number().int().positive(),
  durationMs: z.number().nonnegative(),
  reason: z.string().optional(),
  candidates: z.array(HealingCandidateSchema),
});
export type HealingResult = z.infer<typeof HealingResultSchema>;

// ─── Healing Attempt History Entry ───────────────────────────
export const HealingAttemptSchema = z.object({
  id: z.string().uuid(),
  testCaseId: z.string().optional(),
  actionId: z.string().optional(),
  originalLocator: z.string(),
  healedLocator: z.string().optional(),
  strategy: HealingStrategySchema.optional(),
  confidence: z.number().min(0).max(1),
  candidateCount: z.number().int().nonnegative(),
  memoryHit: z.boolean(),
  success: z.boolean(),
  durationMs: z.number().nonnegative(),
  timestamp: z.string().datetime(),
  reason: z.string().optional(),
});
export type HealingAttempt = z.infer<typeof HealingAttemptSchema>;

// ─── Healing Metrics ─────────────────────────────────────────
export const HealingMetricsSchema = z.object({
  totalActions: z.number().int().nonnegative(),
  brokenLocators: z.number().int().nonnegative(),
  healingAttempts: z.number().int().nonnegative(),
  successfulHealings: z.number().int().nonnegative(),
  failedHealings: z.number().int().nonnegative(),
  healingSuccessRate: z.number().min(0).max(100),
  averageHealingTimeMs: z.number().nonnegative(),
  memoryHits: z.number().int().nonnegative(),
  heuristicSuccesses: z.number().int().nonnegative(),
  llmFallbackCount: z.number().int().nonnegative(),
  ambiguousRejections: z.number().int().nonnegative(),
});
export type HealingMetrics = z.infer<typeof HealingMetricsSchema>;

// ─── Self-Healing Engine Config ──────────────────────────────
export interface SelfHealingConfig {
  confidenceThreshold?: number; // default: 0.75
  ambiguityThreshold?: number;  // default: 0.15
  maxHealingAttempts?: number;  // default: 1
  enableMemory?: boolean;       // default: true
  enableSemantic?: boolean;     // default: true
  enableLlmFallback?: boolean;  // default: true
  uniqueBonus?: number;         // default: 0.1, added to a candidate matching exactly one element
  matchWeight?: number;         // default: 0.7, description match in the ranking score
  stabilityWeight?: number;     // default: 0.3, strategy stability in the ranking score
}
