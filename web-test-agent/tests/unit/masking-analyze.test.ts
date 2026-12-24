/**
 * Unit Tests – masking experiment (docs/rq3-addendum-v1.11-masking.md)
 * Hand-built records; no browser, no stored results, no real healing outcome.
 */

import { analyzeMasking, checkComplete, conditionsFor, controlsUsed, decide, MaskingConfig, MaskingRecord, renderMasking, ScenarioRef } from '../../src/masking/analyze';
import { conditionId, CONTROLS, parseCondition } from '../../src/masking/operators';

type V = 'PASS' | 'step' | 'assertion';
const rec = (scenarioId: string, defectId: string | null, configuration: MaskingConfig, verdicts: V[], extra: Partial<MaskingRecord> = {}): MaskingRecord[] =>
  verdicts.map((v, i) => ({
    scenarioId, defectId, configuration, repeat: i + 1,
    verdict: v === 'PASS' ? 'PASS' : 'FAIL', failureKind: v === 'PASS' ? null : v, healedSteps: [], touched: [], ...extra,
  }));

const S = (id: string, ...controls: string[]): ScenarioRef => ({ id, locators: controls.map((c) => `#${c}`) });
/** Clean page passes; without healing every condition stops at the missing control */
const base = (s: ScenarioRef): MaskingRecord[] => [
  ...rec(s.id, null, 'baseline', ['PASS', 'PASS']),
  ...rec(s.id, null, 'full-agent', ['PASS', 'PASS']),
  ...conditionsFor(s).flatMap((c) => rec(s.id, conditionId(c), 'baseline', ['step', 'step'])),
];
const outcomes = (r: ReturnType<typeof analyzeMasking>) => Object.fromEntries(r.pairs.map((p) => [`${p.scenarioId} ${p.condition}`, p.outcome]));

describe('masking: which pairs are run', () => {
  it('one pair per control the scenario uses, for every operator', () => {
    expect(controlsUsed(S('a', 'logout-btn', 'email', 'email'))).toEqual(['email', 'logout-btn']);
    expect(conditionsFor(S('a', 'email')).map(conditionId)).toEqual(['missing:email', 'dead_twin:email', 'renamed:email']);
  });

  it('refuses a locator or condition outside the registered list', () => {
    expect(() => controlsUsed({ id: 'a', locators: ['.btn'] })).toThrow(/not one of the registered controls/);
    expect(() => parseCondition('missing:nothing')).toThrow(/Unknown condition/);
    expect(parseCondition('dead_twin:login-btn')).toEqual({ operator: 'dead_twin', control: 'login-btn' });
  });
});

