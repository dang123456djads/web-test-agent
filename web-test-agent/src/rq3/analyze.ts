// ============================================================
// RQ3 analysis – web-test-agent / src/rq3/analyze.ts
// Pure functions (no file system, no browser, no network) implementing
// docs/rq3-analysis-plan.md: validity and kills (section 2), metrics per
// spec set (section 3) and the miss labels M1, M3, M4, M2, M5 in that order
// (section 4), each label with the evidence behind it.
// Loading stored files is in analyze-load.ts; the CLI in analyze-cli.ts.
// ============================================================

export type Verdict = 'PASS' | 'FAIL' | 'UNKNOWN';
export type FailureKind = 'step' | 'assertion';
export type Cell = 'killed' | 'survived' | 'flaky' | 'invalid_scenario' | 'llm_error' | 'not_run';
export type MissLabel = 'M1' | 'M2' | 'M3' | 'M4' | 'M5a' | 'M5b' | 'M5?';
export const MISS_LABELS: readonly MissLabel[] = ['M1', 'M2', 'M3', 'M4', 'M5a', 'M5b', 'M5?'];

export interface CatalogDefect {
  id: string;
  feature: string;
  trigger: string;
  category?: string;
  title?: string;
  /** Prose from the catalog, shown to the manual auditor of an M5? label; never used by a rule */
  expectedBehavior?: string;
  defectiveBehavior?: string;
}

export interface RunRecord {
  scenarioId: string;
  /** null = clean build */
  defectId: string | null;
  configuration: string;
  repeat: number;
  verdict: Verdict;
  failureKind: FailureKind | null;
  llmErrors?: number;
}

export interface MatrixData {
  file: string;
  configuration: string;
  catalog: CatalogDefect[];
  scenarioIds: string[];
  records: RunRecord[];
  /** detectedDefects stored by the defect runner, for a cross-check */
  storedDetected?: number;
}

export interface StepRef {
  order: number;
  actionId?: string;
  type: string;
  /** step.locator, else action.target_description (plan, section 4) */
  target: string;
  /** Value typed or selected, when the step has one (shown to auditors) */
  value?: string;
}

export interface AssertionRef {
  type: string;
  target?: string;
  expected?: string;
}

export interface GeneratedScenario {
  /** scenarioId of an accepted scenario; "<unitKey>#<index>" for a rejected one */
  key: string;
  scenarioId: string | null;
  accepted: boolean;
  category: string | null;
  steps: StepRef[];
  assertions: AssertionRef[];
  validationFlags: string[];
  oracleConfidence: string | null;
  name?: string;
}

export interface GenerationUnit {
  key: string;
  specId: string;
  generation: number;
  status: 'completed' | 'generation_error';
  servedModelVersion: string | null;
  /** UTC date (YYYY-MM-DD) of generatedAt */
  date: string | null;
  scenarios: GeneratedScenario[];
  /** Raw generated scenarios could not be read (only accepted ones are known) */
  rawMissing: boolean;
}

export interface InvalidUnit {
  specId: string;
  repeat: number;
  status: string;
  error?: string;
  at?: string;
}

export interface ScenarioSet {
  name: string;
  layout: 'flat' | 'rq3';
  dir: string;
  /** Spec ids a complete generation must contain (rq3 layout); empty for the flat pilot folder */
  expectedSpecIds: string[];
  units: GenerationUnit[];
  invalidUnits: InvalidUnit[];
  notes: string[];
}

// ─── Plan section 4: features, triggers ────────────────────────

/** Feature → ids and visible labels on the clean build (plan, section 4 table) */
export const FEATURE_TARGETS: Readonly<Record<string, { ids: string[]; labels: string[] }>> = {
  login: { ids: ['email', 'password', 'login-btn'], labels: ['Đăng nhập'] },
  logout: { ids: ['logout-btn'], labels: ['Đăng xuất'] },
  counter: { ids: ['increment-btn', 'decrement-btn'], labels: [] },
  role: { ids: ['role-select'], labels: ['Chọn vai trò'] },
  navigation: {
    ids: ['about-link', 'settings-link', 'profile-link', 'about-back-btn', 'settings-back-btn', 'profile-back-btn'],
    labels: ['About', 'Settings', 'Xem thông tin Profile', 'Quay lại Dashboard', 'Quay lại Settings'],
  },
};

/**
 * Trigger → scenario categories that match it (plan, section 4); null = every category.
 * alternate_path and multi_step: plan v1.1 amendment A1 (the v1 table had only the first three).
 */
export const TRIGGER_CATEGORIES: Readonly<Record<string, string[] | null>> = {
  happy_path: ['positive'],
  negative_input: ['negative_invalid_input', 'negative_empty'],
  specific_data: null,
  alternate_path: null,
  multi_step: null,
};

