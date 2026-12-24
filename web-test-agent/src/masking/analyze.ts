import { cellOf, FailureKind, RunRecord, validityOf } from '../rq3/analyze';
import { Condition, conditionId, CONTROLS, ControlId, DEFECT_OPERATORS, Operator, OPERATORS, parseCondition, twinKey } from './operators';

// ============================================================
// Masking analysis – web-test-agent / src/masking/analyze.ts
// Rules of docs/rq3-addendum-v1.11-masking.md. Validity, kills and flaky
// cells are the frozen RQ3 functions (src/rq3/analyze.ts). Pure functions;
// running and files are in scripts/masking-matrix.ts.
// ============================================================

export const CONFIGS = ['baseline', 'full-agent'] as const;
export type MaskingConfig = (typeof CONFIGS)[number];

export interface MaskingRecord extends RunRecord {
  configuration: MaskingConfig;
  /** Steps that were done with another locator than the scenario's own */
  healedSteps: Array<{ order: number; original: string; healed: string }>;
  /** Controls that received an event, in order */
  touched: string[];
}

export interface ScenarioRef { id: string; locators: string[] }

/** One scenario × one control it uses: the only place where healing can act */
export function controlsUsed(scenario: ScenarioRef): ControlId[] {
  const used = new Set<ControlId>();
  for (const locator of scenario.locators) {
    const control = CONTROLS.find((c) => `#${c}` === locator);
    if (!control) throw new Error(`Scenario ${scenario.id}: locator "${locator}" is not one of the registered controls`);
    used.add(control);
  }
  return CONTROLS.filter((c) => used.has(c));
}

export function conditionsFor(scenario: ScenarioRef): Condition[] {
  return controlsUsed(scenario).flatMap((control) => OPERATORS.map((operator) => ({ operator, control })));
}

export type PairOutcome =
  /** Defect: caught without healing, test passes with healing */
  | 'masked'
  /** Defect: still caught with healing, because healing found nothing it trusted */
  | 'caught_step'
  /** Defect: healing went on, but a check of the scenario failed */
  | 'caught_assertion'
  /** No defect (renamed): healing removed the false alarm */
  | 'saved'
  /** No defect (renamed): still a false alarm with healing */
  | 'not_saved'
  /** Flaky, invalid here, missing, or the scenario did not fail without healing */
  | 'not_comparable';

/** Where the actions of a masked pair went */
export type MaskedBy = 'wrong_control' | 'dead_twin';

export interface Pair {
  scenarioId: string;
  condition: string;
  operator: Operator;
  control: ControlId;
  outcome: PairOutcome;
  baselineCell: string;
  fullAgentCell: string;
  maskedBy: MaskedBy | null;
  healed: string[];
}

export interface OperatorSummary {
  operator: Operator;
  pairs: number;
  outcomes: Record<PairOutcome, number>;
  maskedBy: Record<MaskedBy, number>;
  /** Controls with at least one comparable pair */
  controls: number;
  /** Defects that no scenario of the set catches any more once healing is on */
  lostDefects: string[];
  /** Defects with at least one masked pair */
  touchedDefects: string[];
}

export interface MaskingResult {
  scenarioIds: string[];
  /** Valid in the stored RQ3 matrix but not passing the clean page in this run */
  invalidHere: string[];
  flakyCells: number;
  pairs: Pair[];
  operators: OperatorSummary[];
}

