'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parse, check } = require('../smoke/check-report-items');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cri-'));
const w = (name, text) => {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, text);
  return p;
};

test('dir source: every file needs a verdict word and a reason', () => {
  const dir = path.join(tmp, 'scratch');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'a.ts'), '');
  fs.writeFileSync(path.join(dir, 'b.ts'), '');
  const ok = w('ok.md', '| a.ts | keep | used by the RQ2 sensitivity sweep notes |\n| b.ts | delete | one-off check, superseded by tests/unit/x |\n');
  assert.deepEqual(check(parse(['--report', ok, '--words', 'keep,delete,move', '--dir', dir])).missing, []);
  const bad = w('bad.md', '| a.ts | keep |\n');
  const m = check(parse(['--report', bad, '--words', 'keep,delete,move', '--dir', dir])).missing;
  assert.equal(m.length, 2);
  assert.match(m[0], /a\.ts: verdict without a reason/);
  assert.match(m[1], /b\.ts: no line/);
});

test('headings source with --require-ref needs a file:line reference on the same line', () => {
  const doc = w('status.md', '# T\n### Planner\ntext\n### Explorer\n');
  const rep = w('rep.md', '- Planner: correct, skeleton only as stated, see src/planner/planner.ts:8\n- Explorer: incorrect, crawler budget differs from the doc text\n');
  const m = check(parse(['--report', rep, '--words', 'correct,incorrect,partly,unverifiable', '--headings', doc, '--require-ref'])).missing;
  assert.equal(m.length, 1);
  assert.match(m[0], /Explorer: no line .* file:line/);
});

test('audit-json source lists vulnerable packages; usage errors are refused', () => {
  const j = w('audit.json', JSON.stringify({ vulnerabilities: { lodash: {}, express: {} } }));
  const rep = w('audit.md', '| express | fix | upgrade to the patched minor, no breaking change |\n| lodash | accept | dev-only transitive dependency, not shipped |\n');
  assert.deepEqual(check(parse(['--report', rep, '--words', 'fix,accept,defer', '--audit-json', j])).missing, []);
  assert.throws(() => parse(['--report', rep, '--words', 'x']), /usage/);
  assert.throws(() => parse(['--report', rep, '--words', 'x', '--dir', tmp, '--audit-json', j]), /usage/);
  assert.match(check(parse(['--report', path.join(tmp, 'nope.md'), '--words', 'x', '--dir', tmp])).missing[0], /report missing/);
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
