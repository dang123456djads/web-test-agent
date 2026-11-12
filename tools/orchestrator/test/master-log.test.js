'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'master-log-'));
process.env.MASTER_DIR = tmp;
const { record, needHuman, loadState } = require('../master-log');

const verdict = {
  verdict: 'PASS', reasons: [], branch: 'task/T-p', headCommit: 'abc', changedFiles: [{ status: 'A', path: 'x.test.ts' }],
  frozen: { mismatches: [] }, acceptance: [{ exitCode: 0 }, { exitCode: 0 }], model: { requested: 'm' },
  attempts: [{ agentOutput: { team: {
    calls: [{ role: 'analyst', usage: { total_tokens: 100 } }, { role: 'developer', usage: { total_tokens: 200 } }, { role: 'developer-fix-1', usage: { total_tokens: 50 } }, { role: 'developer-fix-2', usage: null }],
    tests: [{ exitCode: 1 }, { exitCode: 1 }, { exitCode: 0 }],
  } } }],
};

test('record: copies runner facts and tokens per role; journal is append-only', () => {
  const vf = path.join(tmp, 'verdict.json');
  fs.writeFileSync(vf, JSON.stringify(verdict));
  const t = record('T-p', 'APPROVED', { verdictFile: vf, note: 'reviewed' });
  assert.deepEqual(t.run.tokensByRole, { analyst: 100, developer: 200, 'developer-fix': 50 });
  assert.equal(t.run.agentCalls, 4);
  assert.equal(t.run.testerRounds, 3);
  assert.equal(t.run.frozenMismatches, 0);
  record('T-p', 'BLOCKED', { note: 'second entry' });
  const j = fs.readFileSync(path.join(tmp, 'JOURNAL.md'), 'utf-8');
  assert.match(j, /TASK T-p -> APPROVED tokens=/);
  assert.match(j, /TASK T-p -> BLOCKED \| second entry/);
  assert.equal(loadState().tasks['T-p'].status, 'BLOCKED');
});

test('record / need-human reject bad input', () => {
  assert.throws(() => record('T-q', 'DONE'), /status must be one of/);
  assert.throws(() => needHuman('only what'), /needs: what, why/);
  const n = needHuman('approve-llm', 'RQ3 smoke needs a real call', 'reply "approve-llm"');
  assert.equal(n.what, 'approve-llm');
  assert.equal(loadState().needsHuman.length, 1);
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
