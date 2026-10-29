import { ExperimentConfiguration, ExperimentResult } from '../experiment/types';
import {
  MutationBreakage,
  MutationBreakageSchema,
  MutationDifficulty,
  MutationDifficultySchema,
  MutationExpectation,
  MutationKind,
  MutationKindSchema,
  UiMutation,
} from './catalog';

// ============================================================
// Mutation Metrics – web-test-agent / src/mutations/mutation-metrics.ts
// Pure computation of RQ2 metrics over the Phase 4 mutation suite.
//
//  - RECOVERED: the run PASSes in every repeat despite the mutation.
//    Mixed outcomes across repeats are FLAKY, never recovered.
//  - Recovery rate is computed over breaking cases only (expectation
//    != control). Controls must PASS everywhere; a control failure or a
//    healing attempt on a control is a false alarm of the configuration.
//  - UNSAFE HEAL: healing reported "healed" but the run still FAILed –
//    the healed locator pointed at the wrong element.
//  - LLM_ERROR: a run hit an LLM infrastructure error (timeout, 5xx…).
//    Grounding/healing would report it as "not healed", so such cases are
//    excluded from every rate and reported separately.
// ============================================================

export type MutationOutcome = 'recovered' | 'failed' | 'flaky' | 'llm_error' | 'not_run';

export interface MutationRunRecord {
  mutationId: string;
  configuration: ExperimentConfiguration;
  repeat: number;
  verdict: 'PASS' | 'FAIL' | 'UNKNOWN';
  /** Set when verdict is FAIL: step failure vs all steps passed but an assertion failed */
  failureKind: 'step' | 'assertion' | null;
  healingAttempted: boolean;
  healingStatus: string | null;
  healingStrategy: string | null;
  durationMs: number;
  llmCalls: number;
  llmErrors: number;
}

export interface MutationCaseResult {
  mutationId: string;
  kind: MutationKind;
  breakage: MutationBreakage;
  difficulty: MutationDifficulty;
  expectation: MutationExpectation;
  outcome: MutationOutcome;
  healingAttempted: boolean;
  healedRuns: number;
  unsafeHeals: number;
  strategies: string[];
  llmCalls: number;
}

export interface RecoveryBucket {
  total: number;
  recovered: number;
  rate: number;
}

export interface MutationMetrics {
  configuration: ExperimentConfiguration;
  breakingCases: number;
  recovered: number;
  /** recovered / breakingCases */
  recoveryRate: number;
  byKind: Record<MutationKind, RecoveryBucket>;
  byBreakage: Record<MutationBreakage, RecoveryBucket>;
  byDifficulty: Record<MutationDifficulty, RecoveryBucket>;
  controls: { total: number; passed: number; healingAttempted: number };
  /** Runs where healing claimed success but the test still failed */
  unsafeHeals: number;
  flakyCases: number;
  /** Cases excluded because a run hit an LLM infrastructure error */
  llmErrorCases: number;
  llmCalls: number;
  avgDurationMs: number;
  cases: MutationCaseResult[];
}

export function toMutationRecord(
  result: ExperimentResult,
  totalSteps: number,
  repeat: number,
  llm: { calls: number; errors: number } = { calls: 0, errors: 0 }
): MutationRunRecord {
  let failureKind: MutationRunRecord['failureKind'] = null;
  if (result.evaluation.verdict !== 'PASS') {
    failureKind = result.execution.stepsCompleted < totalSteps ? 'step' : 'assertion';
  }
  return {
    mutationId: result.mutation.type ?? 'none',
    configuration: result.configuration,
    repeat,
    verdict: result.evaluation.verdict,
    failureKind,
    healingAttempted: result.healing?.attempted ?? false,
    healingStatus: result.healing?.status ?? null,
    healingStrategy: result.healing?.strategy ?? null,
    durationMs: result.durationMs,
    llmCalls: llm.calls,
    llmErrors: llm.errors,
  };
}

function buckets<K extends string>(keys: readonly K[]): Record<K, RecoveryBucket> {
  const out = {} as Record<K, RecoveryBucket>;
  for (const k of keys) out[k] = { total: 0, recovered: 0, rate: 0 };
  return out;
}

function finalize<K extends string>(b: Record<K, RecoveryBucket>): void {
  for (const v of Object.values(b) as RecoveryBucket[]) v.rate = v.total > 0 ? v.recovered / v.total : 0;
}

export function computeMutationMetrics(
  records: MutationRunRecord[],
  mutations: readonly UiMutation[],
  configuration: ExperimentConfiguration
): MutationMetrics {
  const own = records.filter((r) => r.configuration === configuration);
  const byKind = buckets(MutationKindSchema.options);
  const byBreakage = buckets(MutationBreakageSchema.options);
  const byDifficulty = buckets(MutationDifficultySchema.options);
  const controls = { total: 0, passed: 0, healingAttempted: 0 };
  const cases: MutationCaseResult[] = [];
  let unsafeHeals = 0;
  let flakyCases = 0;
  let llmErrorCases = 0;

  for (const m of mutations) {
    const runs = own.filter((r) => r.mutationId === m.id);
    const passes = runs.filter((r) => r.verdict === 'PASS').length;
    const outcome: MutationOutcome =
      runs.length === 0
        ? 'not_run'
        : runs.some((r) => r.llmErrors > 0)
          ? 'llm_error'
          : passes === runs.length
            ? 'recovered'
            : passes === 0
              ? 'failed'
              : 'flaky';
    const healed = runs.filter((r) => r.healingStatus === 'healed');
    const unsafe = healed.filter((r) => r.verdict !== 'PASS').length;
    unsafeHeals += unsafe;
    if (outcome === 'flaky') flakyCases++;
    if (outcome === 'llm_error') llmErrorCases++;

    cases.push({
      mutationId: m.id,
      kind: m.kind,
      breakage: m.breakage,
      difficulty: m.difficulty,
      expectation: m.expectation,
      outcome,
      healingAttempted: runs.some((r) => r.healingAttempted),
      healedRuns: healed.length,
      unsafeHeals: unsafe,
      strategies: [...new Set(runs.map((r) => r.healingStrategy).filter((s): s is string => !!s))],
      llmCalls: runs.reduce((s, r) => s + r.llmCalls, 0),
    });

    if (outcome === 'not_run' || outcome === 'llm_error') continue;
    if (m.expectation === 'control') {
      controls.total++;
      if (outcome === 'recovered') controls.passed++;
      if (runs.some((r) => r.healingAttempted)) controls.healingAttempted++;
      continue;
    }
    const hit = outcome === 'recovered' ? 1 : 0;
    for (const b of [byKind[m.kind], byBreakage[m.breakage], byDifficulty[m.difficulty]]) {
      b.total++;
      b.recovered += hit;
    }
  }

  finalize(byKind);
  finalize(byBreakage);
  finalize(byDifficulty);

  const breaking = cases.filter(
    (c) => c.expectation !== 'control' && c.outcome !== 'not_run' && c.outcome !== 'llm_error'
  );
  const recovered = breaking.filter((c) => c.outcome === 'recovered').length;

  return {
    configuration,
    breakingCases: breaking.length,
    recovered,
    recoveryRate: breaking.length > 0 ? recovered / breaking.length : 0,
    byKind,
    byBreakage,
    byDifficulty,
    controls,
    unsafeHeals,
    flakyCases,
    llmErrorCases,
    llmCalls: own.reduce((s, r) => s + r.llmCalls, 0),
    avgDurationMs: own.length > 0 ? Math.round(own.reduce((s, r) => s + r.durationMs, 0) / own.length) : 0,
    cases,
  };
}
