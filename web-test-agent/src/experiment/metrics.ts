import { ExperimentResult, ExperimentConfiguration, MutationType } from './types';

// ============================================================
// Experiment Metrics – web-test-agent / src/experiment/metrics.ts
// Computes 4 metric groups from ExperimentResult[]:
//   1. Grounding accuracy (grounding-only + full-agent)
//   2. Healing success/precision/duration (full-agent only)
//   3. Locator robustness by mutationType × configuration
//   4. Evaluation reliability: PASS/FAIL/UNKNOWN per configuration
// ============================================================

// ─── Group 1: Grounding Accuracy ─────────────────────────────
export interface GroundingAccuracyMetrics {
  /** Total steps where expectedSelector was available */
  totalScenariosWithExpected: number;
  /** Number where execution succeeded (proxy for top-1 accuracy) */
  top1Successes: number;
  /** top1Successes / totalScenariosWithExpected */
  top1AccuracyRate: number;
  /** Full-agent runs that involved healing (llm_fallback strategy used) */
  llmFallbackCount: number;
  /** llmFallbackCount / total full-agent runs */
  llmFallbackRate: number;
}

// ─── Group 2: Healing Metrics ────────────────────────────────
export interface HealingMetricsGroup {
  /** Runs where healing was attempted */
  attempted: number;
  /** Runs where status === 'healed' */
  healed: number;
  /** Runs where status === 'not_healed' */
  notHealed: number;
  /** Runs where status === 'rejected' */
  rejected: number;
  /**
   * precision = healed / (healed + notHealed)
   * rejected excluded from denominator per spec
   */
  precision: number;
  /** healed / attempted */
  successRate: number;
  /** Average healing duration over healed runs (ms) */
  avgHealingDurationMs: number;
  /** Strategies used and their counts */
  strategyBreakdown: Record<string, number>;
}

// ─── Group 3: Locator Robustness ─────────────────────────────
export interface RobustnessCellKey {
  mutationType: string;         // null shown as 'none'
  configuration: ExperimentConfiguration;
}

export interface RobustnessCell {
  mutationType: string;
  configuration: ExperimentConfiguration;
  totalRuns: number;
  passedRuns: number;
  successRate: number;          // passedRuns / totalRuns
}

// ─── Group 4: Evaluation Reliability ─────────────────────────
export interface EvaluationReliabilityEntry {
  configuration: ExperimentConfiguration;
  pass: number;
  fail: number;
  unknown: number;
  total: number;
  passRate: number;
}

// ─── Top-level Container ──────────────────────────────────────
export interface ExperimentMetrics {
  computedAt: string;           // ISO datetime
  totalResults: number;
  groundingAccuracy: {
    groundingOnly: GroundingAccuracyMetrics;
    fullAgent: GroundingAccuracyMetrics;
  };
  healing: HealingMetricsGroup;
  robustness: RobustnessCell[];
  evaluationReliability: EvaluationReliabilityEntry[];
}