/**
 * Triggers whose real condition (a value, a path, a sequence) never changes the label. The catalog stores
 * no machine-readable value / path / sequence, so the condition is not computed here: it is left to the
 * hand audit (plan v1.1 amendment A2).
 */
const DESCRIPTIVE_ONLY: Readonly<Record<string, string>> = {
  specific_data: 'specific_data: whether a scenario used the needed value is not computed (not in stored data); check by hand (plan v1.1 A2)',
  alternate_path: 'alternate_path: whether a scenario used the needed non-default interaction is not computed; check by hand (plan v1.1 A1, A2)',
  multi_step: 'multi_step: whether a scenario performed the needed sequence is not computed; check by hand (plan v1.1 A1, A2)',
};

/** The id or label of the feature found in the step's target, or null (case-insensitive substring) */
export function touchedBy(step: StepRef, feature: string): string | null {
  const t = FEATURE_TARGETS[feature];
  if (!t) return null;
  const target = step.target.toLowerCase();
  for (const token of [...t.ids, ...t.labels]) if (target.includes(token.toLowerCase())) return token;
  return null;
}

export function categoryMatches(category: string | null, trigger: string): boolean {
  if (!(trigger in TRIGGER_CATEGORIES)) return false;
  const allowed = TRIGGER_CATEGORIES[trigger];
  return allowed === null || (category !== null && allowed.includes(category));
}

/** Plan section 4: weak oracle = only no_error assertions (none at all included), or a weak flag, or low confidence */
export function weakOracle(s: GeneratedScenario): { weak: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (s.assertions.every((a) => a.type === 'no_error')) reasons.push(s.assertions.length === 0 ? 'no assertions' : 'only no_error assertions');
  for (const f of ['outcome_unobservable', 'weak_oracle']) if (s.validationFlags.includes(f)) reasons.push(`flag ${f}`);
  if (s.oracleConfidence === 'low') reasons.push('oracleConfidence low');
  return { weak: reasons.length > 0, reasons };
}

// ─── Plan section 2: validity and kills ────────────────────────

export interface Validity {
  scenarioId: string;
  cleanRuns: number;
  cleanPasses: number;
  valid: boolean;
  flaky: boolean;
}

export function validityOf(records: RunRecord[], scenarioId: string): Validity {
  const clean = records.filter((r) => r.scenarioId === scenarioId && r.defectId === null);
  const passes = clean.filter((r) => r.verdict === 'PASS').length;
  return {
    scenarioId,
    cleanRuns: clean.length,
    cleanPasses: passes,
    valid: clean.length > 0 && passes === clean.length,
    flaky: passes > 0 && passes < clean.length,
  };
}

export function cellOf(records: RunRecord[], validity: Validity, defectId: string): { cell: Cell; kinds: FailureKind[] } {
  const runs = records.filter((r) => r.scenarioId === validity.scenarioId && r.defectId === defectId);
  if (runs.length === 0) return { cell: 'not_run', kinds: [] };
  if (!validity.valid) return { cell: 'invalid_scenario', kinds: [] };
  if (runs.some((r) => (r.llmErrors ?? 0) > 0)) return { cell: 'llm_error', kinds: [] };
  const fails = runs.filter((r) => r.verdict !== 'PASS');
  if (fails.length === runs.length) return { cell: 'killed', kinds: fails.map((f) => f.failureKind).filter((k): k is FailureKind => k !== null) };
  if (fails.length === 0) return { cell: 'survived', kinds: [] };
  return { cell: 'flaky', kinds: [] };
}

// ─── Analysis ─────────────────────────────────────────────────

export interface MissEvidence {
  feature: string;
  trigger: string;
  matchingCategories: string[] | 'any';
  /** Generated scenarios touching the feature (any category), with the step that touches it */
  touching: Array<{ key: string; category: string | null; accepted: boolean; step: StepRef; token: string; categoryMatches: boolean }>;
  /** E: touching with a matching category */
  E: string[];
  /** A = E ∩ accepted, with validity */
  A: Array<{ scenarioId: string; cleanPasses: number; cleanRuns: number; valid: boolean }>;
  /** V = A ∩ valid, with the cell for this defect */
  V: Array<{ scenarioId: string; cell: Cell }>;
  /** Survived V scenarios with their oracle */
  survivedOracles: Array<{ scenarioId: string; assertions: AssertionRef[]; validationFlags: string[]; oracleConfidence: string | null; weak: boolean; weakReasons: string[] }>;
  sub?: 'M3a' | 'M3b';
  /** specific_data only: descriptive, never changes the label */
  note?: string;
  /** M5 split (plan v1.2): which stored-data test decided M5a / M5b, or why it could not (M5?) */
  m5?: { rule: string; survivors: Array<{ scenarioId: string; nonDefaultActions: string[]; nonLoginFeatureSteps: number; inputStepsOnFeature: number }> };
}

