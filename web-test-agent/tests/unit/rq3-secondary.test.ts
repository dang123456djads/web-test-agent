/**
 * Unit Tests – RQ3 secondary analysis: self-healing masking (src/rq3/secondary.ts)
 * Hand-built baseline and full-agent matrices; no stored results.
 */

import { CatalogDefect, MatrixData, RunRecord } from '../../src/rq3/analyze';
import { computeMasking, renderMaskingMarkdown } from '../../src/rq3/secondary';

const run = (config: string, id: string, d: string | null, verdicts: Array<'PASS' | 'FAIL'>, kind: 'step' | 'assertion' = 'assertion'): RunRecord[] =>
  verdicts.map((v, i) => ({ scenarioId: id, defectId: d, configuration: config, repeat: i + 1, verdict: v, failureKind: v === 'FAIL' ? kind : null }));

const catalog: CatalogDefect[] = [
  { id: 'btn_renamed', feature: 'login', trigger: 'happy_path' }, // baseline kills by a step failure; healing finds the button
  { id: 'wrong_text', feature: 'login', trigger: 'negative_input' }, // both kill by assertion
  { id: 'only_full', feature: 'login', trigger: 'happy_path' }, // full-agent kills, baseline survives
  { id: 'unstable', feature: 'login', trigger: 'happy_path' }, // baseline kills, full-agent flaky
  { id: 'none', feature: 'login', trigger: 'happy_path' },
];

const matrix = (file: string, configuration: string, records: RunRecord[]): MatrixData => ({
  file,
  configuration,
  catalog,
  scenarioIds: [...new Set(records.map((r) => r.scenarioId))],
  records,
});

const baseline = matrix('baseline.json', 'baseline', [
  ...run('baseline', 's1', null, ['PASS', 'PASS']),
  ...run('baseline', 's1', 'btn_renamed', ['FAIL', 'FAIL'], 'step'),
  ...run('baseline', 's1', 'wrong_text', ['FAIL', 'FAIL']),
  ...run('baseline', 's1', 'only_full', ['PASS', 'PASS']),
  ...run('baseline', 's1', 'unstable', ['FAIL', 'FAIL']),
  ...run('baseline', 's1', 'none', ['PASS', 'PASS']),
]);

const fullAgent = matrix('full.json', 'full-agent', [
  ...run('full-agent', 's1', null, ['PASS', 'PASS']),
  ...run('full-agent', 's1', 'btn_renamed', ['PASS', 'PASS']), // healed: the step no longer fails
  ...run('full-agent', 's1', 'wrong_text', ['FAIL', 'FAIL']),
  ...run('full-agent', 's1', 'only_full', ['FAIL', 'FAIL']),
  ...run('full-agent', 's1', 'unstable', ['FAIL', 'PASS']),
  ...run('full-agent', 's1', 'none', ['PASS', 'PASS']),
]);

describe('self-healing masking (plan A6)', () => {
  const r = computeMasking(baseline, fullAgent);

  it('a step-failure kill that healing turns into a pass is masked, with its kill kind', () => {
    expect(r.pairs.find((p) => p.defectId === 'btn_renamed')).toEqual({
      defectId: 'btn_renamed',
      scenarioId: 's1',
      kind: 'masked',
      baselineCell: 'killed',
      fullAgentCell: 'survived',
      baselineKillKinds: ['step', 'step'],
    });
    expect(r.maskedKillKinds).toEqual({ step: 2, assertion: 0 });
  });

  it('defect level: masked, reverse, both, neither', () => {
    expect(r.defects.map((d) => [d.defectId, d.status])).toEqual([
      ['btn_renamed', 'masked'],
      ['wrong_text', 'both'],
      ['only_full', 'reverse'],
      ['unstable', 'masked'],
      ['none', 'neither'],
    ]);
    expect(r.maskedDefects).toEqual(['btn_renamed', 'unstable']);
    expect(r.reverseDefects).toEqual(['only_full']);
  });

  it('a kill against a flaky / invalid cell is not comparable (not counted as masked)', () => {
    expect(r.pairs.find((p) => p.defectId === 'unstable')).toMatchObject({ kind: 'not_comparable', fullAgentCell: 'flaky' });
    expect(r.counts).toEqual({ masked: 1, both: 1, reverse: 1, not_comparable: 1 });
  });

  it('validity is computed inside each replay; a scenario invalid under full-agent makes its kills not comparable', () => {
    const invalidFull = matrix('full2.json', 'full-agent', [
      ...run('full-agent', 's1', null, ['PASS', 'FAIL']),
      ...run('full-agent', 's1', 'btn_renamed', ['PASS', 'PASS']),
    ]);
    const x = computeMasking(baseline, invalidFull);
    expect(x.validity.fullAgent[0]).toMatchObject({ valid: false });
    expect(x.pairs.find((p) => p.defectId === 'btn_renamed')).toMatchObject({ kind: 'not_comparable', fullAgentCell: 'invalid_scenario' });
    expect(x.maskedDefects).toEqual(expect.arrayContaining(['btn_renamed']));
  });

  it('identical replays mask nothing (the smoke-test case)', () => {
    const same = computeMasking(baseline, { ...baseline, file: 'same.json' });
    expect(same.maskedDefects).toEqual([]);
    expect(same.reverseDefects).toEqual([]);
    expect(same.counts.masked + same.counts.reverse + same.counts.not_comparable).toBe(0);
  });

  it('only scenarios present in both matrices are compared', () => {
    const extra = matrix('full3.json', 'full-agent', [...fullAgent.records, ...run('full-agent', 's9', null, ['PASS'])]);
    const x = computeMasking(baseline, extra);
    expect(x.scenarioIds).toEqual(['s1']);
    expect(x.onlyInFullAgent).toEqual(['s9']);
  });

  it('renders a descriptive report', () => {
    const md = renderMaskingMarkdown(r);
    expect(md).toMatch(/descriptive only, no causal claim/);
    expect(md).toMatch(/Defects masked \(baseline detects, full-agent does not\) \| 2: btn_renamed, unstable/);
    expect(md).toMatch(/Baseline kill kinds of masked pairs \| step 2, assertion 0/);
  });
});
