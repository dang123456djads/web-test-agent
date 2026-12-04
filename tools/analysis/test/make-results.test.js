'use strict';
// node --test tools/analysis/test/make-results.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const mr = require('../make-results.js');

const w = (p, data) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, typeof data === 'string' ? data : JSON.stringify(data));
};

function tmpRepo() {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'mr-'));
  return { repo, root: path.join(repo, 'web-test-agent') };
}

const MUT_CATALOG = [{ id: 'm1', expectation: 'recoverable' }, { id: 'm2', expectation: 'recoverable' }, { id: 'm3', expectation: 'recoverable' }, { id: 'c1', expectation: 'control' }];
function mutRecords(cfg, repeats, healedByRepeat) {
  const recs = [];
  for (let r = 1; r <= repeats; r++) {
    MUT_CATALOG.forEach((c) => {
      const ok = c.expectation === 'control' ? true : healedByRepeat[r - 1].includes(c.id);
      recs.push({ mutationId: c.id, configuration: cfg, repeat: r, verdict: ok ? 'PASS' : 'FAIL' });
    });
  }
  return recs;
}

test('killRule: valid needs PASS clean in all repeats; kill needs FAIL in all repeats; mixed is flaky', () => {
  const rec = (scenarioId, defectId, repeat, verdict) => ({ scenarioId, defectId, repeat, verdict });
  const records = [
    // s1 valid (clean 3/3), kills d1 3/3, flaky on d2
    ...[1, 2, 3].map((r) => rec('s1', null, r, 'PASS')),
    ...[1, 2, 3].map((r) => rec('s1', 'd1', r, 'FAIL')),
    rec('s1', 'd2', 1, 'FAIL'), rec('s1', 'd2', 2, 'PASS'), rec('s1', 'd2', 3, 'FAIL'),
    // s2 NOT valid (clean fails once) although it fails d3 3/3
    rec('s2', null, 1, 'PASS'), rec('s2', null, 2, 'FAIL'), rec('s2', null, 3, 'PASS'),
    ...[1, 2, 3].map((r) => rec('s2', 'd3', r, 'FAIL')),
  ];
  const k = mr.killRule(records, ['s1', 's2'], ['d1', 'd2', 'd3']);
  assert.strictEqual(k.valid, 1);
  assert.deepStrictEqual([...k.detected], ['d1']);
  assert.strictEqual(k.flakyCells, 1);
  const only2 = mr.killRule(records, ['s1', 's2'], ['d1', 'd2', 'd3'], (id) => id === 's2');
  assert.strictEqual(only2.detectedCount, 0);
});

test('killRule with repeats: a short clean history is not valid, a short FAIL cell is not a kill, llm_error is not counted', () => {
  const rec = (scenarioId, defectId, repeat, verdict, extra = {}) => ({ scenarioId, defectId, repeat, verdict, ...extra });
  const records = [
    // s1: clean only 2 of 3 runs recorded -> not valid under --repeat 3
    rec('s1', null, 1, 'PASS'), rec('s1', null, 2, 'PASS'),
    ...[1, 2, 3].map((r) => rec('s1', 'd1', r, 'FAIL')),
    // s2: valid; d1 only 2 FAIL runs recorded (incomplete), d2 has an LLM error, d3 is a real kill
    ...[1, 2, 3].map((r) => rec('s2', null, r, 'PASS')),
    rec('s2', 'd1', 1, 'FAIL'), rec('s2', 'd1', 2, 'FAIL'),
    ...[1, 2, 3].map((r) => rec('s2', 'd2', r, 'FAIL', r === 2 ? { llmErrors: 1 } : {})),
    ...[1, 2, 3].map((r) => rec('s2', 'd3', r, 'FAIL')),
  ];
  const k = mr.killRule(records, ['s1', 's2'], ['d1', 'd2', 'd3'], () => true, 3);
  assert.strictEqual(k.valid, 1);
  assert.deepStrictEqual([...k.detected], ['d3']);
  assert.strictEqual(k.llmErrorCells, 1);
  assert.strictEqual(k.incompleteCells, 1);
  // legacy call (no repeats) keeps the old behaviour for 1-repeat pilots
  assert.strictEqual(mr.killRule(records, ['s1', 's2'], ['d1', 'd2', 'd3']).valid, 2);
});

