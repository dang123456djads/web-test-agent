'use strict';
// node --test tools/baseline-runner/test/maintenance-timer.test.js   (fixtures in temp folders; no timing is executed)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../maintenance-timer.js');

function kit() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-'));
  fs.mkdirSync(path.join(dir, 'specs'));
  fs.writeFileSync(path.join(dir, 'specs', 'a.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(dir, 'specs', 'b.js'), 'module.exports = 2;\n');
  return { dir, o: { kit: dir }, log: path.join(dir, 'maintenance-log.csv') };
}
const clock = (...isos) => {
  let i = 0;
  return () => new Date(isos[Math.min(i++, isos.length - 1)]);
};
const IDS = 'm1,m2,m3,m4,m5,m6';

test('seededOrder: same seed + same set = same order (input order irrelevant); other seed differs; a permutation', () => {
  const a = t.seededOrder(['m3', 'm1', 'm2', 'm4', 'm5', 'm6'], 7);
  const b = t.seededOrder(['m6', 'm5', 'm4', 'm3', 'm2', 'm1'], 7);
  assert.deepStrictEqual(a, b);
  assert.deepStrictEqual([...a].sort(), ['m1', 'm2', 'm3', 'm4', 'm5', 'm6']);
  assert.notDeepStrictEqual(t.seededOrder(['m1', 'm2', 'm3', 'm4', 'm5', 'm6'], 8), a);
});

test('init from a summarize.js-style summary keeps only breaking mutations whose anySpecFailed is true; writes order once', () => {
  const k = kit();
  const summary = path.join(k.dir, 'summary.json');
  fs.writeFileSync(summary, JSON.stringify({ mutations: [
    { mutationId: 'x1', expectation: 'recoverable', anySpecFailed: true },
    { mutationId: 'x2', expectation: 'recoverable', anySpecFailed: false },
    { mutationId: 'c1', expectation: 'control', anySpecFailed: true },
    { mutationId: 'x3', expectation: 'recoverable', anySpecFailed: true },
  ] }));
  const r = t.init({ ...k.o, summary, seed: '1' });
  assert.strictEqual(r.count, 2);
  const order = JSON.parse(fs.readFileSync(path.join(k.dir, 'maintenance-order.json'), 'utf8'));
  assert.deepStrictEqual(order.mutations.map((m) => m.id).sort(), ['x1', 'x3']);
  assert.deepStrictEqual(Object.keys(order.suiteHashes).sort(), ['a.js', 'b.js']);
  assert.strictEqual(fs.readFileSync(k.log, 'utf8'), t.HEADER + '\n');
  assert.throws(() => t.init({ ...k.o, summary, seed: '1' }), /already exists/);
});

test('init without data says "no data yet" and an empty suite is refused', () => {
  const k = kit();
  assert.throws(() => t.init({ ...k.o }), /no data yet/);
  assert.throws(() => t.init({ ...k.o, ids: '' }), /no data yet/);
  fs.rmSync(path.join(k.dir, 'specs'), { recursive: true });
  fs.mkdirSync(path.join(k.dir, 'specs'));
  assert.throws(() => t.init({ ...k.o, ids: 'm1' }), /empty/);
});

test('start only the due mutation; stop appends a row with minutes; then the next one is due', () => {
  const k = kit();
  t.init({ ...k.o, ids: IDS, seed: '3' });
  const order = t.seededOrder(IDS.split(','), 3);
  assert.strictEqual(t.next(k.o).mutation, order[0]);
  assert.throws(() => t.start({ ...k.o, mutation: order[1] }), /out of order/);
  const s = t.start({ ...k.o, mutation: order[0], now: clock('2026-01-01T10:00:00.000Z') });
  assert.strictEqual(s.start, '2026-01-01T10:00:00.000Z');
  assert.throws(() => t.start({ ...k.o, mutation: order[0] }), /already open/);
  const r = t.stop({ ...k.o, notes: 'fixed locator, one edit', now: clock('2026-01-01T10:06:30.000Z') });
  assert.strictEqual(r.minutes, 6.5);
  const rows = fs.readFileSync(k.log, 'utf8').trim().split('\n');
  assert.strictEqual(rows[0], 'mutation_id,order,start,stop,minutes,notes');
  assert.strictEqual(rows[1], `${order[0]},1,2026-01-01T10:00:00.000Z,2026-01-01T10:06:30.000Z,6.5,"fixed locator, one edit"`);
  assert.strictEqual(t.next(k.o).mutation, order[1]);
  assert.throws(() => t.stop(k.o), /no repair is open/);
});

test('restore check: start is refused while the suite differs (changed, missing, extra) and allowed once restored', () => {
  const k = kit();
  t.init({ ...k.o, ids: 'm1,m2', seed: '1' });
  const order = t.seededOrder(['m1', 'm2'], 1);
  t.start({ ...k.o, mutation: order[0] });
  fs.writeFileSync(path.join(k.dir, 'specs', 'a.js'), 'module.exports = "repaired";\n'); // the repairer's edit
  fs.writeFileSync(path.join(k.dir, 'specs', 'new.js'), 'x\n');
  t.stop(k.o);
  assert.throws(() => t.start({ ...k.o, mutation: order[1] }), /restore the frozen suite[^]*a\.js: changed[^]*new\.js: extra file/);
  assert.deepStrictEqual(t.check(k.o).sort(), ['a.js: changed', 'new.js: extra file']);
  fs.unlinkSync(path.join(k.dir, 'specs', 'new.js'));
  fs.writeFileSync(path.join(k.dir, 'specs', 'a.js'), 'module.exports = 1;\r\n'); // CRLF restore is fine (LF-normalised hash)
  assert.deepStrictEqual(t.check(k.o), []);
  fs.unlinkSync(path.join(k.dir, 'specs', 'b.js'));
  assert.deepStrictEqual(t.check(k.o), ['b.js: missing']);
  fs.writeFileSync(path.join(k.dir, 'specs', 'b.js'), 'module.exports = 2;\n');
  assert.strictEqual(t.start({ ...k.o, mutation: order[1] }).mutation, order[1]);
});

test('a finished study refuses further starts and never rewrites existing log rows', () => {
  const k = kit();
  t.init({ ...k.o, ids: 'm1', seed: '1' });
  t.start({ ...k.o, mutation: 'm1', now: clock('2026-01-01T10:00:00.000Z') });
  t.stop({ ...k.o, now: clock('2026-01-01T10:01:00.000Z') });
  const before = fs.readFileSync(k.log, 'utf8');
  assert.deepStrictEqual(t.next(k.o), { done: true, total: 1 });
  assert.throws(() => t.start({ ...k.o, mutation: 'm1' }), /finished/);
  assert.strictEqual(fs.readFileSync(k.log, 'utf8'), before);
});

test('status lists done / open / todo and the restore state; CLI main() drives the same commands', () => {
  const k = kit();
  const lines = [];
  const log = (s) => lines.push(s);
  const base = ['--kit', k.dir];
  t.main(['init', ...base, '--ids', 'm1,m2,m3', '--seed', '5'], log);
  const order = t.seededOrder(['m1', 'm2', 'm3'], 5);
  t.main(['start', order[0], ...base], log);
  const open = t.status(k.o);
  assert.deepStrictEqual(open.mutations.map((m) => m.state), ['open', 'todo', 'todo']);
  t.main(['stop', ...base, '--notes', 'ok'], log);
  assert.deepStrictEqual(t.status(k.o).mutations.map((m) => m.state), ['done', 'todo', 'todo']);
  assert.ok(lines.some((l) => /started/.test(l)) && lines.some((l) => /stopped/.test(l)));
  assert.throws(() => t.main(['start'], log), /usage/);
  assert.throws(() => t.main(['nope'], log), /usage/);
});

test('no timing happens by itself: init/status/next/check never create a log row or a state file', () => {
  const k = kit();
  t.init({ ...k.o, ids: 'm1,m2', seed: '2' });
  t.next(k.o);
  t.status(k.o);
  t.check(k.o);
  assert.strictEqual(fs.readFileSync(k.log, 'utf8'), t.HEADER + '\n');
  assert.ok(!fs.existsSync(path.join(k.dir, 'maintenance-timer.state.json')));
});

test('--void appends a voiding row, never deletes a row, and makes the mutation due again', () => {
  const k = kit();
  t.init({ ...k.o, ids: 'm1,m2', seed: '1' });
  const order = t.seededOrder(['m1', 'm2'], 1);
  t.start({ ...k.o, mutation: order[0], now: clock('2026-01-01T10:00:00.000Z') });
  t.stop({ ...k.o, now: clock('2026-01-01T10:05:00.000Z') });
  const before = fs.readFileSync(k.log, 'utf8');
  assert.deepStrictEqual(t.next(k.o).mutation, order[1]);
  const lines = [];
  t.main(['--void', order[0], '--reason', 'phone call, timer ran, not a real repair', '--kit', k.dir], (s) => lines.push(s));
  const after = fs.readFileSync(k.log, 'utf8');
  assert.ok(after.startsWith(before), 'existing rows are untouched, the file only grew');
  const rows = after.trim().split('\n');
  assert.strictEqual(rows.length, before.trim().split('\n').length + 1);
  assert.match(rows[rows.length - 1], /^[^,]+,\d+,,2\d{3}-.*,,"VOID: phone call, timer ran, not a real repair \(voids the row started 2026-01-01T10:00:00\.000Z, 5 min\)"$/);
  assert.match(lines[0], /voided/);
  assert.strictEqual(t.next(k.o).mutation, order[0]); // due again, earlier than order[1]
  assert.deepStrictEqual(t.status(k.o).mutations.map((m) => m.state), ['todo', 'todo']);
  // redo, then void only the latest valid row
  t.start({ ...k.o, mutation: order[0], now: clock('2026-01-01T11:00:00.000Z') });
  t.stop({ ...k.o, now: clock('2026-01-01T11:02:00.000Z') });
  assert.strictEqual(t.logState(k.log).valid.length, 1);
  assert.strictEqual(t.logState(k.log).valid[0].minutes, '2');
  assert.strictEqual(t.logState(k.log).voided.length, 1);
});

test('--void refuses: no reason, unknown mutation, nothing to void, repair open', () => {
  const k = kit();
  t.init({ ...k.o, ids: 'm1,m2', seed: '1' });
  const order = t.seededOrder(['m1', 'm2'], 1);
  assert.throws(() => t.main(['--void', order[0], '--kit', k.dir], () => {}), /--reason/);
  assert.throws(() => t.main(['--void', order[0], '--reason', '  ', '--kit', k.dir], () => {}), /--reason/);
  assert.throws(() => t.main(['--void', 'nope', '--reason', 'x', '--kit', k.dir], () => {}), /not in the order file/);
  assert.throws(() => t.main(['--void', order[0], '--reason', 'x', '--kit', k.dir], () => {}), /no valid row/);
  assert.throws(() => t.main(['--void'], () => {}), /usage/);
  t.start({ ...k.o, mutation: order[0] });
  assert.throws(() => t.main(['--void', order[0], '--reason', 'x', '--kit', k.dir], () => {}), /is open/);
  t.stop(k.o);
  t.main(['--void', order[0], '--reason', 'x', '--kit', k.dir], () => {});
  assert.throws(() => t.main(['--void', order[0], '--reason', 'again', '--kit', k.dir], () => {}), /no valid row/); // already void
});
