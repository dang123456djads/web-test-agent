import { ExperimentConfiguration } from '../experiment/types';
import {
  DefectCategory,
  DefectCategorySchema,
  DefectTrigger,
  DefectTriggerSchema,
  SeededDefect,
} from './catalog';

// ============================================================
// Defect Metrics – web-test-agent / src/defects/defect-metrics.ts
// Pure computation of RQ3 metrics from a scenario × defect matrix.
//
// Kill semantics (mutation-testing style):
//  - A scenario is VALID if it passes on the clean build in every repeat.
//    Scenarios failing on the clean build are false alarms and are
//    excluded from kill counting (they would "detect" every defect).
//  - A valid scenario KILLS a defect if it fails under that defect in
//    every repeat. Mixed outcomes across repeats are FLAKY, not kills.
//  - A defect is DETECTED if at least one valid scenario kills it.
// ============================================================

export type FailureKind = 'step' | 'assertion';

export interface DefectRunRecord {
  scenarioId: string;
  /** null = clean build */
  defectId: string | null;
  configuration: ExperimentConfiguration;
  repeat: number;
  verdict: 'PASS' | 'FAIL' | 'UNKNOWN';
  /** Set when verdict is FAIL: did a step fail, or did all steps pass and an assertion fail? */
  failureKind: FailureKind | null;
  healingAttempted: boolean;
  durationMs: number;
  llmCalls: number;
  llmErrors: number;
}

/** llm_error: a run hit an LLM infrastructure error; excluded from kill counting */
export type KillCell = 'killed' | 'survived' | 'flaky' | 'invalid_scenario' | 'llm_error' | 'not_run';

export interface ScenarioValidity {
  scenarioId: string;
  cleanRuns: number;
  cleanPasses: number;
  valid: boolean;
  /** Passed in some clean repeats but not all */
  flaky: boolean;
  /** Number of defects this scenario kills */
  kills: number;
}

export interface DefectOutcome {
  defectId: string;
  category: DefectCategory;
  trigger: DefectTrigger;
  detected: boolean;
  killedBy: string[];
  /** How the killing runs failed – step failures are where self-healing may mask a defect */
  killKinds: Record<FailureKind, number>;
}

export interface RateBucket {
  total: number;
  detected: number;
  rate: number;
}

export interface DefectMetrics {
  configuration: ExperimentConfiguration;
  totalDefects: number;
  detectedDefects: number;
  /** detectedDefects / totalDefects (Defect Detection Rate) */
  detectionRate: number;
  byCategory: Record<DefectCategory, RateBucket>;
  byTrigger: Record<DefectTrigger, RateBucket>;
  totalScenarios: number;
  validScenarios: number;
  /** Scenarios failing on the clean build / totalScenarios */
  falseAlarmRate: number;
  flakyCells: number;
  llmErrorCells: number;
  scenarios: ScenarioValidity[];
  defects: DefectOutcome[];
  /** matrix[defectId][scenarioId] */
  matrix: Record<string, Record<string, KillCell>>;
}

function emptyBuckets<K extends string>(keys: readonly K[]): Record<K, RateBucket> {
  const out = {} as Record<K, RateBucket>;
  for (const k of keys) out[k] = { total: 0, detected: 0, rate: 0 };
  return out;
}

function finalizeRates<K extends string>(buckets: Record<K, RateBucket>): void {
  for (const b of Object.values(buckets) as RateBucket[]) {
    b.rate = b.total > 0 ? b.detected / b.total : 0;
  }
}

export function computeDefectMetrics(
  records: DefectRunRecord[],
  defects: readonly SeededDefect[],
  scenarioIds: string[],
  configuration: ExperimentConfiguration
): DefectMetrics {
  const own = records.filter((r) => r.configuration === configuration);
  const runsOf = (scenarioId: string, defectId: string | null) =>
    own.filter((r) => r.scenarioId === scenarioId && r.defectId === defectId);

  // 1. Scenario validity on the clean build
  const validity = new Map<string, ScenarioValidity>();
  for (const scenarioId of scenarioIds) {
    const clean = runsOf(scenarioId, null);
    const passes = clean.filter((r) => r.verdict === 'PASS').length;
    validity.set(scenarioId, {
      scenarioId,
      cleanRuns: clean.length,
      cleanPasses: passes,
      valid: clean.length > 0 && passes === clean.length,
      flaky: passes > 0 && passes < clean.length,
      kills: 0,
    });
  }

  // 2. Kill matrix
  const matrix: Record<string, Record<string, KillCell>> = {};
  const outcomes: DefectOutcome[] = [];
  let flakyCells = 0;
  let llmErrorCells = 0;

  for (const defect of defects) {
    matrix[defect.id] = {};
    const outcome: DefectOutcome = {
      defectId: defect.id,
      category: defect.category,
      trigger: defect.trigger,
      detected: false,
      killedBy: [],
      killKinds: { step: 0, assertion: 0 },
    };

    for (const scenarioId of scenarioIds) {
      const v = validity.get(scenarioId)!;
      const runs = runsOf(scenarioId, defect.id);
      let cell: KillCell;
      if (runs.length === 0) {
        cell = 'not_run';
      } else if (!v.valid) {
        cell = 'invalid_scenario';
      } else if (runs.some((r) => r.llmErrors > 0)) {
        cell = 'llm_error';
        llmErrorCells++;
      } else {
        const fails = runs.filter((r) => r.verdict !== 'PASS');
        if (fails.length === runs.length) {
          cell = 'killed';
          outcome.killedBy.push(scenarioId);
          v.kills++;
          for (const f of fails) {
            if (f.failureKind) outcome.killKinds[f.failureKind]++;
          }
        } else if (fails.length === 0) {
          cell = 'survived';
        } else {
          cell = 'flaky';
          flakyCells++;
        }
      }
      matrix[defect.id][scenarioId] = cell;
    }

    outcome.detected = outcome.killedBy.length > 0;
    outcomes.push(outcome);
  }

  // 3. Aggregates
  const byCategory = emptyBuckets(DefectCategorySchema.options);
  const byTrigger = emptyBuckets(DefectTriggerSchema.options);
  for (const o of outcomes) {
    byCategory[o.category].total++;
    byTrigger[o.trigger].total++;
    if (o.detected) {
      byCategory[o.category].detected++;
      byTrigger[o.trigger].detected++;
    }
  }
  finalizeRates(byCategory);
  finalizeRates(byTrigger);

  const scenarios = scenarioIds.map((id) => validity.get(id)!);
  const validScenarios = scenarios.filter((s) => s.valid).length;
  const detectedDefects = outcomes.filter((o) => o.detected).length;

  return {
    configuration,
    totalDefects: defects.length,
    detectedDefects,
    detectionRate: defects.length > 0 ? detectedDefects / defects.length : 0,
    byCategory,
    byTrigger,
    totalScenarios: scenarioIds.length,
    validScenarios,
    falseAlarmRate: scenarioIds.length > 0 ? (scenarioIds.length - validScenarios) / scenarioIds.length : 0,
    flakyCells,
    llmErrorCells,
    scenarios,
    defects: outcomes,
    matrix,
  };
}