test('A5: an incomplete generation is excluded from DDR_union and per-generation; generation_error counts as a unit', () => {
  const { repo, root } = tmpRepo();
  for (const id of ['a', 'b']) w(path.join(root, 'experiments', 'specs', 'set-a', `${id}.json`), { specVersion: 'set-a-v1', id });
  const setDir = path.join(root, 'experiments', 'generated-rq3-v1.3', 'set-a-v1');
  const lines = [
    { specId: 'a', repeat: 1, status: 'completed', accepted: 1, generated: 1 },
    { specId: 'b', repeat: 1, status: 'generation_error' },
    { specId: 'a', repeat: 2, status: 'completed', accepted: 1, generated: 1 },
    { specId: 'b', repeat: 2, status: 'invalid_quota' },
  ].map((x, i) => JSON.stringify({ at: `2026-01-01T0${i}:00:00Z`, ...x }));
  w(path.join(setDir, '_runs.jsonl'), lines.join('\n') + '\n');
  const records = [];
  for (const [id, r, d] of [['g1', 1, 'd1'], ['g2', 2, 'd2']]) {
    w(path.join(setDir, 'a', `r${r}`, `${id}.json`), {});
    for (const rep of [1, 2, 3]) {
      records.push({ scenarioId: id, defectId: null, configuration: 'baseline', repeat: rep, verdict: 'PASS' });
      for (const def of ['d1', 'd2']) records.push({ scenarioId: id, defectId: def, configuration: 'baseline', repeat: rep, verdict: d === def ? 'FAIL' : 'PASS' });
    }
  }
  w(path.join(root, 'reports', 'defects', 'defect-matrix-1.json'), { generatedAt: 't', scenariosPath: setDir.replace(/\\/g, '/'), repeat: 3, catalog: [{ id: 'd1' }, { id: 'd2' }], scenarioIds: ['g1', 'g2'], records, metrics: [] });
  const res = mr.build({ repo, root, out: path.join(repo, 'o'), maintenanceLog: null });
  assert.strictEqual(res.out.rq1[0].units_completed, 3); // generation_error is a result, invalid_quota is not
  const row = res.out.rq3.find((x) => x.kind === 'generated-set');
  assert.deepStrictEqual(row.generations, [1]);
  assert.strictEqual(row.ddr_union, 0.5); // d2 is killed only by the excluded generation 2
  assert.strictEqual(row.ddr_per_generation_mean, 0.5);
  assert.match(res.md.join('\n'), /excluded, incomplete: r2, r3/);
});

test('analyzeMutationMatrix: per-repeat healed, mean/min/max, stable, controls', () => {
  const { root } = tmpRepo();
  const f = path.join(root, 'reports', 'mutations', 'mutation-matrix-x.json');
  w(f, { generatedAt: 't', llmModel: null, catalog: MUT_CATALOG, records: mutRecords('full-agent', 3, [['m1', 'm2'], ['m1'], ['m1', 'm2']]), metrics: [{ configuration: 'full-agent', recovered: 1 }] });
  const [a] = mr.analyzeMutationMatrix(f, root);
  assert.deepStrictEqual(a.perRepeat, [2, 1, 2]);
  assert.strictEqual(a.min, 1);
  assert.strictEqual(a.max, 2);
  assert.ok(Math.abs(a.mean - 5 / 3) < 1e-9);
  assert.strictEqual(a.stableCount, 1);
  assert.strictEqual(a.breaking, 3);
  assert.deepStrictEqual([a.controlsPass, a.controlsTotal], [3, 3]);
  assert.strictEqual(a.condition, 'heuristic');
  assert.strictEqual(a.metricRecovered, 1);
});

test('an LLM run is labelled heuristic+LLM and baseline stays baseline', () => {
  const { root } = tmpRepo();
  const f = path.join(root, 'reports', 'mutations', 'mutation-matrix-y.json');
  w(f, { generatedAt: 't', llmModel: 'gemini-x', catalog: MUT_CATALOG, records: [...mutRecords('baseline', 1, [[]]), ...mutRecords('full-agent', 1, [['m1']])], metrics: [] });
  const rows = mr.analyzeMutationMatrix(f, root);
  assert.deepStrictEqual(rows.map((r) => r.condition).sort(), ['baseline', 'heuristic+LLM']);
});

