import { Cell, cellOf, FailureKind, MatrixData, validityOf, Validity } from './analyze';

// ============================================================
// RQ3 secondary analysis – web-test-agent / src/rq3/secondary.ts
// Plan amendment A6 (descriptive only): the same generated scenarios
// replayed twice by `npm run defects` – a baseline replay and a
// full-agent --no-llm replay (heuristic self-healing). A defect the
// baseline replay kills but the full-agent replay does not is MASKED by
// healing. Validity and kills follow plan section 2 inside each matrix.
// Pure functions; reading files is in secondary-cli.ts.
// ============================================================

export type PairKind =
  /** killed by baseline; valid and survived under full-agent */
  | 'masked'
  /** killed by both */
  | 'both'
  /** killed by full-agent; valid and survived under baseline */
  | 'reverse'
  /** killed by one replay while the other cell is invalid_scenario / flaky / llm_error / not_run */
  | 'not_comparable';

export interface MaskingPair {
  defectId: string;
  scenarioId: string;
  kind: PairKind;
  baselineCell: Cell;
  fullAgentCell: Cell;
  /** Failure kinds of the killing runs in the baseline replay */
  baselineKillKinds: FailureKind[];
}

export interface MaskingResult {
  baselineFile: string;
  fullAgentFile: string;
  baselineConfiguration: string;
  fullAgentConfiguration: string;
  scenarioIds: string[];
  onlyInBaseline: string[];
  onlyInFullAgent: string[];
  validity: { baseline: Validity[]; fullAgent: Validity[] };
  defects: Array<{ defectId: string; baselineDetected: boolean; fullAgentDetected: boolean; status: 'masked' | 'reverse' | 'both' | 'neither' }>;
  /** Detected by baseline, not by full-agent */
  maskedDefects: string[];
  /** Detected by full-agent, not by baseline */
  reverseDefects: string[];
  pairs: MaskingPair[];
  /** Baseline kill kinds of the masked pairs */
  maskedKillKinds: Record<FailureKind, number>;
  counts: Record<PairKind, number>;
}

export function computeMasking(baseline: MatrixData, fullAgent: MatrixData): MaskingResult {
  const b = baseline.records.filter((r) => r.configuration === baseline.configuration);
  const f = fullAgent.records.filter((r) => r.configuration === fullAgent.configuration);
  const inF = new Set(fullAgent.scenarioIds);
  const inB = new Set(baseline.scenarioIds);
  const scenarioIds = baseline.scenarioIds.filter((id) => inF.has(id));
  const vb = new Map(scenarioIds.map((id) => [id, validityOf(b, id)]));
  const vf = new Map(scenarioIds.map((id) => [id, validityOf(f, id)]));

  const pairs: MaskingPair[] = [];
  const defects: MaskingResult['defects'] = [];
  for (const d of baseline.catalog) {
    let bDet = false;
    let fDet = false;
    for (const id of scenarioIds) {
      const cb = cellOf(b, vb.get(id)!, d.id);
      const cf = cellOf(f, vf.get(id)!, d.id);
      if (cb.cell === 'killed') bDet = true;
      if (cf.cell === 'killed') fDet = true;
      let kind: PairKind | null = null;
      if (cb.cell === 'killed' && cf.cell === 'killed') kind = 'both';
      else if (cb.cell === 'killed') kind = cf.cell === 'survived' ? 'masked' : 'not_comparable';
      else if (cf.cell === 'killed') kind = cb.cell === 'survived' ? 'reverse' : 'not_comparable';
      if (kind) pairs.push({ defectId: d.id, scenarioId: id, kind, baselineCell: cb.cell, fullAgentCell: cf.cell, baselineKillKinds: cb.kinds });
    }
    defects.push({
      defectId: d.id,
      baselineDetected: bDet,
      fullAgentDetected: fDet,
      status: bDet && !fDet ? 'masked' : !bDet && fDet ? 'reverse' : bDet ? 'both' : 'neither',
    });
  }
  const maskedKillKinds: Record<FailureKind, number> = { step: 0, assertion: 0 };
  for (const p of pairs.filter((x) => x.kind === 'masked')) for (const k of p.baselineKillKinds) maskedKillKinds[k]++;
  const counts: Record<PairKind, number> = { masked: 0, both: 0, reverse: 0, not_comparable: 0 };
  for (const p of pairs) counts[p.kind]++;
  return {
    baselineFile: baseline.file,
    fullAgentFile: fullAgent.file,
    baselineConfiguration: baseline.configuration,
    fullAgentConfiguration: fullAgent.configuration,
    scenarioIds,
    onlyInBaseline: baseline.scenarioIds.filter((id) => !inF.has(id)),
    onlyInFullAgent: fullAgent.scenarioIds.filter((id) => !inB.has(id)),
    validity: { baseline: [...vb.values()], fullAgent: [...vf.values()] },
    defects,
    maskedDefects: defects.filter((d) => d.status === 'masked').map((d) => d.defectId),
    reverseDefects: defects.filter((d) => d.status === 'reverse').map((d) => d.defectId),
    pairs,
    maskedKillKinds,
    counts,
  };
}

export function renderMaskingMarkdown(r: MaskingResult, title = 'RQ3 secondary analysis: self-healing masking (descriptive)'): string {
  const L: string[] = [];
  L.push(`# ${title}`, '');
  L.push(`- Plan amendment A6; descriptive only, no causal claim`);
  L.push(`- Baseline replay: \`${r.baselineFile}\` (configuration ${r.baselineConfiguration})`);
  L.push(`- Full-agent replay: \`${r.fullAgentFile}\` (configuration ${r.fullAgentConfiguration})`);
  L.push(`- Scenarios in both: ${r.scenarioIds.length}` + (r.onlyInBaseline.length || r.onlyInFullAgent.length ? ` (only baseline: ${r.onlyInBaseline.length}, only full-agent: ${r.onlyInFullAgent.length}; ignored)` : ''));
  L.push(
    `- Valid scenarios: baseline ${r.validity.baseline.filter((v) => v.valid).length}/${r.scenarioIds.length}, full-agent ${r.validity.fullAgent.filter((v) => v.valid).length}/${r.scenarioIds.length}`
  );
  L.push('');
  L.push('| Measure | Value |', '|---|---|');
  L.push(`| Defects masked (baseline detects, full-agent does not) | ${r.maskedDefects.length}${r.maskedDefects.length ? `: ${r.maskedDefects.join(', ')}` : ''} |`);
  L.push(`| Defects reverse (full-agent detects, baseline does not) | ${r.reverseDefects.length}${r.reverseDefects.length ? `: ${r.reverseDefects.join(', ')}` : ''} |`);
  L.push(`| Pairs masked / both / reverse / not comparable | ${r.counts.masked} / ${r.counts.both} / ${r.counts.reverse} / ${r.counts.not_comparable} |`);
  L.push(`| Baseline kill kinds of masked pairs | step ${r.maskedKillKinds.step}, assertion ${r.maskedKillKinds.assertion} |`);
  L.push('');
  const shown = r.pairs.filter((p) => p.kind !== 'both');
  if (shown.length) {
    L.push('| Defect | Scenario | Kind | Baseline cell | Full-agent cell | Baseline kill kinds |', '|---|---|---|---|---|---|');
    for (const p of shown) L.push(`| ${p.defectId} | ${p.scenarioId} | ${p.kind} | ${p.baselineCell} | ${p.fullAgentCell} | ${p.baselineKillKinds.join(', ') || '–'} |`);
    L.push('');
  }
  return L.join('\n') + '\n';
}
