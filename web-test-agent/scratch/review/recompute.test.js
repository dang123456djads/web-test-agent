'use strict';
// Edge cases for the independent recomputation (R1). Run: node --test scratch/review/recompute.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const r = require('./recompute.js');

const rec = (scenarioId, defectId, repeat, verdict, extra = {}) => ({ scenarioId, defectId, repeat, verdict, ...extra });

test('spec with 0 valid scenarios detects nothing (a defect FAIL on an invalid scenario is not a kill)', () => {
  const m = {
    repeat: 3,
    records: [
      rec('s1', null, 1, 'PASS'), rec('s1', null, 2, 'FAIL'), rec('s1', null, 3, 'PASS'),
      rec('s1', 'd1', 1, 'FAIL'), rec('s1', 'd1', 2, 'FAIL'), rec('s1', 'd1', 3, 'FAIL'),
    ],
  };
  const a = r.analyzeDefects(m);
  assert.strictEqual(a.valid, 0);
  assert.strictEqual(a.detected.size, 0);
});

test('valid needs PASS in all 3 clean runs; a 2-run clean history is not valid', () => {
  assert.strictEqual(r.scenarioValid(['PASS', 'PASS', 'PASS'], 3), true);
  assert.strictEqual(r.scenarioValid(['PASS', 'PASS'], 3), false);
  assert.strictEqual(r.scenarioValid([], 3), false);
});

test('flaky cell (mixed FAIL/PASS under a defect) is not a kill', () => {
  const m = {
    repeat: 3,
    records: [
      rec('s1', null, 1, 'PASS'), rec('s1', null, 2, 'PASS'), rec('s1', null, 3, 'PASS'),
      rec('s1', 'd1', 1, 'FAIL'), rec('s1', 'd1', 2, 'PASS'), rec('s1', 'd1', 3, 'FAIL'),
      rec('s1', 'd2', 1, 'FAIL'), rec('s1', 'd2', 2, 'FAIL'), rec('s1', 'd2', 3, 'FAIL'),
    ],
  };
  const a = r.analyzeDefects(m);
  assert.deepStrictEqual([...a.detected], ['d2']);
  assert.strictEqual(a.flakyCells, 1);
});

test('llm_error cell is not counted', () => {
  assert.strictEqual(r.cellOutcome([{ verdict: 'FAIL', llmErrors: 1 }, { verdict: 'FAIL' }, { verdict: 'FAIL' }], 3), 'llm_error');
});

test('missing spec (A5): a generation without all 5 specs is excluded from DDR_union and per-generation', () => {
  const lines = [];
  const specs = ['a', 'b', 'c', 'd', 'e'];
  for (const s of specs) lines.push(JSON.stringify({ at: '1', specId: s, repeat: 1, status: 'completed' }));
  for (const s of specs.slice(0, 4)) lines.push(JSON.stringify({ at: '1', specId: s, repeat: 2, status: 'completed' }));
  lines.push(JSON.stringify({ at: '1', specId: 'e', repeat: 2, status: 'invalid_quota' }));
  const units = r.latestUnits(lines.join('\n'));
  const gens = r.completeGenerations(units, specs);
  assert.deepStrictEqual(gens, [1]);
  const clean = (id) => [1, 2, 3].map((k) => rec(id, null, k, 'PASS'));
  const kill = (id, d) => [1, 2, 3].map((k) => rec(id, d, k, 'FAIL'));
  const m = { repeat: 3, records: [...clean('g1'), ...kill('g1', 'd1'), ...clean('g2'), ...kill('g2', 'd2')] };
  const gen = (id) => (id === 'g1' ? 1 : 2);
  const out = r.generatedSetDdr(m, gen, gens);
  assert.strictEqual(out.union, '1/25'); // d2 comes from the excluded generation 2
  assert.deepStrictEqual(out.perGeneration.values, [1]);
});

test('no complete generation -> "no data yet", never 0', () => {
  const out = r.generatedSetDdr({ repeat: 3, records: [] }, () => 1, []);
  assert.strictEqual(out.union, r.NO_DATA);
  assert.strictEqual(r.generatedSetDdr(null, () => 1, [1]).union, r.NO_DATA);
});