/** A decision recorded by a human auditor for an M5? label (plan v1.2) */
export interface ManualDecision {
  scope: string;
  defectId: string;
  decision: 'M5a' | 'M5b';
  rationale: string;
  auditor: string;
  date: string;
}

export interface Miss {
  defectId: string;
  label: MissLabel;
  reason: string;
  evidence: MissEvidence;
  /** Set when a manual audit turned an M5? into M5a / M5b; the automatic label stays in autoLabel */
  autoLabel?: MissLabel;
  manual?: ManualDecision;
}

export interface DefectResult {
  defectId: string;
  feature: string;
  trigger: string;
  detected: boolean;
  killedBy: string[];
  killKinds: Record<FailureKind, number>;
}

export interface ScopeResult {
  /** "union" or "generation <n>" */
  scope: string;
  scenarioIds: string[];
  detected: number;
  total: number;
  ddr: number;
  defects: DefectResult[];
  misses: Miss[];
}

export interface SetAnalysis {
  set: string;
  layout: 'flat' | 'rq3';
  matrixFile: string;
  configuration: string;
  repeatsPresent: { clean: number[]; defect: number[] };
  generations: Array<{ generation: number; specs: string[]; complete: boolean; generated: number; accepted: number; run: number; valid: number }>;
  excludedGenerations: number[];
  invalidUnits: InvalidUnit[];
  scenarios: { generated: number; accepted: number; run: number; valid: number; falseAlarms: number };
  validScenarioRate: number;
  falseAlarmRate: number;
  acceptanceRate: number;
  union: ScopeResult;
  perGeneration: ScopeResult[];
  ddrPerGeneration: { mean: number; min: number; max: number; n: number } | null;
  killKinds: Record<FailureKind, number>;
  strata: Array<{ servedModelVersion: string | null; date: string | null; generations: number[]; scenarioIds: number; detected: number; ddr: number }>;
  validity: Validity[];
  /** matrix[defectId][scenarioId] */
  matrix: Record<string, Record<string, Cell>>;
  crossCheck: { storedDetected: number | null; computedDetected: number; agrees: boolean | null };
  notes: string[];
}

function emptyKinds(): Record<FailureKind, number> {
  return { step: 0, assertion: 0 };
}

/** Label one undetected defect within a scope (plan section 4, order M1, M3, M4, M2, M5) */
export function labelMiss(
  defect: CatalogDefect,
  scenarios: GeneratedScenario[],
  validity: Map<string, Validity>,
  records: RunRecord[]
): Miss {
  const allowed = TRIGGER_CATEGORIES[defect.trigger];
  const touching: MissEvidence['touching'] = [];
  for (const s of scenarios) {
    for (const step of s.steps) {
      const token = touchedBy(step, defect.feature);
      if (token) {
        touching.push({ key: s.key, category: s.category, accepted: s.accepted, step, token, categoryMatches: categoryMatches(s.category, defect.trigger) });
        break;
      }
    }
  }
  const E = touching.filter((t) => t.categoryMatches).map((t) => t.key);
  const inE = scenarios.filter((s) => E.includes(s.key));
  const A = inE
    .filter((s) => s.accepted && s.scenarioId)
    .map((s) => {
      const v = validity.get(s.scenarioId!) ?? { scenarioId: s.scenarioId!, cleanRuns: 0, cleanPasses: 0, valid: false, flaky: false };
      return { scenarioId: s.scenarioId!, cleanPasses: v.cleanPasses, cleanRuns: v.cleanRuns, valid: v.valid };
    });
  const V = A.filter((a) => a.valid).map((a) => ({ scenarioId: a.scenarioId, cell: cellOf(records, validity.get(a.scenarioId)!, defect.id).cell }));
  const evidence: MissEvidence = {
    feature: defect.feature,
    trigger: defect.trigger,
    matchingCategories: allowed === null ? 'any' : allowed ?? [],
    touching,
    E,
    A,
    V,
    survivedOracles: [],
  };
  if (DESCRIPTIVE_ONLY[defect.trigger]) evidence.note = DESCRIPTIVE_ONLY[defect.trigger];

  if (!(defect.feature in FEATURE_TARGETS) || !(defect.trigger in TRIGGER_CATEGORIES)) {
    throw new Error(`Defect ${defect.id}: feature "${defect.feature}" or trigger "${defect.trigger}" is not in the plan's tables`);
  }
  if (E.length === 0) {
    return { defectId: defect.id, label: 'M1', reason: 'no generated scenario touches the feature with a matching category', evidence };
  }
  if (V.length === 0) {
    evidence.sub = A.length === 0 ? 'M3a' : 'M3b';
    return {
      defectId: defect.id,
      label: 'M3',
      reason: A.length === 0 ? 'every touching scenario was rejected by the validator' : 'touching scenarios were accepted but none is valid on the clean build',
      evidence,
    };
  }
  const survived = V.filter((v) => v.cell === 'survived');
  if (survived.length === 0) {
    return { defectId: defect.id, label: 'M4', reason: `no valid touching scenario survived cleanly (cells: ${[...new Set(V.map((v) => v.cell))].join(', ')})`, evidence };
  }
  evidence.survivedOracles = survived.map((v) => {
    const s = scenarios.find((x) => x.scenarioId === v.scenarioId)!;
    const w = weakOracle(s);
    return { scenarioId: v.scenarioId, assertions: s.assertions, validationFlags: s.validationFlags, oracleConfidence: s.oracleConfidence, weak: w.weak, weakReasons: w.reasons };
  });
  if (evidence.survivedOracles.every((o) => o.weak)) {
    return { defectId: defect.id, label: 'M2', reason: 'every surviving valid touching scenario has a weak oracle', evidence };
  }
  const survivors = survived.map((v) => scenarios.find((x) => x.scenarioId === v.scenarioId)!);
  const m5 = classifyM5(defect, survivors);
  evidence.m5 = { rule: m5.rule, survivors: m5.survivors };
  return { defectId: defect.id, label: m5.label, reason: m5.reason, evidence };
}