// ─── Computation ─────────────────────────────────────────────
export function computeMetrics(
  results: ExperimentResult[],
  /** scenarios keyed by id for accessing expectedSelectors */
  scenariosById: Map<string, { expectedSelectors?: Record<string, string> }>
): ExperimentMetrics {
  const computedAt = new Date().toISOString();
  const totalResults = results.length;

  // ── Group 1: Grounding Accuracy ──────────────────────────────
  function computeGroundingAccuracy(config: ExperimentConfiguration): GroundingAccuracyMetrics {
    const forConfig = results.filter((r) => r.configuration === config);
    const withExpected = forConfig.filter(
      (r) => scenariosById.get(r.scenarioId)?.expectedSelectors !== undefined
    );
    const top1Successes = withExpected.filter((r) => r.execution.status === 'passed').length;
    const llmFallbackCount = forConfig.filter(
      (r) => r.healing?.strategy === 'llm_fallback'
    ).length;

    const totalScenariosWithExpected = withExpected.length;
    return {
      totalScenariosWithExpected,
      top1Successes,
      top1AccuracyRate:
        totalScenariosWithExpected > 0 ? top1Successes / totalScenariosWithExpected : 0,
      llmFallbackCount,
      llmFallbackRate: forConfig.length > 0 ? llmFallbackCount / forConfig.length : 0,
    };
  }

  // ── Group 2: Healing ─────────────────────────────────────────
  const fullAgentResults = results.filter((r) => r.configuration === 'full-agent');
  const healingResults = fullAgentResults.filter((r) => r.healing !== null);
  const attempted = healingResults.length;
  const healed = healingResults.filter((r) => r.healing?.status === 'healed').length;
  const notHealed = healingResults.filter((r) => r.healing?.status === 'not_healed').length;
  const rejected = healingResults.filter((r) => r.healing?.status === 'rejected').length;
  const precision = healed + notHealed > 0 ? healed / (healed + notHealed) : 0;
  const successRate = attempted > 0 ? healed / attempted : 0;

  const healedRuns = healingResults.filter((r) => r.healing?.status === 'healed');
  const totalHealDuration = healedRuns.reduce((sum, r) => sum + (r.healing?.durationMs ?? 0), 0);
  const avgHealingDurationMs = healedRuns.length > 0 ? totalHealDuration / healedRuns.length : 0;

  const strategyBreakdown: Record<string, number> = {};
  for (const r of healingResults) {
    const strategy = r.healing?.strategy ?? 'unknown';
    if (strategy) {
      strategyBreakdown[strategy] = (strategyBreakdown[strategy] ?? 0) + 1;
    }
  }

  const healing: HealingMetricsGroup = {
    attempted,
    healed,
    notHealed,
    rejected,
    precision: Math.round(precision * 10000) / 10000,
    successRate: Math.round(successRate * 10000) / 10000,
    avgHealingDurationMs: Math.round(avgHealingDurationMs),
    strategyBreakdown,
  };

  // ── Group 3: Robustness ──────────────────────────────────────
  // Group by mutationType × configuration
  const robustnessMap = new Map<string, { passed: number; total: number; mutationType: string; configuration: ExperimentConfiguration }>();
  for (const r of results) {
    const mutationType = r.mutation.type ?? 'none';
    const key = `${mutationType}::${r.configuration}`;
    const existing = robustnessMap.get(key) ?? {
      passed: 0,
      total: 0,
      mutationType,
      configuration: r.configuration,
    };
    existing.total++;
    if (r.execution.status === 'passed') existing.passed++;
    robustnessMap.set(key, existing);
  }

  const robustness: RobustnessCell[] = Array.from(robustnessMap.values()).map((v) => ({
    mutationType: v.mutationType,
    configuration: v.configuration,
    totalRuns: v.total,
    passedRuns: v.passed,
    successRate: v.total > 0 ? Math.round((v.passed / v.total) * 10000) / 10000 : 0,
  }));

  // Sort: mutation type first, then configuration order
  const configOrder: ExperimentConfiguration[] = ['baseline', 'grounding-only', 'full-agent'];
  robustness.sort((a, b) => {
    if (a.mutationType < b.mutationType) return -1;
    if (a.mutationType > b.mutationType) return 1;
    return configOrder.indexOf(a.configuration) - configOrder.indexOf(b.configuration);
  });

  // ── Group 4: Evaluation Reliability ──────────────────────────
  const reliabilityMap = new Map<ExperimentConfiguration, { pass: number; fail: number; unknown: number }>();
  for (const config of configOrder) {
    reliabilityMap.set(config, { pass: 0, fail: 0, unknown: 0 });
  }
  for (const r of results) {
    const entry = reliabilityMap.get(r.configuration)!;
    if (r.evaluation.verdict === 'PASS') entry.pass++;
    else if (r.evaluation.verdict === 'FAIL') entry.fail++;
    else entry.unknown++;
  }

  const evaluationReliability: EvaluationReliabilityEntry[] = configOrder.map((config) => {
    const entry = reliabilityMap.get(config)!;
    const total = entry.pass + entry.fail + entry.unknown;
    return {
      configuration: config,
      pass: entry.pass,
      fail: entry.fail,
      unknown: entry.unknown,
      total,
      passRate: total > 0 ? Math.round((entry.pass / total) * 10000) / 10000 : 0,
    };
  });

  return {
    computedAt,
    totalResults,
    groundingAccuracy: {
      groundingOnly: computeGroundingAccuracy('grounding-only'),
      fullAgent: computeGroundingAccuracy('full-agent'),
    },
    healing,
    robustness,
    evaluationReliability,
  };
}
