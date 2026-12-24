'use strict';
// node --test tools/analysis/test/report-tables.test.js
const test = require('node:test');
const assert = require('node:assert');
const { killTable, healTable, maskTable, compute } = require('../report-data');
const { build } = require('../report-tables');

const runs = (scenarioId, defectId, verdicts) => [...verdicts].map((v, i) => ({ scenarioId, defectId, repeat: i + 1, verdict: v === 'P' ? 'PASS' : 'FAIL' }));

test('killTable: only a valid scenario that fails in every repeat kills', () => {
  const t = killTable([
    ...runs('ok', null, 'PPP'), ...runs('ok', 'd1', 'FFF'), ...runs('ok', 'd2', 'FPF'), ...runs('ok', 'd3', 'PPP'),
    ...runs('bad', null, 'PFP'), ...runs('bad', 'd1', 'FFF'), ...runs('bad', 'd2', 'FFF'), ...runs('bad', 'd3', 'FFF'),
  ], 3);
  assert.deepStrictEqual([...t.valid], ['ok']);
  assert.deepStrictEqual(t.detected, ['d1']);
  assert.strictEqual(t.flaky, 2);
});

test('missing, duplicate and unknown records stop the run', () => {
  assert.throws(() => killTable(runs('s', null, 'PP'), 3), /2 repeats, expected 3/);
  assert.throws(() => killTable([...runs('s', null, 'P'), ...runs('s', null, 'P')], 1), /duplicate record/);
  assert.throws(() => killTable([{ scenarioId: 's', defectId: null, repeat: 1, verdict: 'ERROR' }], 1), /unexpected verdict/);
  assert.throws(() => killTable([...runs('a', null, 'P'), ...runs('a', 'd', 'F'), ...runs('b', null, 'P')], 1), /no record for b/);
});

test('healTable: healed means PASS in every repeat', () => {
  const rec = (mutationId, v, llmCalls = 0) => [...v].map((x, i) => ({ mutationId, repeat: i + 1, verdict: x === 'P' ? 'PASS' : 'FAIL', llmCalls }));
  const h = healTable([...rec('m1', 'PPP', 1), ...rec('m2', 'PPF'), ...rec('m3', 'FFF')], 3);
  assert.deepStrictEqual([[...h.healed], h.flaky, h.llmCalls, h.llm], [['m1'], 1, 3, ['m1']]);
});

test('maskTable counts kills that healing hides', () => {
  const base = [...runs('s', null, 'PP'), ...runs('s', 'd1', 'FF'), ...runs('s', 'd2', 'FF')];
  const healed = [...runs('s', null, 'PP'), ...runs('s', 'd1', 'FF'), ...runs('s', 'd2', 'PP')];
  assert.deepStrictEqual(maskTable(killTable(base, 2), killTable(healed, 2)), { both: 1, masked: 1, reverse: 0, other: 0 });
});

test('real data: every comparison matches, every table row is complete, every source is hashed', () => {
  const d = compute();
  const { checks, tables, files } = build(d);
  assert.deepStrictEqual(checks.filter((c) => !c.ok), []);
  for (const t of tables) {
    for (const r of t.rows) assert.strictEqual(r.length, t.head.length, t.name);
    for (const s of t.src) assert.ok(d.src[s]?.length, `${t.name}: unknown source ${s}`);
  }
  for (const f of Object.values(d.src).flat()) assert.match(d.files.get(f), /^[0-9a-f]{64}$/);
  for (const [f, text] of Object.entries(files)) assert.doesNotMatch(text, /undefined|NaN|\[object/, f);
});

test('a changed number is reported as a mismatch', () => {
  const d = compute();
  d.rq3.sets.detailed.detected.pop();
  assert.ok(build(d).checks.some((c) => !c.ok && c.where.includes('RQ3-CLAUDE.md')));
});