/** Step types of the default interaction; anything else (press, hover, …) is a non-default action */
export const DEFAULT_ACTIONS: readonly string[] = ['fill', 'click', 'select'];

/**
 * Plan v1.2: split M5 using stored data only (trigger, step types and targets of the surviving valid
 * touching scenarios; never the defect id).
 *  M5a off-target oracle: a surviving scenario exercises the trigger condition, its oracle is not weak.
 *  M5b sub-feature coverage gap: the scenarios touch the feature but none can exercise the condition.
 *  M5? the stored data cannot decide (the needed value / input / action / sequence is not stored):
 *      manual audit.
 */
export function classifyM5(
  defect: CatalogDefect,
  survivors: GeneratedScenario[]
): { label: 'M5a' | 'M5b' | 'M5?'; reason: string; rule: string; survivors: NonNullable<MissEvidence['m5']>['survivors'] } {
  const facts = survivors.map((s) => ({
    scenarioId: s.scenarioId ?? s.key,
    nonDefaultActions: [...new Set(s.steps.filter((st) => !DEFAULT_ACTIONS.includes(st.type)).map((st) => st.type))],
    nonLoginFeatureSteps: s.steps.filter((st) => Object.keys(FEATURE_TARGETS).some((f) => f !== 'login' && touchedBy(st, f))).length,
    inputStepsOnFeature: s.steps.filter((st) => (st.type === 'fill' || st.type === 'select') && touchedBy(st, defect.feature)).length,
  }));
  const out = (label: 'M5a' | 'M5b' | 'M5?', reason: string, rule: string) => ({ label, reason, rule, survivors: facts });
  switch (defect.trigger) {
    case 'happy_path':
      return out(
        'M5a',
        'a surviving valid scenario runs the main (positive) flow of the feature, its oracle is not weak, and it does not catch the defect',
        'happy_path: E holds only positive scenarios touching the feature, so a survivor exercised the trigger condition'
      );
    case 'alternate_path':
      return facts.every((f) => f.nonDefaultActions.length === 0)
        ? out('M5b', 'no surviving scenario uses any non-default action (only fill / click / select): the alternate path is never exercised', 'alternate_path: no step type outside fill/click/select')
        : out('M5?', 'a surviving scenario uses a non-default action, but whether it is the one that exposes the defect is not stored', 'alternate_path: non-default action present; which one is needed is not stored');
    case 'multi_step':
      return facts.every((f) => f.nonLoginFeatureSteps < 2)
        ? out('M5b', 'no surviving scenario has two or more steps on non-login features: no multi-step path is possible', 'multi_step: fewer than 2 steps on non-login features in every survivor')
        : out('M5?', 'a surviving scenario has a multi-step path, but the sequence that exposes the defect is not stored', 'multi_step: multi-step path present; needed sequence not stored');
    case 'specific_data':
      return facts.every((f) => f.inputStepsOnFeature === 0)
        ? out('M5b', 'no surviving scenario enters any data (fill / select) on the feature: the needed value cannot have been used', 'specific_data: no fill/select step on the feature')
        : out('M5?', 'surviving scenarios enter data on the feature, but the value that exposes the defect is not stored', 'specific_data: data entered; needed value not stored (plan A2)');
    case 'negative_input':
      return out(
        'M5?',
        'surviving scenarios are negative cases on the feature, but which invalid / empty input exposes the defect is not stored',
        'negative_input: E holds only negative scenarios; the needed input is not stored (plan A2)'
      );
    default:
      throw new Error(`Defect ${defect.id}: trigger "${defect.trigger}" has no M5 rule`);
  }
}