describe('masking: outcome of a pair', () => {
  const s1 = S('s1', 'about-link');
  const s2 = S('s2', 'about-link');

  it('masked only when every repeat passes with healing; says where the action went', () => {
    const r = analyzeMasking([s1, s2], [
      ...base(s1), ...base(s2),
      ...rec('s1', 'missing:about-link', 'full-agent', ['PASS', 'PASS'], { touched: ['settings-link'], healedSteps: [{ order: 1, original: '#about-link', healed: '#settings-link' }] }),
      ...rec('s1', 'dead_twin:about-link', 'full-agent', ['PASS', 'PASS'], { touched: ['about-link~twin'] }),
      ...rec('s1', 'renamed:about-link', 'full-agent', ['PASS', 'PASS']),
      ...rec('s2', 'missing:about-link', 'full-agent', ['step', 'step']),
      ...rec('s2', 'dead_twin:about-link', 'full-agent', ['assertion', 'assertion']),
      ...rec('s2', 'renamed:about-link', 'full-agent', ['step', 'step']),
    ]);
    expect(outcomes(r)).toEqual({
      's1 missing:about-link': 'masked', 's1 dead_twin:about-link': 'masked', 's1 renamed:about-link': 'saved',
      's2 missing:about-link': 'caught_step', 's2 dead_twin:about-link': 'caught_assertion', 's2 renamed:about-link': 'not_saved',
    });
    expect(r.pairs.filter((p) => p.outcome === 'masked').map((p) => p.maskedBy)).toEqual(['wrong_control', 'dead_twin']);
    expect(r.operators[0].touchedDefects).toEqual(['missing:about-link']);
    expect(r.operators[0].lostDefects).toEqual([]); // s2 still catches it
    expect(decide(r)).toBe('pairs_only');
    expect(renderMasking('T', r)).toContain('1 cặp: `missing: #about-link -> #settings-link`');
  });

  it('a defect no other scenario catches is lost', () => {
    const r = analyzeMasking([s1], [
      ...base(s1),
      ...rec('s1', 'missing:about-link', 'full-agent', ['PASS', 'PASS']),
      ...rec('s1', 'dead_twin:about-link', 'full-agent', ['step', 'step']),
      ...rec('s1', 'renamed:about-link', 'full-agent', ['PASS', 'PASS']),
    ]);
    expect(r.operators.map((o) => o.lostDefects)).toEqual([['missing:about-link'], [], []]);
    expect(decide(r)).toBe('defects_lost');
  });

  it('flaky, invalid here and "did not fail without healing" are not comparable, never masked', () => {
    const flaky = analyzeMasking([s1], [...base(s1), ...rec('s1', 'missing:about-link', 'full-agent', ['PASS', 'step']), ...rec('s1', 'dead_twin:about-link', 'full-agent', ['step', 'step']), ...rec('s1', 'renamed:about-link', 'full-agent', ['PASS', 'PASS'])]);
    expect(outcomes(flaky)['s1 missing:about-link']).toBe('not_comparable');
    expect(flaky.flakyCells).toBe(1);
    expect(decide(flaky)).toBe('undecided'); // half of the defect pairs say nothing

    const invalid = analyzeMasking([s1], [
      ...base(s1).filter((r) => !(r.defectId === null && r.configuration === 'full-agent')),
      ...rec('s1', null, 'full-agent', ['PASS', 'step']),
      ...conditionsFor(s1).flatMap((c) => rec('s1', conditionId(c), 'full-agent', ['PASS', 'PASS'])),
    ]);
    expect(invalid.invalidHere).toEqual(['s1']);
    expect(new Set(Object.values(outcomes(invalid)))).toEqual(new Set(['not_comparable']));

    const noKill = analyzeMasking([s1], conditionsFor(s1).flatMap((c) => rec('s1', conditionId(c), 'baseline', ['PASS', 'PASS']).concat(rec('s1', conditionId(c), 'full-agent', ['PASS', 'PASS']))).concat(rec('s1', null, 'baseline', ['PASS', 'PASS']), rec('s1', null, 'full-agent', ['PASS', 'PASS'])));
    expect(noKill.operators[0].outcomes.masked).toBe(0);
  });

  it('not seen: healing saves renamed controls and hides nothing', () => {
    const r = analyzeMasking([s1], [
      ...base(s1),
      ...rec('s1', 'missing:about-link', 'full-agent', ['step', 'step']),
      ...rec('s1', 'dead_twin:about-link', 'full-agent', ['assertion', 'assertion']),
      ...rec('s1', 'renamed:about-link', 'full-agent', ['PASS', 'PASS']),
    ]);
    expect(decide(r)).toBe('not_seen');
    expect(renderMasking('T', r)).toContain('Không thấy lỗi bị che');
  });
});

describe('masking: completeness', () => {
  const s = S('s1', 'email');
  const all = [...base(s), ...conditionsFor(s).flatMap((c) => rec('s1', conditionId(c), 'full-agent', ['step', 'step']))];
  it('accepts the full plan, stops on a missing, doubled or unplanned run', () => {
    expect(() => checkComplete([s], all, 2)).not.toThrow();
    expect(() => checkComplete([s], all.slice(1), 2)).toThrow(/found 0/);
    expect(() => checkComplete([s], [...all, all[0]], 2)).toThrow(/found 2/);
    expect(() => checkComplete([s], [...all, ...rec('s1', 'missing:logout-btn', 'baseline', ['step'])], 2)).toThrow(/planned/);
  });
  it('lists 13 controls', () => expect(new Set(CONTROLS).size).toBe(13));
});