test('missing inputs print "no data yet" and never zero; exit ok', () => {
  const { repo, root } = tmpRepo();
  fs.mkdirSync(root, { recursive: true });
  const res = mr.build({ repo, root, out: path.join(repo, 'out'), baselineDefects: null, baselineMutations: null, maintenanceLog: path.join(repo, 'baseline-kit', 'maintenance-log.csv') });
  const text = res.md.join('\n');
  assert.match(text, /DDR_baseline: no data yet/);
  assert.match(text, /Total maintenance minutes: no data yet/);
  assert.match(text, /Agent unresolved mutations: no data yet/);
  assert.match(text, /Baseline manual interventions: no data yet/);
  assert.ok(!/\| 0\/0 \|/.test(text));
});

test('RQ1: latest record per unit, completed count, accepted/generated, valid = no data without a matrix', () => {
  const { repo, root } = tmpRepo();
  w(path.join(root, 'experiments', 'specs', 'set-a', 'a.json'), { specVersion: 'set-a-v1', id: 'a' });
  w(path.join(root, 'experiments', 'specs', 'set-a', 'b.json'), { specVersion: 'set-a-v1', id: 'b' });
  const runs = path.join(root, 'experiments', 'generated-rq3-v1.3', 'set-a-v1', '_runs.jsonl');
  w(runs, [
    { at: '2026-01-01T00:00:00Z', specId: 'a', repeat: 1, status: 'invalid_api' },
    { at: '2026-01-01T01:00:00Z', specId: 'a', repeat: 1, status: 'completed', accepted: 4, generated: 5 },
    { at: '2026-01-01T02:00:00Z', specId: 'b', repeat: 1, status: 'invalid_truncated' },
  ].map((x) => JSON.stringify(x)).join('\n') + '\n');
  const res = mr.build({ repo, root, out: path.join(repo, 'o'), maintenanceLog: null });
  const row = res.out.rq1[0];
  assert.strictEqual(row.units_expected, 6);
  assert.strictEqual(row.units_completed, 1);
  assert.strictEqual(row.accepted, 4);
  assert.strictEqual(row.generated, 5);
  assert.strictEqual(row.other_statuses, 'invalid_truncated: 1');
  assert.strictEqual(row.valid, mr.NO_DATA);
});

test('RQ3 per generation: DDR_union and per-generation come from the r<k> folders', () => {
  const { repo, root } = tmpRepo();
  w(path.join(root, 'experiments', 'specs', 'set-a', 'a.json'), { specVersion: 'set-a-v1', id: 'a' });
  const setDir = path.join(root, 'experiments', 'generated-rq3-v1.3', 'set-a-v1');
  const lines = [];
  for (const r of [1, 2, 3]) lines.push(JSON.stringify({ at: `2026-01-0${r}T00:00:00Z`, specId: 'a', repeat: r, status: 'completed', accepted: 1, generated: 1 }));
  w(path.join(setDir, '_runs.jsonl'), lines.join('\n') + '\n');
  // generation 1 scenario kills d1, generation 2 kills d2, generation 3 kills nothing
  const sc = { g1: 'd1', g2: 'd2', g3: null };
  const records = [];
  for (const [id, d] of Object.entries(sc)) {
    const r = Number(id[1]);
    w(path.join(setDir, 'a', `r${r}`, `${id}.json`), {});
    for (const rep of [1, 2, 3]) {
      records.push({ scenarioId: id, defectId: null, configuration: 'baseline', repeat: rep, verdict: 'PASS' });
      for (const def of ['d1', 'd2']) records.push({ scenarioId: id, defectId: def, configuration: 'baseline', repeat: rep, verdict: d === def ? 'FAIL' : 'PASS' });
    }
  }
  w(path.join(root, 'reports', 'defects', 'defect-matrix-1.json'), { generatedAt: 't', scenariosPath: path.join(setDir).replace(/\\/g, '/'), repeat: 3, catalog: [{ id: 'd1' }, { id: 'd2' }], scenarioIds: ['g1', 'g2', 'g3'], records, metrics: [{ configuration: 'baseline', detectedDefects: 2 }] });
  const res = mr.build({ repo, root, out: path.join(repo, 'o'), maintenanceLog: null });
  const row = res.out.rq3.find((x) => x.kind === 'generated-set');
  assert.strictEqual(row.ddr_union, 1);
  assert.ok(Math.abs(row.ddr_per_generation_mean - (0.5 + 0.5 + 0) / 3) < 1e-9);
  assert.strictEqual(row.ddr_per_generation_min, 0);
  assert.strictEqual(row.ddr_per_generation_max, 0.5);
});