/** Template entries for every M5? label of an analysis, for the manual audit (plan v1.2) */
export function manualAuditTemplate(a: SetAnalysis, catalog: CatalogDefect[], scenarioIndex: Map<string, GeneratedScenario>) {
  const scopes = [a.union, ...a.perGeneration];
  return {
    set: a.set,
    instructions:
      'For each entry read the defect (expected vs defective behaviour) and the steps and assertions of the surviving scenarios. ' +
      'Decide M5a if at least one surviving scenario performs the condition that exposes the defect (its oracle then misses the effect); ' +
      'decide M5b if none does. Fill decision, rationale, auditor and date (YYYY-MM-DD), save as a new file, and pass it with --audit.',
    entries: scopes.flatMap((p) =>
      p.misses
        .filter((m) => m.label === 'M5?' || m.autoLabel === 'M5?')
        .map((m) => {
          const d = catalog.find((c) => c.id === m.defectId)!;
          return {
            scope: p.scope,
            defectId: m.defectId,
            autoLabel: 'M5?',
            whyUndecided: m.reason,
            defect: { feature: d.feature, trigger: d.trigger, title: d.title ?? null, expectedBehavior: d.expectedBehavior ?? null, defectiveBehavior: d.defectiveBehavior ?? null },
            survivors: m.evidence.survivedOracles.map((o) => {
              const s = scenarioIndex.get(o.scenarioId);
              return { scenarioId: o.scenarioId, name: s?.name ?? null, category: s?.category ?? null, steps: s?.steps ?? [], assertions: o.assertions };
            }),
            question: 'Does at least one surviving scenario perform the condition that exposes this defect? yes = M5a, no = M5b',
            decision: null as 'M5a' | 'M5b' | null,
            rationale: '',
            auditor: '',
            date: '',
          };
        })
    ),
  };
}

/** Apply recorded manual decisions to M5? labels; every decision must match an M5? label of this set */
export function applyManualAudit(a: SetAnalysis, decisions: ManualDecision[]): SetAnalysis {
  const scopes = [a.union, ...a.perGeneration];
  for (const d of decisions) {
    if (d.decision !== 'M5a' && d.decision !== 'M5b') throw new Error(`Manual audit ${d.scope}/${d.defectId}: decision must be M5a or M5b, got ${JSON.stringify(d.decision)}`);
    if (!d.auditor || !d.auditor.trim()) throw new Error(`Manual audit ${d.scope}/${d.defectId}: auditor is required`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date ?? '')) throw new Error(`Manual audit ${d.scope}/${d.defectId}: date must be YYYY-MM-DD`);
    if (!d.rationale || !d.rationale.trim()) throw new Error(`Manual audit ${d.scope}/${d.defectId}: rationale is required`);
    const scope = scopes.find((p) => p.scope === d.scope);
    const miss = scope?.misses.find((m) => m.defectId === d.defectId);
    if (!miss || (miss.label !== 'M5?' && miss.autoLabel !== 'M5?')) {
      throw new Error(`Manual audit ${d.scope}/${d.defectId}: there is no M5? label for this defect in scope "${d.scope}" of ${a.set}`);
    }
    miss.autoLabel = 'M5?';
    miss.label = d.decision;
    miss.manual = { ...d };
    miss.reason = `manual audit by ${d.auditor} on ${d.date}: ${d.rationale}`;
  }
  return a;
}

function analyzeScope(
  scope: string,
  scenarios: GeneratedScenario[],
  catalog: CatalogDefect[],
  validity: Map<string, Validity>,
  records: RunRecord[],
  matrixIds: Set<string>
): ScopeResult {
  const ids = scenarios.filter((s) => s.accepted && s.scenarioId && matrixIds.has(s.scenarioId)).map((s) => s.scenarioId!);
  const defects: DefectResult[] = catalog.map((d) => {
    const killedBy: string[] = [];
    const kinds = emptyKinds();
    for (const id of ids) {
      const v = validity.get(id);
      if (!v) continue;
      const c = cellOf(records, v, d.id);
      if (c.cell === 'killed') {
        killedBy.push(id);
        for (const k of c.kinds) kinds[k]++;
      }
    }
    return { defectId: d.id, feature: d.feature, trigger: d.trigger, detected: killedBy.length > 0, killedBy, killKinds: kinds };
  });
  const detected = defects.filter((d) => d.detected).length;
  const misses = defects.filter((d) => !d.detected).map((d) => labelMiss(catalog.find((c) => c.id === d.defectId)!, scenarios, validity, records));
  return { scope, scenarioIds: ids, detected, total: catalog.length, ddr: catalog.length > 0 ? detected / catalog.length : 0, defects, misses };
}