test('generation_error is a real result (counted), invalid_api is not', () => {
  const specs = ['a', 'b', 'c', 'd', 'e'];
  const text = specs.map((s, i) => JSON.stringify({ at: '1', specId: s, repeat: 1, status: i === 0 ? 'generation_error' : 'completed' })).join('\n');
  assert.deepStrictEqual(r.completeGenerations(r.latestUnits(text), specs), [1]);
  const later = text + '\n' + JSON.stringify({ at: '2', specId: 'a', repeat: 1, status: 'invalid_api' });
  assert.deepStrictEqual(r.completeGenerations(r.latestUnits(later), specs), []);
});

test('voided maintenance row is not counted; voiding all rows -> no data yet', () => {
  const head = 'mutation_id,order,start,stop,minutes,notes\n';
  const t = head + 'm1,1,a,b,10,\nm2,2,a,b,5,\nm1,1,,c,,"VOID: wrong build, redo"\nm1,1,a,b,7,\n';
  assert.deepStrictEqual(r.maintenanceMinutes(t), { rows: 2, minutes: 12, mutations: 2 });
  assert.strictEqual(r.maintenanceMinutes(head + 'm1,1,a,b,10,\nm1,1,,c,,VOID: x\n'), r.NO_DATA);
});

test('empty inputs print "no data yet", never 0', () => {
  assert.strictEqual(r.maintenanceMinutes(null), r.NO_DATA);
  assert.strictEqual(r.maintenanceMinutes(''), r.NO_DATA);
  assert.strictEqual(r.maintenanceMinutes('mutation_id,order,start,stop,minutes,notes\n'), r.NO_DATA);
  assert.strictEqual(r.baselineInterventions(null), r.NO_DATA);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rec-'));
  fs.mkdirSync(path.join(dir, 'reports', 'mutations'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'reports', 'defects'), { recursive: true });
  const out = r.recomputeReal(dir);
  assert.strictEqual(out.rq1['demo-site-v1'].units, r.NO_DATA);
  assert.strictEqual(out.rq3['generated:demo-site-v1'].union, r.NO_DATA);
  assert.strictEqual(out.rq4.maintenanceMinutes, r.NO_DATA);
  assert.strictEqual(out.rq4.baselineInterventions, r.NO_DATA);
});

test('RQ4 baseline interventions: a mutation counts only if a valid module FAILs in all repeats', () => {
  const m = {
    catalog: [{ id: 'x', breakage: 'missing' }, { id: 'y', breakage: 'missing' }, { id: 'c', breakage: 'none' }],
    records: [
      ...[1, 2, 3].map((k) => ({ mutationId: 'x', scenarioId: 'mod1', repeat: k, verdict: 'FAIL' })),
      ...[1, 2, 3].map((k) => ({ mutationId: 'y', scenarioId: 'mod1', repeat: k, verdict: k === 2 ? 'PASS' : 'FAIL' })),
      ...[1, 2, 3].map((k) => ({ mutationId: 'y', scenarioId: 'bad', repeat: k, verdict: 'FAIL' })),
    ],
  };
  assert.strictEqual(r.baselineInterventions(m, new Set(['mod1']), 3), '1/2');
});

test('RQ2 counts PASS on breaking mutations per repeat; controls are separate', () => {
  const m = {
    catalog: [{ id: 'x', breakage: 'missing' }, { id: 'c', breakage: 'none' }],
    records: [
      { mutationId: 'x', configuration: 'k', repeat: 1, verdict: 'PASS' },
      { mutationId: 'x', configuration: 'k', repeat: 2, verdict: 'FAIL' },
      { mutationId: 'c', configuration: 'k', repeat: 1, verdict: 'PASS' },
      { mutationId: 'c', configuration: 'k', repeat: 2, verdict: 'PASS' },
    ],
  };
  const o = r.rq2(m).k;
  assert.deepStrictEqual(o.healedPerRepeat, [1, 0]);
  assert.strictEqual(o.stable, '0/1');
  assert.strictEqual(o.controls, '2/2');
});
