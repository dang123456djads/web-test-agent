import { z } from 'zod';

// ============================================================
// Report v2 model – web-test-agent / src/report-v2/model.ts
// Versioned JSON schema of a dashboard run report that explains itself:
// run header, per-test verdict with a plain-Vietnamese reason and the
// evidence behind it, per-step table, assertion table, healing events,
// safety events, LLM usage, a reproduce command and next-step hints.
// Written next to the v1 report (reports/run-<id>.{json,html}), which
// stays as it was.
// ============================================================

export const REPORT_V2_SCHEMA_VERSION = 'report-v2.0';

export const VerdictSchema = z.enum(['PASS', 'FAIL', 'UNKNOWN']);
export type Verdict = z.infer<typeof VerdictSchema>;

export const ConsoleErrorSchema = z.object({ text: z.string(), at: z.string() });
export const FailedRequestSchema = z.object({
  method: z.string(),
  url: z.string(),
  /** HTTP status, or null when the request never got a response */
  status: z.number().int().nullable(),
  /** Network error text (requestfailed) or "HTTP <status>" */
  failure: z.string(),
  at: z.string(),
});

export const StepEvidenceSchema = z.object({
  /** Path relative to the report folder (reports/<runId>/), forward slashes */
  screenshot: z.string().nullable(),
  /** Why no screenshot was kept (switch off, size cap, capture error) */
  screenshotSkipped: z.string().nullable(),
  domSnippet: z.string().nullable(),
  consoleErrors: z.array(ConsoleErrorSchema),
  failedRequests: z.array(FailedRequestSchema),
});
export type StepEvidence = z.infer<typeof StepEvidenceSchema>;

export const StepOutcomeSchema = z.enum(['passed', 'failed', 'blocked', 'not_run']);
export type StepOutcome = z.infer<typeof StepOutcomeSchema>;

export const StepV2Schema = z.object({
  order: z.number().int().positive(),
  action: z.string(),
  target: z.string(),
  locator: z.string().nullable(),
  value: z.string().nullable(),
  outcome: StepOutcomeSchema,
  startedAt: z.string().nullable(),
  durationMs: z.number().nonnegative(),
  urlBefore: z.string().nullable(),
  urlAfter: z.string().nullable(),
  error: z.string().nullable(),
  healed: z.boolean(),
  evidence: StepEvidenceSchema.nullable(),
});
export type StepV2 = z.infer<typeof StepV2Schema>;

export const AssertionV2Schema = z.object({
  type: z.string(),
  description: z.string(),
  target: z.string().nullable(),
  expected: z.string().nullable(),
  actual: z.string().nullable(),
  passed: z.boolean(),
  error: z.string().nullable(),
});
export type AssertionV2 = z.infer<typeof AssertionV2Schema>;

export const HealingCandidateSchema = z.object({
  locator: z.string(),
  strategy: z.string(),
  score: z.number(),
  /** Other locators that found this same element (candidates are distinct elements) */
  alsoMatchedBy: z.array(z.string()).optional(),
});
export type HealingCandidate = z.infer<typeof HealingCandidateSchema>;

export const HealingEventSchema = z.object({
  stepOrder: z.number().int().positive(),
  oldLocator: z.string(),
  newLocator: z.string().nullable(),
  strategy: z.string().nullable(),
  confidence: z.number().nullable(),
  /** Best three distinct ELEMENTS the engine ranked, highest score first (one locator each) */
  topCandidates: z.array(HealingCandidateSchema).max(3),
  /** How many different elements matched at all (absent in reports made before this field) */
  distinctElements: z.number().int().nonnegative().optional(),
  accepted: z.boolean(),
  /** Plain Vietnamese: why the new locator was accepted or rejected */
  reason: z.string(),
  usedLlm: z.boolean(),
});
export type HealingEvent = z.infer<typeof HealingEventSchema>;

export const TestV2Schema = z.object({
  testCaseId: z.string(),
  name: z.string(),
  verdict: VerdictSchema,
  /** Plain Vietnamese sentence explaining the verdict */
  reason: z.string(),
  failureKind: z.string().nullable(),
  startUrl: z.string(),
  durationMs: z.number().nonnegative(),
  steps: z.array(StepV2Schema),
  assertions: z.array(AssertionV2Schema),
  healing: z.array(HealingEventSchema),
  /** Screenshot after the last step that ran (relative path) */
  finalScreenshot: z.string().nullable(),
  /** Plain Vietnamese hints, only for FAIL / UNKNOWN */
  nextSteps: z.array(z.string()),
});
export type TestV2 = z.infer<typeof TestV2Schema>;

export const SafetyEventSchema = z.object({
  kind: z.string(),
  /** Which rule refused it: risk category, origin allowlist, read-only network, budget… */
  rule: z.string(),
  detail: z.string(),
  /** Plain Vietnamese */
  reason: z.string(),
  at: z.string(),
});
export type SafetyEvent = z.infer<typeof SafetyEventSchema>;

export const LlmUsageSchema = z.object({
  calls: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  totalTokens: z.number().int().nonnegative(),
  requestedModels: z.array(z.string()),
  servedModels: z.array(z.string()),
});
export type LlmUsage = z.infer<typeof LlmUsageSchema>;

export const ReportV2Schema = z.object({
  schemaVersion: z.literal(REPORT_V2_SCHEMA_VERSION),
  header: z.object({
    runId: z.string(),
    reportId: z.string(),
    command: z.string(),
    /** Where the tests came from */
    source: z.enum(['library', 'ai-generated', 'heuristic-generated']),
    mode: z.string(),
    url: z.string(),
    startedAt: z.string(),
    finishedAt: z.string(),
    durationMs: z.number().nonnegative(),
    commitHash: z.string().nullable(),
    browserVersion: z.string().nullable(),
  }),
  summary: z.object({
    total: z.number().int().nonnegative(),
    passed: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    unknown: z.number().int().nonnegative(),
    passRate: z.number().min(0).max(100),
    durationMs: z.number().nonnegative(),
    healingCount: z.number().int().nonnegative(),
    healedAccepted: z.number().int().nonnegative(),
    blockedActions: z.number().int().nonnegative(),
  }),
  tests: z.array(TestV2Schema),
  safety: z.object({
    events: z.array(SafetyEventSchema),
    halted: z.boolean(),
    haltReason: z.string().nullable(),
    usage: z.object({ actions: z.number(), llmCalls: z.number(), elapsedMs: z.number() }),
    limits: z.object({ maxActions: z.number(), maxLlmCalls: z.number(), maxDurationMs: z.number() }),
    readOnlyNetwork: z.boolean(),
  }),
  llm: LlmUsageSchema,
  reproduce: z.object({ command: z.string(), note: z.string() }),
  /** Report files, relative to the report folder */
  files: z.object({ json: z.string(), html: z.string(), junit: z.string(), legacyHtml: z.string().nullable() }),
});
export type ReportV2 = z.infer<typeof ReportV2Schema>;