export function analyzeSet(set: ScenarioSet, matrix: MatrixData): SetAnalysis {
  const records = matrix.records.filter((r) => r.configuration === matrix.configuration);
  const matrixIds = new Set(matrix.scenarioIds);
  const notes = [...set.notes];

  // Generations and completeness (plan section 7: a generation is analysed only when all specs are present)
  const genNumbers = [...new Set(set.units.map((u) => u.generation))].sort((a, b) => a - b);
  const generations = genNumbers.map((g) => {
    const units = set.units.filter((u) => u.generation === g);
    const scen = units.flatMap((u) => u.scenarios);
    const acc = scen.filter((s) => s.accepted && s.scenarioId);
    const run = acc.filter((s) => records.some((r) => r.scenarioId === s.scenarioId && r.defectId === null));
    const specs = [...new Set(units.map((u) => u.specId))].sort();
    const complete = set.expectedSpecIds.length === 0 || set.expectedSpecIds.every((id) => specs.includes(id));
    return {
      generation: g,
      specs,
      complete,
      generated: scen.length,
      accepted: acc.length,
      run: run.length,
      valid: run.filter((s) => validityOf(records, s.scenarioId!).valid).length,
    };
  });
  const excludedGenerations = generations.filter((g) => !g.complete).map((g) => g.generation);
  if (excludedGenerations.length > 0) {
    notes.push(`Generation(s) ${excludedGenerations.join(', ')} lack specs and are excluded from the analysis (plan section 7)`);
  }
  const analysedUnits = set.units.filter((u) => !excludedGenerations.includes(u.generation));
  const analysedScenarios = analysedUnits.flatMap((u) => u.scenarios);
  if (set.units.some((u) => u.rawMissing)) notes.push('Some units have no readable raw response: only their accepted scenarios count as generated');

  // Validity over every accepted scenario that was run
  const validity = new Map<string, Validity>();
  for (const s of analysedScenarios) if (s.scenarioId && s.accepted) validity.set(s.scenarioId, validityOf(records, s.scenarioId));
  const accepted = analysedScenarios.filter((s) => s.accepted && s.scenarioId);
  const runIds = accepted.filter((s) => validity.get(s.scenarioId!)!.cleanRuns > 0).map((s) => s.scenarioId!);
  const validCount = runIds.filter((id) => validity.get(id)!.valid).length;
  const notRun = accepted.filter((s) => !runIds.includes(s.scenarioId!)).map((s) => s.scenarioId!);
  if (notRun.length > 0) notes.push(`${notRun.length} accepted scenario(s) have no clean run in the matrix: ${notRun.join(', ')}`);
  const strangers = matrix.scenarioIds.filter((id) => !accepted.some((s) => s.scenarioId === id));
  if (strangers.length > 0) notes.push(`${strangers.length} matrix scenario(s) are not in this set and are ignored: ${strangers.join(', ')}`);

  const union = analyzeScope('union', analysedScenarios, matrix.catalog, validity, records, matrixIds);
  const perGeneration = generations
    .filter((g) => g.complete)
    .map((g) => analyzeScope(`generation ${g.generation}`, analysedUnits.filter((u) => u.generation === g.generation).flatMap((u) => u.scenarios), matrix.catalog, validity, records, matrixIds));
  const ddrs = perGeneration.map((p) => p.ddr);

  const killKinds = emptyKinds();
  for (const d of union.defects) {
    killKinds.step += d.killKinds.step;
    killKinds.assertion += d.killKinds.assertion;
  }

  // Stratification by served model version and date (plan section 3)
  const strataKeys = new Map<string, { servedModelVersion: string | null; date: string | null; generations: Set<number>; scenarios: GeneratedScenario[] }>();
  for (const u of analysedUnits) {
    const k = `${u.servedModelVersion ?? '-'}|${u.date ?? '-'}`;
    if (!strataKeys.has(k)) strataKeys.set(k, { servedModelVersion: u.servedModelVersion, date: u.date, generations: new Set(), scenarios: [] });
    const s = strataKeys.get(k)!;
    s.generations.add(u.generation);
    s.scenarios.push(...u.scenarios);
  }
  const strata = [...strataKeys.values()].map((s) => {
    const r = analyzeScope('stratum', s.scenarios, matrix.catalog, validity, records, matrixIds);
    return { servedModelVersion: s.servedModelVersion, date: s.date, generations: [...s.generations].sort(), scenarioIds: r.scenarioIds.length, detected: r.detected, ddr: r.ddr };
  });

  const matrixOut: Record<string, Record<string, Cell>> = {};
  for (const d of matrix.catalog) {
    matrixOut[d.id] = {};
    for (const id of runIds) matrixOut[d.id][id] = cellOf(records, validity.get(id)!, d.id).cell;
  }

  const cleanRepeats = [...new Set(records.filter((r) => r.defectId === null).map((r) => r.repeat))].sort();
  const defectRepeats = [...new Set(records.filter((r) => r.defectId !== null).map((r) => r.repeat))].sort();
  if (cleanRepeats.length < 3) notes.push(`The matrix has ${cleanRepeats.length} clean repeat(s); the plan asks for 3. Validity and kills use the ${cleanRepeats.length} present.`);

  const storedDetected = matrix.storedDetected ?? null;
  return {
    set: set.name,
    layout: set.layout,
    matrixFile: matrix.file,
    configuration: matrix.configuration,
    repeatsPresent: { clean: cleanRepeats, defect: defectRepeats },
    generations,
    excludedGenerations,
    invalidUnits: set.invalidUnits,
    scenarios: {
      generated: analysedScenarios.length,
      accepted: accepted.length,
      run: runIds.length,
      valid: validCount,
      falseAlarms: runIds.length - validCount,
    },
    validScenarioRate: runIds.length > 0 ? validCount / runIds.length : 0,
    falseAlarmRate: runIds.length > 0 ? (runIds.length - validCount) / runIds.length : 0,
    acceptanceRate: analysedScenarios.length > 0 ? accepted.length / analysedScenarios.length : 0,
    union,
    perGeneration,
    ddrPerGeneration:
      ddrs.length > 0 ? { mean: ddrs.reduce((a, b) => a + b, 0) / ddrs.length, min: Math.min(...ddrs), max: Math.max(...ddrs), n: ddrs.length } : null,
    killKinds,
    strata,
    validity: [...validity.values()],
    matrix: matrixOut,
    crossCheck: {
      storedDetected,
      computedDetected: union.detected,
      agrees: storedDetected === null || strangers.length > 0 || excludedGenerations.length > 0 ? null : storedDetected === union.detected,
    },
    notes,
  };
}