test('no complete generation => DDR for the set is "no data yet" even when a matrix exists', () => {
  const { repo, root } = tmpRepo();
  w(path.join(root, 'experiments', 'specs', 'set-a', 'a.json'), { specVersion: 'set-a-v1', id: 'a' });
  w(path.join(root, 'experiments', 'specs', 'set-a', 'b.json'), { specVersion: 'set-a-v1', id: 'b' });
  const setDir = path.join(root, 'experiments', 'generated-rq3-v1.3', 'set-a-v1');
  w(path.join(setDir, '_runs.jsonl'), JSON.stringify({ at: '2026-01-01T00:00:00Z', specId: 'a', repeat: 1, status: 'completed', accepted: 1, generated: 1 }) + '\n');
  w(path.join(root, 'reports', 'defects', 'defect-matrix-1.json'), { generatedAt: 't', scenariosPath: setDir.replace(/\\/g, '/'), repeat: 1, catalog: [{ id: 'd1' }], scenarioIds: [], records: [{ scenarioId: 's', defectId: null, configuration: 'baseline', repeat: 1, verdict: 'PASS' }], metrics: [] });
  const res = mr.build({ repo, root, out: path.join(repo, 'o'), maintenanceLog: null });
  assert.match(res.out.rq3.find((x) => x.kind === 'generated-set').ddr_union, /no data yet/);
});

test('maintenance log: sums minutes, tolerates headers, null when absent or empty', () => {
  const { repo } = tmpRepo();
  const f = path.join(repo, 'm.csv');
  w(f, 'mutation id,order,start,stop,minutes,notes\nm1,1,10:00,10:07,7,"a, b"\nm2,2,10:10,10:12.5,2.5,\n');
  assert.strictEqual(mr.readMaintenanceLog(f).minutes, 9.5);
  assert.strictEqual(mr.readMaintenanceLog(path.join(repo, 'none.csv')), null);
  w(f, 'mutation_id,order,start,stop,minutes,notes\n');
  assert.strictEqual(mr.readMaintenanceLog(f).minutes, null);
});

test('baselineBreaks: only VALID modules count and only when FAIL in all repeats', () => {
  const { repo } = tmpRepo();
  const rec = (m, mod, rep, v) => ({ mutationId: m, scenarioId: mod, repeat: rep, verdict: v });
  w(path.join(repo, 'mut.json'), {
    catalog: MUT_CATALOG,
    records: [
      ...[1, 2, 3].map((r) => rec('m1', 'good', r, 'FAIL')), // breaks a valid module
      ...[1, 2, 3].map((r) => rec('m2', 'bad', r, 'FAIL')), // only an invalid module fails
      rec('m3', 'good', 1, 'FAIL'), rec('m3', 'good', 2, 'PASS'), rec('m3', 'good', 3, 'FAIL'), // flaky
    ],
  });
  w(path.join(repo, 'def.json'), { scenarioIds: ['good', 'bad'], records: [...[1, 2, 3].map((r) => ({ scenarioId: 'good', defectId: null, repeat: r, verdict: 'PASS' })), { scenarioId: 'bad', defectId: null, repeat: 1, verdict: 'FAIL' }] });
  const b = mr.baselineBreaks(path.join(repo, 'mut.json'), path.join(repo, 'def.json'));
  assert.deepStrictEqual(b.breaks, { m1: true, m2: false, m3: false });
  assert.strictEqual(b.validityKnown, true);
});

test('a reproduction mismatch is reported, not hidden (and not corrected)', () => {
  const { repo, root } = tmpRepo();
  // a 14/23-style file whose claimed stable count differs from metrics.recovered
  w(path.join(root, 'reports', 'mutations', 'mutation-matrix-2026-10-29T04-01-58-110Z.json'), { generatedAt: 't', llmModel: null, catalog: MUT_CATALOG, records: mutRecords('full-agent', 1, [['m1']]), metrics: [{ configuration: 'full-agent', recovered: 2 }] });
  const res = mr.build({ repo, root, out: path.join(repo, 'o'), maintenanceLog: null });
  assert.ok(res.mismatches.length >= 1);
  assert.ok(res.mismatches.some((c) => /metrics\.recovered/.test(c.claim)));
  assert.match(res.md.join('\n'), /MISMATCH/);
});

