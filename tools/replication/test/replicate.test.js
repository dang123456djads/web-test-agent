'use strict';
// node --test tools/replication/test/replicate.test.js      (no browser, no LLM)
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { parseArgs, storedCells, compareCells, plan } = require('../replicate');
const { ReplayClient } = require('../worker');
const { APP, compute } = require('../../analysis/report-data');

test('parseArgs refuses to write next to the stored records', () => {
  for (const dir of ['reports', 'experiments', 'data', 'docs']) assert.throws(() => parseArgs(['--out', path.join(APP, dir, 'x')]), /must not be inside/);
  assert.throws(() => parseArgs(['--workers', '0']), /positive integer/);
  assert.throws(() => parseArgs(['--fast']), /unknown option/);
  assert.match(parseArgs([]).out, /tmp/);
});

test('compareCells reports a changed verdict, a changed field and an unknown cell', () => {
  const stored = storedCells([{ id: 'a', verdict: 'PASS', k: null }, { id: 'a', verdict: 'PASS', k: null }, { id: 'b', verdict: 'FAIL', k: 'step' }], (r) => r.id);
  assert.deepStrictEqual(compareCells(stored, [{ cell: 'a', verdict: 'PASS' }, { cell: 'b', verdict: 'FAIL', k: 'step' }], ['k']), []);
  const diff = compareCells(stored, [{ cell: 'a', verdict: 'FAIL', k: null }, { cell: 'b', verdict: 'FAIL', k: 'assertion' }, { cell: 'c', verdict: 'PASS' }], ['k']);
  assert.deepStrictEqual(diff.map((x) => [x.cell, x.field]), [['a', 'verdict'], ['b', 'k'], ['c', 'cell']]);
  assert.throws(() => storedCells([{ id: 'a', verdict: 'PASS' }, { id: 'a', verdict: 'FAIL' }], (r) => r.id), /repeats differ/);
});

test('ReplayClient returns only recorded answers', async () => {
  const request = { systemPrompt: 's', userPrompt: 'u', temperature: 0, maxTokens: 10 };
  const c = new ReplayClient([JSON.stringify({ request, response: { content: 'first' } }), JSON.stringify({ request, response: { content: 'second' } })]);
  assert.strictEqual((await c.complete({ ...request })).content, 'first');
  await assert.rejects(c.complete({ ...request, userPrompt: 'other' }), /not recorded/);
  assert.strictEqual(c.unknown, true);
});

test('plan: every cell has a stored counterpart, and --all covers every stored cell of RQ3', () => {
  const d = compute();
  for (const all of [false, true]) {
    const groups = plan(d, all);
    assert.ok(groups.every((g) => g.jobs.length > 0));
    for (const g of groups) {
      for (const j of g.jobs.filter((x) => x.kind === 'scenario')) for (const id of ['', ...j.defects]) assert.ok(g.stored.has(`${j.scenarioId}|${id}`), g.key);
    }
    if (all) for (const g of groups) assert.strictEqual(g.expected, g.stored.size, g.key);
  }
});