// ─── Markdown ─────────────────────────────────────────────────

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

function evidenceLine(m: Miss): string {
  const e = m.evidence;
  const parts: string[] = [];
  parts.push(`feature ${e.feature}, trigger ${e.trigger} (categories ${Array.isArray(e.matchingCategories) ? e.matchingCategories.join('/') : e.matchingCategories})`);
  const touch = e.touching.map((t) => `${t.key.slice(0, 13)}[${t.category ?? '?'}${t.accepted ? '' : ', rejected'}] step ${t.step.order} "${t.step.target}"`);
  parts.push(`touching: ${touch.length ? touch.join('; ') : 'none'}`);
  if (m.label !== 'M1') parts.push(`E=${e.E.length}, A=${e.A.length}${e.A.length ? ` (${e.A.map((a) => `${a.scenarioId.slice(0, 8)} clean ${a.cleanPasses}/${a.cleanRuns}`).join(', ')})` : ''}, V=${e.V.length}`);
  if (e.V.length) parts.push(`cells: ${e.V.map((v) => `${v.scenarioId.slice(0, 8)}=${v.cell}`).join(', ')}`);
  for (const o of e.survivedOracles) {
    parts.push(
      `oracle ${o.scenarioId.slice(0, 8)}: ${o.assertions.map((a) => `${a.type}${a.target ? ` ${a.target}` : ''}${a.expected ? ` "${a.expected}"` : ''}`).join(', ') || 'no assertions'}` +
        ` · flags [${o.validationFlags.join(', ')}] · confidence ${o.oracleConfidence ?? '-'} · ${o.weak ? `weak (${o.weakReasons.join('; ')})` : 'not weak'}`
    );
  }
  if (e.m5) {
    parts.push(`M5 rule: ${e.m5.rule}`);
    for (const f of e.m5.survivors) {
      parts.push(`survivor ${f.scenarioId.slice(0, 8)}: non-default actions [${f.nonDefaultActions.join(', ')}] · steps on non-login features ${f.nonLoginFeatureSteps} · fill/select on feature ${f.inputStepsOnFeature}`);
    }
  }
  if (e.note) parts.push(`note: ${e.note}`);
  return parts.join('<br>').replace(/\|/g, '\\|');
}

export function labelText(m: Miss): string {
  const sub = m.evidence.sub ? ` (${m.evidence.sub})` : '';
  const manual = m.manual ? ` (manual, ${m.manual.auditor} ${m.manual.date}; auto M5?)` : '';
  return `${m.label}${sub}${manual}`;
}