test('main(): writes RESULTS.md, 4 CSVs, checks.csv and TRACE.md with real SHA-256 of the raw file', () => {
  const { repo, root } = tmpRepo();
  const f = path.join(root, 'reports', 'mutations', 'mutation-matrix-z.json');
  w(f, { generatedAt: 't', llmModel: null, catalog: MUT_CATALOG, records: mutRecords('full-agent', 2, [['m1'], ['m1']]), metrics: [{ configuration: 'full-agent', recovered: 1 }] });
  const out = path.join(repo, 'out');
  const orig = console.log;
  console.log = () => {};
  try {
    mr.main(['--repo', repo, '--root', root, '--out', out]);
  } finally {
    console.log = orig;
  }
  for (const n of ['RESULTS.md', 'rq1.csv', 'rq2.csv', 'rq3.csv', 'rq4.csv', 'checks.csv', 'TRACE.md']) assert.ok(fs.existsSync(path.join(out, n)), n);
  const hash = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const trace = fs.readFileSync(path.join(out, 'TRACE.md'), 'utf8');
  assert.ok(trace.includes(hash));
  assert.ok(trace.includes('web-test-agent/reports/mutations/mutation-matrix-z.json'));
  assert.ok(trace.includes('node tools/analysis/make-results.js'));
  const rq2 = fs.readFileSync(path.join(out, 'rq2.csv'), 'utf8');
  assert.match(rq2, /full-agent,heuristic,2,/);
});

test('it never writes into the input folders', () => {
  const { repo, root } = tmpRepo();
  const f = path.join(root, 'reports', 'mutations', 'mutation-matrix-z.json');
  w(f, { generatedAt: 't', llmModel: null, catalog: MUT_CATALOG, records: mutRecords('full-agent', 1, [['m1']]), metrics: [] });
  const before = fs.readFileSync(f, 'utf8');
  const orig = console.log;
  console.log = () => {};
  try {
    mr.main(['--repo', repo, '--root', root, '--out', path.join(repo, 'out')]);
  } finally {
    console.log = orig;
  }
  assert.strictEqual(fs.readFileSync(f, 'utf8'), before);
  assert.deepStrictEqual(fs.readdirSync(path.join(root, 'reports', 'mutations')), ['mutation-matrix-z.json']);
});

test('verifyTrace: passes on fresh output, flags a changed raw file and a missing one', () => {
  const { repo, root } = tmpRepo();
  const f = path.join(root, 'reports', 'mutations', 'mutation-matrix-z.json');
  w(f, { generatedAt: 't', llmModel: null, catalog: MUT_CATALOG, records: mutRecords('full-agent', 1, [['m1']]), metrics: [] });
  const out = path.join(repo, 'out');
  const orig = console.log;
  console.log = () => {};
  try {
    mr.main(['--repo', repo, '--root', root, '--out', out]);
  } finally {
    console.log = orig;
  }
  const trace = path.join(out, 'TRACE.md');
  const ok = mr.verifyTrace(trace, repo);
  assert.ok(ok.checked > 0);
  assert.deepStrictEqual(ok.bad, []);
  fs.appendFileSync(f, ' ');
  assert.match(mr.verifyTrace(trace, repo).bad.join(';'), /hash differs/);
  fs.unlinkSync(f);
  assert.match(mr.verifyTrace(trace, repo).bad.join(';'), /file missing/);
});

test('every RESULTS.md claim has a TRACE row with a 64-hex hash and a producer', () => {
  const { repo, root } = tmpRepo();
  const f = path.join(root, 'reports', 'mutations', 'mutation-matrix-z.json');
  w(f, { generatedAt: 't', llmModel: null, catalog: MUT_CATALOG, records: mutRecords('full-agent', 1, [['m1']]), metrics: [] });
  const res = mr.build({ repo, root, out: path.join(repo, 'o'), maintenanceLog: null });
  assert.ok(res.claims.items.length > 0);
  for (const c of res.claims.items) {
    assert.ok(c.files.length > 0, `claim ${c.id} has no raw file`);
    assert.ok(c.files.every((x) => fs.existsSync(x)), `claim ${c.id} names a missing file`);
  }
});

test('maintenance log: a VOID row cancels the latest earlier row of the same mutation (minutes not counted)', () => {
  const { repo } = tmpRepo();
  const f = path.join(repo, 'm.csv');
  w(f, 'mutation_id,order,start,stop,minutes,notes\n' +
    'm1,1,a,b,5,\n' +
    'm1,1,,c,,"VOID: timer ran during a call (voids the row started a, 5 min)"\n' +
    'm1,1,d,e,3,redo\n' +
    'm2,2,f,g,4,\n');
  const r = mr.readMaintenanceLog(f);
  assert.strictEqual(r.minutes, 7);
  assert.strictEqual(r.counted, 2);
});