export function analyzeMasking(scenarios: ScenarioRef[], records: MaskingRecord[]): MaskingResult {
  const by = Object.fromEntries(CONFIGS.map((c) => [c, records.filter((r) => r.configuration === c)])) as Record<MaskingConfig, MaskingRecord[]>;
  const pairs: Pair[] = [];
  const invalidHere: string[] = [];
  let flakyCells = 0;
  for (const s of scenarios) {
    const vb = validityOf(by.baseline, s.id);
    const vf = validityOf(by['full-agent'], s.id);
    if (!vb.valid || !vf.valid) invalidHere.push(s.id);
    for (const condition of conditionsFor(s)) {
      const id = conditionId(condition);
      const b = cellOf(by.baseline, vb, id);
      const f = cellOf(by['full-agent'], vf, id);
      flakyCells += Number(b.cell === 'flaky') + Number(f.cell === 'flaky');
      const runs = by['full-agent'].filter((r) => r.scenarioId === s.id && r.defectId === id);
      const outcome = outcomeOf(condition.operator, b.cell, f.cell, f.kinds);
      pairs.push({
        scenarioId: s.id,
        condition: id,
        ...condition,
        outcome,
        baselineCell: b.cell,
        fullAgentCell: f.cell,
        maskedBy: outcome !== 'masked' ? null : runs.every((r) => r.touched.includes(twinKey(condition.control))) ? 'dead_twin' : 'wrong_control',
        healed: [...new Set(runs.flatMap((r) => r.healedSteps.map((h) => `${h.original} -> ${h.healed}`)))],
      });
    }
  }
  return { scenarioIds: scenarios.map((s) => s.id), invalidHere, flakyCells, pairs, operators: OPERATORS.map((op) => summarize(op, pairs)) };
}

function outcomeOf(operator: Operator, baseline: string, full: string, kinds: FailureKind[]): PairOutcome {
  if (baseline !== 'killed' || !['killed', 'survived'].includes(full)) return 'not_comparable';
  if (!DEFECT_OPERATORS.includes(operator)) return full === 'survived' ? 'saved' : 'not_saved';
  if (full === 'survived') return 'masked';
  return kinds.includes('step') ? 'caught_step' : 'caught_assertion';
}

function summarize(operator: Operator, all: Pair[]): OperatorSummary {
  const pairs = all.filter((p) => p.operator === operator);
  const outcomes: Record<PairOutcome, number> = { masked: 0, caught_step: 0, caught_assertion: 0, saved: 0, not_saved: 0, not_comparable: 0 };
  const maskedBy: Record<MaskedBy, number> = { wrong_control: 0, dead_twin: 0 };
  for (const p of pairs) {
    outcomes[p.outcome]++;
    if (p.maskedBy) maskedBy[p.maskedBy]++;
  }
  const comparable = pairs.filter((p) => p.outcome !== 'not_comparable');
  const conditions = [...new Set(comparable.map((p) => p.condition))];
  const some = (id: string, test: (p: Pair) => boolean) => comparable.some((p) => p.condition === id && test(p));
  const masked = conditions.filter((id) => some(id, (p) => p.outcome === 'masked'));
  return {
    operator,
    pairs: pairs.length,
    outcomes,
    maskedBy,
    controls: conditions.length,
    touchedDefects: masked,
    lostDefects: masked.filter((id) => !some(id, (p) => p.outcome !== 'masked')),
  };
}

/** Decision rule, section 5 of the addendum; fixed before the first run */
export type Decision = 'not_seen' | 'pairs_only' | 'defects_lost' | 'undecided';
export function decide(r: MaskingResult): Decision {
  const defects = r.operators.filter((o) => DEFECT_OPERATORS.includes(o.operator));
  const sum = (f: (o: OperatorSummary) => number) => defects.reduce((n, o) => n + f(o), 0);
  if (sum((o) => o.lostDefects.length) > 0) return 'defects_lost';
  if (sum((o) => o.outcomes.masked) > 0) return 'pairs_only';
  // "Not seen" needs data: at most 5% of the pairs may be impossible to compare
  return sum((o) => o.outcomes.not_comparable) * 20 <= sum((o) => o.pairs) ? 'not_seen' : 'undecided';
}

const DECISION_TEXT: Record<Decision, string> = {
  not_seen: 'Không thấy lỗi bị che',
  pairs_only: 'Có che ở mức kịch bản: có kịch bản bị che, nhưng mỗi lỗi vẫn còn ít nhất một kịch bản khác bắt được',
  defects_lost: 'Có che ở mức bộ kịch bản: có lỗi không còn kịch bản nào bắt được khi bật tự phục hồi',
  undecided: 'Chưa kết luận được: quá 5% số cặp không so được',
};

const pct = (n: number, d: number) => (d === 0 ? '–' : `${n}/${d} (${((100 * n) / d).toFixed(1).replace('.', ',')}%)`);

