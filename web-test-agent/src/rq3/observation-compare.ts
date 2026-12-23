// ============================================================
// Decision rule of plan addendum v1.8 – web-test-agent / src/rq3/observation-compare.ts
// Pure functions, no files and no browser. Registered before any treatment call.
// ============================================================

/** Defects missed by both spec sets in v1.5 whose effect is a displayed value the model was never shown */
export const TARGET_DEFECTS = ['counter_decrement_noop', 'counter_increment_by_two', 'counter_not_reset_on_logout', 'page_indicator_stale'] as const;
export const GENERATIONS = [1, 2, 3] as const;
export const MIN_TARGETS = 2;
export const MIN_GENERATIONS = 2;

export interface ArmScenario {
  id: string;
  specId: string;
  repeat: number;
  /** At least one assertion targets an element that only the content observation reports */
  checksContent: boolean;
  outcomeUnobservable: boolean;
}

export interface Arm {
  /** computeDefectMetrics().matrix: defect -> scenario -> cell ("killed" is only given to valid scenarios) */
  cells: Record<string, Record<string, string>>;
  scenarios: ArmScenario[];
  validIds: string[];
}

export type Verdict = 'supported' | 'partial' | 'not_supported';

export function detects(arm: Arm, defectId: string, repeat?: number): boolean {
  const row = arm.cells[defectId];
  if (!row) throw new Error(`defect ${defectId} is not in the matrix`);
  return arm.scenarios.some((s) => (repeat === undefined || s.repeat === repeat) && row[s.id] === 'killed');
}

export interface SetComparison {
  /** Per generation: targets the treatment detects and the concurrent control detects in no generation */
  creditedTargets: Record<number, string[]>;
  verdict: Verdict;
  ddr: { treatment: number; historical: number; total: number; treatmentPerGeneration: number[]; historicalPerGeneration: number[] };
  gained: string[];
  lost: string[];
  /** Targets the concurrent control detects although v1.5 did not: a sign that the model changed, not the observation */
  drift: string[];
}

export function compareSet(treatment: Arm, historical: Arm, concurrent: Arm): SetComparison {
  const defects = Object.keys(historical.cells);
  const credited: Record<number, string[]> = {};
  for (const g of GENERATIONS) credited[g] = TARGET_DEFECTS.filter((d) => detects(treatment, d, g) && !detects(concurrent, d));
  const counts = GENERATIONS.map((g) => credited[g].length);
  const verdict: Verdict =
    counts.filter((n) => n >= MIN_TARGETS).length >= MIN_GENERATIONS ? 'supported' : counts.some((n) => n > 0) ? 'partial' : 'not_supported';
  const count = (arm: Arm, g?: number) => defects.filter((d) => detects(arm, d, g)).length;
  return {
    creditedTargets: credited,
    verdict,
    ddr: {
      treatment: count(treatment),
      historical: count(historical),
      total: defects.length,
      treatmentPerGeneration: GENERATIONS.map((g) => count(treatment, g)),
      historicalPerGeneration: GENERATIONS.map((g) => count(historical, g)),
    },
    gained: defects.filter((d) => detects(treatment, d) && !detects(historical, d)),
    lost: defects.filter((d) => !detects(treatment, d) && detects(historical, d)),
    drift: TARGET_DEFECTS.filter((d) => detects(concurrent, d) && !detects(historical, d)),
  };
}

/** Same scenarios for both arms: only the given specs, e.g. those the concurrent control also has */
export function mechanism(arm: Arm, specIds: string[]): { accepted: number; valid: number; checksContent: number; validChecksContent: number; outcomeUnobservable: number } {
  const own = arm.scenarios.filter((s) => specIds.includes(s.specId));
  const valid = new Set(arm.validIds);
  return {
    accepted: own.length,
    valid: own.filter((s) => valid.has(s.id)).length,
    checksContent: own.filter((s) => s.checksContent).length,
    validChecksContent: own.filter((s) => s.checksContent && valid.has(s.id)).length,
    outcomeUnobservable: own.filter((s) => s.outcomeUnobservable).length,
  };
}
