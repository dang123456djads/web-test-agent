/**
 * Unit Tests – RQ3 analysis (src/rq3/analyze.ts, analyze-load.ts)
 * Small hand-built fixtures; no stored results, no browser.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  analyzeSet,
  applyManualAudit,
  CatalogDefect,
  classifyM5,
  manualAuditTemplate,
  GeneratedScenario,
  GenerationUnit,
  labelMiss,
  MatrixData,
  RunRecord,
  ScenarioSet,
  validityOf,
  Validity,
  weakOracle,
} from '../../src/rq3/analyze';
import { loadScenarioSets } from '../../src/rq3/analyze-load';
import { uniqueTempDir } from '../helpers/temp-dir';

// ─── Fixture builders ─────────────────────────────────────────

function sc(
  key: string,
  o: { accepted?: boolean; category: string; targets: string[]; assertions?: Array<{ type: string; target?: string; expected?: string }>; flags?: string[]; conf?: string }
): GeneratedScenario {
  const accepted = o.accepted ?? true;
  return {
    key,
    scenarioId: accepted ? key : null,
    accepted,
    category: o.category,
    steps: o.targets.map((t, i) => ({ order: i + 1, type: 'click', target: t })),
    assertions: o.assertions ?? [{ type: 'element_visible', target: '#dashboard-page' }],
    validationFlags: o.flags ?? [],
    oracleConfidence: o.conf ?? 'high',
  };
}

const clean = (id: string, verdicts: Array<'PASS' | 'FAIL'>): RunRecord[] =>
  verdicts.map((v, i) => ({ scenarioId: id, defectId: null, configuration: 'baseline', repeat: i + 1, verdict: v, failureKind: v === 'FAIL' ? 'assertion' : null }));
const under = (id: string, d: string, verdicts: Array<'PASS' | 'FAIL'>, kind: 'step' | 'assertion' = 'assertion'): RunRecord[] =>
  verdicts.map((v, i) => ({ scenarioId: id, defectId: d, configuration: 'baseline', repeat: i + 1, verdict: v, failureKind: v === 'FAIL' ? kind : null }));

const unit = (specId: string, generation: number, scenarios: GeneratedScenario[], extra: Partial<GenerationUnit> = {}): GenerationUnit => ({
  key: `set/${specId}/r${generation}`,
  specId,
  generation,
  status: 'completed',
  servedModelVersion: 'model-a',
  date: '2026-11-05',
  scenarios,
  rawMissing: false,
  ...extra,
});

const set = (units: GenerationUnit[], expectedSpecIds: string[] = ['login', 'nav']): ScenarioSet => ({
  name: 'fixture-v1',
  layout: 'rq3',
  dir: '/fixture',
  expectedSpecIds,
  units,
  invalidUnits: [],
  notes: [],
});

const matrix = (catalog: CatalogDefect[], records: RunRecord[], storedDetected?: number): MatrixData => ({
  file: 'fixture.json',
  configuration: 'baseline',
  catalog,
  scenarioIds: [...new Set(records.map((r) => r.scenarioId))],
  records,
  storedDetected,
});

const D = (id: string, feature: string, trigger: string): CatalogDefect => ({ id, feature, trigger });

// ─── Labels M1..M5 ───────────────────────────────────────────

describe('miss labels (plan section 4, order M1, M3, M4, M2, then M5a / M5b / M5?)', () => {
  const posLogin = sc('pos-login', { category: 'positive', targets: ['#email', '#password', '#login-btn'] });
  const negWeak = sc('neg-weak', { category: 'negative_invalid_input', targets: ['#email', '#login-btn'], assertions: [{ type: 'no_error' }] });
  const rejectedRole = sc('rej-role', { accepted: false, category: 'positive', targets: ['#login-btn', '#role-select'] });
  const invalidCounter = sc('inv-counter', { category: 'positive', targets: ['#login-btn', '#increment-btn'] });
  const flakyNav = sc('flaky-nav', { category: 'positive', targets: ['#login-btn', 'text=About'], assertions: [{ type: 'no_error' }] });

  const catalog = [
    D('killed_one', 'login', 'happy_path'),
    D('logout_miss', 'logout', 'happy_path'), // M1: nothing touches logout
    D('role_miss', 'role', 'happy_path'), // M3a: only a rejected scenario touches it
    D('counter_miss', 'counter', 'happy_path'), // M3b: touched only by a scenario invalid on clean
    D('nav_miss', 'navigation', 'happy_path'), // M4: the valid touching scenario is flaky under it (weak oracle too: M4 wins)
    D('weak_miss', 'login', 'negative_input'), // M2: survived, only no_error
    D('off_miss', 'login', 'happy_path'), // M5: survived with element_visible
    D('wrongcat_miss', 'logout', 'negative_input'), // M1 by category
  ];
  const records = [
    ...clean('pos-login', ['PASS', 'PASS', 'PASS']),
    ...clean('neg-weak', ['PASS', 'PASS', 'PASS']),
    ...clean('inv-counter', ['PASS', 'FAIL', 'PASS']),
    ...clean('flaky-nav', ['PASS', 'PASS', 'PASS']),
    ...under('pos-login', 'killed_one', ['FAIL', 'FAIL', 'FAIL']),
    ...['logout_miss', 'role_miss', 'counter_miss', 'weak_miss', 'off_miss', 'wrongcat_miss', 'nav_miss'].flatMap((d) =>
      ['pos-login', 'neg-weak', 'inv-counter'].flatMap((id) => under(id, d, ['PASS', 'PASS', 'PASS']))
    ),
    ...under('flaky-nav', 'nav_miss', ['FAIL', 'PASS', 'FAIL']),
    ...['killed_one', 'logout_miss', 'role_miss', 'counter_miss', 'weak_miss', 'off_miss', 'wrongcat_miss'].flatMap((d) => under('flaky-nav', d, ['PASS', 'PASS', 'PASS'])),
    ...under('neg-weak', 'killed_one', ['PASS', 'PASS', 'PASS']),
    ...under('inv-counter', 'killed_one', ['PASS', 'PASS', 'PASS']),
  ];
  const a = analyzeSet(set([unit('login', 1, [posLogin, negWeak, rejectedRole, invalidCounter]), unit('nav', 1, [flakyNav])]), matrix(catalog, records));
  const label = (d: string) => a.union.misses.find((m) => m.defectId === d);

  it('M1: no generated scenario touches the feature', () => {
    expect(label('logout_miss')).toMatchObject({ label: 'M1', evidence: { touching: [], E: [] } });
  });

  it('M1 by category: the feature is touched only by scenarios of another category', () => {
    const extra = sc('pos-logout', { category: 'positive', targets: ['#logout-btn'] });
    const validity = new Map<string, Validity>([['pos-logout', validityOf(clean('pos-logout', ['PASS']), 'pos-logout')]]);
    const m = labelMiss(D('x', 'logout', 'negative_input'), [extra], validity, clean('pos-logout', ['PASS']));
    expect(m.label).toBe('M1');
    expect(m.evidence.touching).toEqual([expect.objectContaining({ key: 'pos-logout', categoryMatches: false, token: 'logout-btn' })]);
  });

  it('M3a: only a rejected scenario touches the feature (M1 does not apply: the rejected one counts as generated)', () => {
    expect(label('role_miss')).toMatchObject({ label: 'M3', evidence: { sub: 'M3a', E: ['rej-role'], A: [] } });
  });

  it('M3b: touched by an accepted scenario that is not valid on the clean build (false alarm)', () => {
    expect(label('counter_miss')).toMatchObject({ label: 'M3', evidence: { sub: 'M3b', A: [{ scenarioId: 'inv-counter', cleanPasses: 2, cleanRuns: 3, valid: false }] } });
  });

  it('M4 before M2: the only valid touching scenario is flaky under the defect, although its oracle is weak', () => {
    const m = label('nav_miss')!;
    expect(m.label).toBe('M4');
    expect(m.evidence.V).toEqual([{ scenarioId: 'flaky-nav', cell: 'flaky' }]);
    expect(weakOracle(flakyNav).weak).toBe(true);
  });

  it('M2: every surviving valid touching scenario has a weak oracle (only no_error)', () => {
    const m = label('weak_miss')!;
    expect(m.label).toBe('M2');
    expect(m.evidence.survivedOracles).toEqual([expect.objectContaining({ scenarioId: 'neg-weak', weak: true, weakReasons: ['only no_error assertions'] })]);
  });

  it('M5a (happy_path): a surviving valid touching scenario has a non-weak oracle (one weak and one non-weak survivor is M5a, not M2)', () => {
    const m = label('off_miss')!;
    expect(m.label).toBe('M5a');
    expect(m.evidence.m5?.rule).toMatch(/^happy_path:/);
    expect(m.evidence.survivedOracles).toEqual([
      expect.objectContaining({ scenarioId: 'pos-login', weak: false, assertions: [{ type: 'element_visible', target: '#dashboard-page' }] }),
      expect.objectContaining({ scenarioId: 'flaky-nav', weak: true }),
    ]);
  });

  it('M3 before M2: an accepted touching scenario that is invalid AND weak is M3', () => {
    const s = sc('inv-weak', { category: 'positive', targets: ['#login-btn'], assertions: [{ type: 'no_error' }] });
    const recs = [...clean('inv-weak', ['FAIL']), ...under('inv-weak', 'd', ['PASS'])];
    const validity = new Map([['inv-weak', validityOf(recs, 'inv-weak')]]);
    expect(labelMiss(D('d', 'login', 'happy_path'), [s], validity, recs).label).toBe('M3');
  });

  it('weak oracle also from flags or low confidence; no assertion at all counts as weak (amendment A4)', () => {
    expect(weakOracle(sc('a', { category: 'positive', targets: [], flags: ['outcome_unobservable'] })).reasons).toEqual(['flag outcome_unobservable']);
    expect(weakOracle(sc('b', { category: 'positive', targets: [], conf: 'low' })).reasons).toEqual(['oracleConfidence low']);
    expect(weakOracle(sc('c', { category: 'positive', targets: [], assertions: [] })).reasons).toEqual(['no assertions']);
  });

  it('every trigger of the catalog maps to categories (amendment A1); an unknown trigger stops the analysis', () => {
    for (const t of ['alternate_path', 'multi_step', 'specific_data']) {
      const m = labelMiss(D('x', 'logout', t), [sc('n', { category: 'negative_empty', targets: ['#logout-btn'] })], new Map(), []);
      expect(m.evidence.matchingCategories).toBe('any');
      expect(m.evidence.note).toMatch(/not computed/);
    }
    expect(() => labelMiss(D('x', 'login', 'telepathy'), [sc('n', { category: 'positive', targets: ['#email'] })], new Map(), [])).toThrow(
      /trigger "telepathy" is not in the plan's tables/
    );
  });

  it('kills, validity and false alarms', () => {
    expect(a.union.defects.find((d) => d.defectId === 'killed_one')).toMatchObject({ detected: true, killedBy: ['pos-login'], killKinds: { step: 0, assertion: 3 } });
    expect(a.scenarios).toEqual({ generated: 5, accepted: 4, run: 4, valid: 3, falseAlarms: 1 });
    expect(a.falseAlarmRate).toBeCloseTo(0.25);
    expect(a.validScenarioRate).toBeCloseTo(0.75);
    expect(a.acceptanceRate).toBeCloseTo(0.8);
    expect(a.union).toMatchObject({ detected: 1, total: 8 });
  });
});

// ─── Union vs per generation, partial repeats ─────────────────

describe('DDR_union vs DDR_per_generation', () => {
  const catalog = [D('d1', 'login', 'happy_path'), D('d2', 'login', 'happy_path')];
  const g1 = sc('g1-pos', { category: 'positive', targets: ['#login-btn'] });
  const g2 = sc('g2-pos', { category: 'positive', targets: ['#login-btn'] });
  const g3 = sc('g3-pos', { category: 'positive', targets: ['#login-btn'] });
  const navOf = (g: number) => sc(`g${g}-nav`, { category: 'positive', targets: ['#about-link'] });
  const records = [
    ...['g1-pos', 'g2-pos', 'g3-pos', 'g1-nav', 'g2-nav', 'g3-nav'].flatMap((id) => clean(id, ['PASS', 'PASS'])),
    ...under('g1-pos', 'd1', ['FAIL', 'FAIL']),
    ...under('g2-pos', 'd1', ['PASS', 'PASS']),
    ...under('g2-pos', 'd2', ['FAIL', 'FAIL'], 'step'),
    ...under('g1-pos', 'd2', ['PASS', 'PASS']),
    ...under('g3-pos', 'd1', ['FAIL', 'FAIL']),
    ...under('g3-pos', 'd2', ['FAIL', 'FAIL']),
    ...['g1-nav', 'g2-nav', 'g3-nav'].flatMap((id) => [...under(id, 'd1', ['PASS', 'PASS']), ...under(id, 'd2', ['PASS', 'PASS'])]),
  ];
  // Generation 3 lacks the "nav" spec: partial, excluded (plan section 7)
  const s = set([unit('login', 1, [g1]), unit('nav', 1, [navOf(1)]), unit('login', 2, [g2]), unit('nav', 2, [navOf(2)]), unit('login', 3, [g3])]);
  const a = analyzeSet(s, matrix(catalog, records));

  it('union counts a defect killed in any complete generation; each generation only its own', () => {
    expect(a.union).toMatchObject({ detected: 2, total: 2 });
    expect(a.perGeneration.map((p) => [p.scope, p.detected])).toEqual([
      ['generation 1', 1],
      ['generation 2', 1],
    ]);
    expect(a.ddrPerGeneration).toEqual({ mean: 0.5, min: 0.5, max: 0.5, n: 2 });
    expect(a.killKinds).toEqual({ step: 2, assertion: 2 });
  });

  it('reports a partial generation and excludes it (n = generations actually complete)', () => {
    expect(a.generations.map((g) => [g.generation, g.complete])).toEqual([
      [1, true],
      [2, true],
      [3, false],
    ]);
    expect(a.excludedGenerations).toEqual([3]);
    expect(a.union.scenarioIds).not.toContain('g3-pos');
    expect(a.notes.join('\n')).toMatch(/Generation\(s\) 3 lack specs and are excluded/);
  });

  it('reports the repeats actually present', () => {
    expect(a.repeatsPresent).toEqual({ clean: [1, 2], defect: [1, 2] });
    expect(a.notes.join('\n')).toMatch(/The matrix has 2 clean repeat\(s\); the plan asks for 3/);
  });

  it('stratifies by served model version and date', () => {
    const s2 = set([unit('login', 1, [g1]), unit('nav', 1, [navOf(1)]), unit('login', 2, [g2], { servedModelVersion: 'model-b', date: '2026-11-06' }), unit('nav', 2, [navOf(2)], { servedModelVersion: 'model-b', date: '2026-11-06' })]);
    const b = analyzeSet(s2, matrix(catalog, records));
    expect(b.strata.map((x) => [x.servedModelVersion, x.date, x.generations, x.detected])).toEqual([
      ['model-a', '2026-11-05', [1], 1],
      ['model-b', '2026-11-06', [2], 1],
    ]);
  });
});

// ─── Loaders: both layouts, invalid_quota, missing independent ─

describe('loading stored scenario folders', () => {
  const testCase = (name: string, targets: string[]) => ({
    id: 'tc',
    name,
    description: name,
    startUrl: 'file:///x',
    preconditions: [],
    steps: targets.map((t, i) => ({ order: i + 1, action: { id: `a${i}`, type: 'click', target_description: t }, locator: t })),
    assertions: [{ type: 'element_visible', target: '#message', description: 'x' }],
    metadata: { generatedAt: '2026-10-22T03:28:19.392Z', tags: ['positive'] },
  });
  const rawAnswer = JSON.stringify({
    scenarios: [
      { name: 'ok', category: 'positive', steps: [{ order: 1, action: { type: 'click', target_description: '#login-btn' } }], assertions: [], oracle_confidence: 'high', validationFlags: [] },
      { name: 'rejected', category: 'negative_empty', steps: [{ order: 1, action: { type: 'click', target_description: '#logout-btn' } }], assertions: [], oracle_confidence: 'low', validationFlags: ['weak_oracle'] },
    ],
  });

  it('flat layout: groups by raw answer, keeps rejected scenarios from it', () => {
    const dir = uniqueTempDir('rq3-flat');
    fs.mkdirSync(dir, { recursive: true });
    try {
      fs.writeFileSync(path.join(dir, 'aaa.json'), JSON.stringify({ id: 'aaa', category: 'generated', mutation: null, testCase: testCase('ok', ['#login-btn']) }));
      fs.writeFileSync(path.join(dir, 'aaa.meta.json'), JSON.stringify({ rawResponse: rawAnswer, modelVersion: 'm1', generatedAt: '2026-10-22T03:28:19.392Z', validationFlags: [], oracleConfidence: 'high' }));
      const { sets } = loadScenarioSets(dir);
      expect(sets).toHaveLength(1);
      expect(sets[0]).toMatchObject({ layout: 'flat', expectedSpecIds: [] });
      expect(sets[0].units).toHaveLength(1);
      expect(sets[0].units[0].scenarios.map((s) => [s.key, s.accepted, s.category])).toEqual([
        ['aaa', true, 'positive'],
        ['flat/g1#1', false, 'negative_empty'],
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('generated-rq3 layout: units by spec / repeat, invalid_quota attempts listed and excluded, independent set absent', () => {
    const root = uniqueTempDir('rq3-root');
    const version = path.join(root, 'demo-site-v1');
    const unitDir = path.join(version, 'login', 'r1');
    fs.mkdirSync(unitDir, { recursive: true });
    try {
      fs.writeFileSync(path.join(unitDir, 'sid-1.json'), JSON.stringify({ id: 'sid-1', category: 'generated', mutation: null, testCase: testCase('ok', ['#login-btn']) }));
      fs.writeFileSync(path.join(unitDir, 'sid-1.meta.json'), JSON.stringify({ rawResponse: rawAnswer }));
      fs.writeFileSync(
        path.join(unitDir, '_run.meta.json'),
        JSON.stringify({
          status: 'completed',
          generatedAt: '2026-11-05T01:00:00.000Z',
          servedModelVersion: 'gemini-x-001',
          runRecordFile: path.join(root, 'missing-record.json'),
          verdicts: [
            { scenarioId: 'sid-1', accepted: true, validationFlags: [], oracleConfidence: 'high' },
            { scenarioId: 'sid-2', accepted: false, validationFlags: ['weak_oracle'], oracleConfidence: 'low' },
          ],
        })
      );
      fs.writeFileSync(
        path.join(version, '_runs.jsonl'),
        [
          JSON.stringify({ specId: 'login', repeat: 1, status: 'completed' }),
          JSON.stringify({ specId: 'counter', repeat: 1, status: 'invalid_quota', error: '429' }),
          JSON.stringify({ specId: 'register', repeat: 1, status: 'invalid_truncated', error: 'MAX_TOKENS' }),
        ].join('\n') + '\n'
      );
      const { sets, messages } = loadScenarioSets(root, path.join(root, 'no-specs'));
      expect(sets.map((s) => s.name)).toEqual(['demo-site-v1']);
      const s = sets[0];
      expect(s.units.map((u) => [u.specId, u.generation, u.servedModelVersion, u.date])).toEqual([['login', 1, 'gemini-x-001', '2026-11-05']]);
      expect(s.units[0].scenarios.map((x) => [x.key, x.accepted, x.category, x.oracleConfidence])).toEqual([
        ['sid-1', true, 'positive', 'high'],
        ['demo-site-v1/login/r1#1', false, 'negative_empty', 'low'],
      ]);
      expect(s.invalidUnits).toEqual([
        expect.objectContaining({ specId: 'counter', repeat: 1, status: 'invalid_quota' }),
        expect.objectContaining({ specId: 'register', repeat: 1, status: 'invalid_truncated' }), // plan A12
      ]);
      expect(messages).toEqual(
        expect.arrayContaining([expect.stringMatching(/demo-site-independent-v1 is absent .*skipped \(the independent set has not been written yet\)/)])
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

// ─── M5 split (plan v1.2) ─────────────────────────────────────

describe('M5 split: M5a / M5b / M5? from stored data only', () => {
  const step = (type: string, target: string, value?: string) => ({ type, target, value });
  const survivor = (key: string, category: string, steps: Array<{ type: string; target: string; value?: string }>) => ({
    ...sc(key, { category, targets: [] }),
    steps: steps.map((s, i) => ({ order: i + 1, ...s })),
  });
  const login = [step('fill', '#email', 'admin@example.com'), step('fill', '#password', 'x'), step('click', '#login-btn')];

  it('alternate_path: M5b when no survivor uses a non-default action, M5? when one does', () => {
    const d = D('alt', 'login', 'alternate_path');
    expect(classifyM5(d, [survivor('s1', 'positive', login)]).label).toBe('M5b');
    const withPress = classifyM5(d, [survivor('s1', 'positive', [...login.slice(0, 2), step('press', '#password', 'Enter')])]);
    expect(withPress).toMatchObject({ label: 'M5?', survivors: [{ nonDefaultActions: ['press'] }] });
  });

  it('multi_step: M5b when every survivor has fewer than 2 steps on non-login features, M5? otherwise', () => {
    const d = D('multi', 'navigation', 'multi_step');
    expect(classifyM5(d, [survivor('s1', 'positive', [...login, step('click', '#about-link')])]).label).toBe('M5b');
    const path = classifyM5(d, [survivor('s1', 'positive', [...login, step('click', '#settings-link'), step('click', '#settings-back-btn')])]);
    expect(path).toMatchObject({ label: 'M5?', survivors: [{ nonLoginFeatureSteps: 2 }] });
  });

  it('specific_data: M5b when no survivor enters data on the feature, M5? when one does', () => {
    const d = D('data', 'role', 'specific_data');
    expect(classifyM5(d, [survivor('s1', 'positive', [...login, step('click', '#role-select')])]).label).toBe('M5b');
    expect(classifyM5(d, [survivor('s1', 'positive', [...login, step('select', '#role-select', 'tester')])]).label).toBe('M5?');
  });

  it('negative_input: always M5? (the input that exposes the defect is not stored)', () => {
    const r = classifyM5(D('neg', 'login', 'negative_input'), [survivor('s1', 'negative_invalid_input', login)]);
    expect(r.label).toBe('M5?');
    expect(r.rule).toMatch(/needed input is not stored/);
  });

  it('happy_path: M5a', () => {
    expect(classifyM5(D('hp', 'login', 'happy_path'), [survivor('s1', 'positive', login)]).label).toBe('M5a');
  });

  it('does not use the defect id: same feature and trigger, different ids, same label', () => {
    const s = [survivor('s1', 'positive', login)];
    expect(classifyM5(D('enter_key_ignored', 'login', 'alternate_path'), s).label).toBe(classifyM5(D('anything_else', 'login', 'alternate_path'), s).label);
  });

  it('order: the split only applies after M2 (all-weak survivors stay M2, never M5b)', () => {
    const weak = { ...survivor('w1', 'positive', login), assertions: [{ type: 'no_error' }] };
    const recs = [...clean('w1', ['PASS']), ...under('w1', 'alt', ['PASS'])];
    const validity = new Map([['w1', validityOf(recs, 'w1')]]);
    expect(labelMiss(D('alt', 'login', 'alternate_path'), [weak], validity, recs).label).toBe('M2');
    const strong = survivor('s1', 'positive', login);
    const recs2 = [...clean('s1', ['PASS']), ...under('s1', 'alt', ['PASS'])];
    expect(labelMiss(D('alt', 'login', 'alternate_path'), [strong], new Map([['s1', validityOf(recs2, 's1')]]), recs2).label).toBe('M5b');
  });
});

describe('manual audit of M5? labels', () => {
  const neg = { ...sc('neg-1', { category: 'negative_invalid_input', targets: ['#email', '#password', '#login-btn'] }) };
  const catalog = [{ ...D('neg_miss', 'login', 'negative_input'), title: 'T', expectedBehavior: 'E', defectiveBehavior: 'X' }];
  const records = [...clean('neg-1', ['PASS']), ...under('neg-1', 'neg_miss', ['PASS'])];
  const build = () => analyzeSet(set([unit('login', 1, [neg])], ['login']), matrix(catalog, records));

  it('writes a template entry per M5? label with the defect prose and the survivors', () => {
    const a = build();
    expect(a.union.misses[0].label).toBe('M5?');
    const tpl = manualAuditTemplate(a, catalog, new Map([['neg-1', neg]]));
    expect(tpl.entries.map((e) => [e.scope, e.defectId, e.decision])).toEqual([
      ['union', 'neg_miss', null],
      ['generation 1', 'neg_miss', null],
    ]);
    expect(tpl.entries[0]).toMatchObject({ defect: { expectedBehavior: 'E', defectiveBehavior: 'X' }, survivors: [{ scenarioId: 'neg-1' }] });
  });

  it('applies a decision and records the auditor; the automatic label is kept', () => {
    const a = applyManualAudit(build(), [{ scope: 'union', defectId: 'neg_miss', decision: 'M5b', rationale: 'no scenario leaves the password empty', auditor: 'Reviewer A', date: '2026-11-06' }]);
    expect(a.union.misses[0]).toMatchObject({ label: 'M5b', autoLabel: 'M5?', manual: { auditor: 'Reviewer A', date: '2026-11-06' } });
    expect(a.perGeneration[0].misses[0].label).toBe('M5?');
  });

  it('rejects incomplete or mismatched decisions', () => {
    const ok = { scope: 'union', defectId: 'neg_miss', decision: 'M5a' as const, rationale: 'r', auditor: 'A', date: '2026-11-06' };
    expect(() => applyManualAudit(build(), [{ ...ok, auditor: ' ' }])).toThrow(/auditor is required/);
    expect(() => applyManualAudit(build(), [{ ...ok, date: '6/11/2026' }])).toThrow(/date must be YYYY-MM-DD/);
    expect(() => applyManualAudit(build(), [{ ...ok, decision: 'M5' as any }])).toThrow(/decision must be M5a or M5b/);
    expect(() => applyManualAudit(build(), [{ ...ok, defectId: 'other' }])).toThrow(/there is no M5\? label/);
  });
});