export function renderMarkdown(a: SetAnalysis): string {
  const L: string[] = [];
  L.push(`# RQ3 analysis: ${a.set}`, '');
  L.push(`- Layout: ${a.layout} · matrix \`${a.matrixFile}\` · configuration ${a.configuration}`);
  L.push(`- Repeats present: clean ${a.repeatsPresent.clean.join(', ') || 'none'} · defect ${a.repeatsPresent.defect.join(', ') || 'none'}`);
  L.push(`- Rules: docs/rq3-analysis-plan.md v1.2 (sections 2–4; labels applied in the order M1, M3, M4, M2, then M5a / M5b / M5?)`);
  for (const n of a.notes) L.push(`- Note: ${n}`);
  if (a.invalidUnits.length) L.push(`- Excluded units (invalid, rerun with --resume): ${a.invalidUnits.map((u) => `${u.specId}/r${u.repeat} ${u.status}`).join(', ')}`);
  L.push('');
  L.push('## Metrics', '', '| Metric | Value |', '|---|---|');
  L.push(`| DDR_union | ${a.union.detected}/${a.union.total} = ${pct(a.union.ddr)} |`);
  L.push(
    `| DDR_per_generation | ${a.ddrPerGeneration ? `mean ${pct(a.ddrPerGeneration.mean)}, min ${pct(a.ddrPerGeneration.min)}, max ${pct(a.ddrPerGeneration.max)} (n=${a.ddrPerGeneration.n})` : 'no complete generation'} |`
  );
  L.push(`| False-alarm rate | ${a.scenarios.falseAlarms}/${a.scenarios.run} = ${pct(a.falseAlarmRate)} |`);
  L.push(`| Valid-scenario rate | ${a.scenarios.valid}/${a.scenarios.run} = ${pct(a.validScenarioRate)} |`);
  L.push(`| Accepted / generated | ${a.scenarios.accepted}/${a.scenarios.generated} = ${pct(a.acceptanceRate)} |`);
  L.push(`| Kill kinds | step ${a.killKinds.step}, assertion ${a.killKinds.assertion} |`);
  L.push(`| Cross-check with stored detectedDefects | ${a.crossCheck.agrees === null ? 'n/a' : a.crossCheck.agrees ? 'agrees' : `DIFFERS (stored ${a.crossCheck.storedDetected})`} |`);
  L.push('');
  L.push('## Scenarios per generation', '', '| Generation | Specs | Complete | Generated | Accepted | Run | Valid | DDR |', '|---|---|---|---|---|---|---|---|');
  for (const g of a.generations) {
    const p = a.perGeneration.find((x) => x.scope === `generation ${g.generation}`);
    L.push(`| ${g.generation} | ${g.specs.join(', ')} | ${g.complete ? 'yes' : 'no (excluded)'} | ${g.generated} | ${g.accepted} | ${g.run} | ${g.valid} | ${p ? `${p.detected}/${p.total}` : '–'} |`);
  }
  L.push('');
  if (a.strata.length > 1) {
    L.push('## Strata (served model version, date)', '', '| Model version | Date | Generations | Scenarios | DDR |', '|---|---|---|---|---|');
    for (const s of a.strata) L.push(`| ${s.servedModelVersion ?? '-'} | ${s.date ?? '-'} | ${s.generations.join(', ')} | ${s.scenarioIds} | ${s.detected}/${a.union.total} |`);
    L.push('');
  }
  L.push('## Defects (union)', '', '| Defect | Feature | Trigger | Detected | Killed by | Kill kinds | Miss label |', '|---|---|---|---|---|---|---|');
  for (const d of a.union.defects) {
    const m = a.union.misses.find((x) => x.defectId === d.defectId);
    L.push(
      `| ${d.defectId} | ${d.feature} | ${d.trigger} | ${d.detected ? 'yes' : 'no'} | ${d.killedBy.map((k) => k.slice(0, 8)).join(', ') || '–'} | step ${d.killKinds.step} / assertion ${d.killKinds.assertion} | ${m ? labelText(m) : '–'} |`
    );
  }
  L.push('');
  L.push('## Miss labels with evidence (union)', '', '| Defect | Label | Reason | Evidence |', '|---|---|---|---|');
  for (const m of a.union.misses) L.push(`| ${m.defectId} | ${labelText(m)} | ${m.reason.replace(/\|/g, '\\|')} | ${evidenceLine(m)} |`);
  L.push('');
  for (const p of a.perGeneration) {
    const counts = MISS_LABELS.map((l) => `${l} ${p.misses.filter((m) => m.label === l).length}`).join(', ');
    L.push(`- ${p.scope}: ${p.detected}/${p.total} detected; misses ${counts}`);
  }
  L.push('');
  L.push('## Kill matrix (union)', '');
  const ids = a.validity.filter((v) => v.cleanRuns > 0).map((v) => v.scenarioId);
  L.push(`| Defect | ${ids.map((i) => i.slice(0, 8)).join(' | ')} |`, `|---|${ids.map(() => '---').join('|')}|`);
  const short: Record<Cell, string> = { killed: 'K', survived: '·', flaky: 'F', invalid_scenario: 'x', llm_error: 'L', not_run: '-' };
  for (const d of Object.keys(a.matrix)) L.push(`| ${d} | ${ids.map((i) => short[a.matrix[d][i]]).join(' | ')} |`);
  L.push('', 'K killed · survived · F flaky · x invalid scenario (false alarm) · L llm_error · - not run', '');
  L.push('## Scenario validity', '', '| Scenario | Clean passes | Valid |', '|---|---|---|');
  for (const v of a.validity) L.push(`| ${v.scenarioId} | ${v.cleanPasses}/${v.cleanRuns} | ${v.valid ? 'yes' : 'no'} |`);
  return L.join('\n') + '\n';
}