export function renderMasking(title: string, r: MaskingResult): string {
  const [missing, twin, renamed] = OPERATORS.map((op) => r.operators.find((o) => o.operator === op)!);
  const comparable = (o: OperatorSummary) => o.pairs - o.outcomes.not_comparable;
  const row = (name: string, f: (o: OperatorSummary) => string) => `| ${name} | ${f(missing)} | ${f(twin)} |`;
  const L = [
    `## ${title}`,
    '',
    `**Kết luận theo quy tắc đã đăng ký:** ${DECISION_TEXT[decide(r)]}.`,
    '',
    `Kịch bản: ${r.scenarioIds.length}. Không đạt trên trang sạch ở lượt này: ${r.invalidHere.length}. Ô chập chờn: ${r.flakyCells}.`,
    '',
    '| | Mất phần tử | Thay bằng bản không hoạt động |',
    '| --- | --- | --- |',
    row('Cặp so được / tổng số cặp', (o) => `${comparable(o)}/${o.pairs}`),
    row('**Bị che**', (o) => `**${pct(o.outcomes.masked, comparable(o))}**`),
    row('– do thao tác nhầm sang phần tử khác', (o) => String(o.maskedBy.wrong_control)),
    row('– do bấm vào bản thay thế mà kịch bản không kiểm tra ra', (o) => String(o.maskedBy.dead_twin)),
    row('Vẫn bắt được: không tìm ra phần tử thay thế', (o) => String(o.outcomes.caught_step)),
    row('Vẫn bắt được: bước kiểm tra kết quả báo lỗi', (o) => String(o.outcomes.caught_assertion)),
    row('Lỗi có ít nhất một cặp bị che / số lỗi', (o) => `${o.touchedDefects.length}/${o.controls}`),
    row('Lỗi mất hẳn khỏi cả bộ', (o) => (o.lostDefects.length ? `${o.lostDefects.length}: ${o.lostDefects.join(', ')}` : '0')),
    '',
    `**Lợi ích trên cùng các phần tử** (chỉ đổi mã, chức năng vẫn đúng): tự phục hồi bỏ được báo động giả ở ${pct(renamed.outcomes.saved, comparable(renamed))} cặp.`,
    '',
    '| Phần tử | Mất: bị che | Thay: bị che | Đổi mã: cứu được |',
    '| --- | --- | --- | --- |',
  ];
  for (const control of CONTROLS) {
    const cell = (op: Operator, outcome: PairOutcome) => {
      const p = r.pairs.filter((x) => x.control === control && x.operator === op && x.outcome !== 'not_comparable');
      return p.length ? `${p.filter((x) => x.outcome === outcome).length}/${p.length}` : '–';
    };
    L.push(`| \`#${control}\` | ${cell('missing', 'masked')} | ${cell('dead_twin', 'masked')} | ${cell('renamed', 'saved')} |`);
  }
  const how = new Map<string, number>();
  for (const p of r.pairs.filter((x) => x.outcome === 'masked')) for (const h of p.healed) how.set(`${p.operator}: ${h}`, (how.get(`${p.operator}: ${h}`) ?? 0) + 1);
  if (how.size) {
    L.push('', '**Phần tử được chọn thay ở các cặp bị che:**', '');
    for (const [k, n] of [...how].sort((a, b) => b[1] - a[1])) L.push(`- ${n} cặp: \`${k}\``);
  }
  return L.join('\n') + '\n';
}

/** Every planned run is there exactly once; anything else stops the report */
export function checkComplete(scenarios: ScenarioRef[], records: MaskingRecord[], repeat: number): void {
  const seen = new Map<string, number>();
  const key = (s: string, c: string | null, cfg: string, r: number) => [s, c, cfg, r].join('|');
  for (const r of records) {
    if (r.defectId !== null) parseCondition(r.defectId);
    const k = key(r.scenarioId, r.defectId, r.configuration, r.repeat);
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  let planned = 0;
  for (const s of scenarios) for (const c of [null, ...conditionsFor(s).map(conditionId)]) for (const cfg of CONFIGS) for (let r = 1; r <= repeat; r++) {
    planned++;
    if (seen.get(key(s.id, c, cfg, r)) !== 1) throw new Error(`Run ${key(s.id, c, cfg, r)}: expected once, found ${seen.get(key(s.id, c, cfg, r)) ?? 0}`);
  }
  if (planned !== records.length) throw new Error(`${records.length} runs found, ${planned} planned`);
}
