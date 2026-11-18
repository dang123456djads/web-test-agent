'use strict';
// Stub tests for tools/research/run-phase1.js: fake npm scripts, fake git/hash hooks, temp state dir. No LLM.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runPhase1, STAGES, blockingProcesses } = require('../run-phase1');

const FROZEN = /(rq3-analysis-plan\.md|src[\\/]rq3[\\/]|experiments[\\/]specs|experiments[\\/]generated|data[\\/]|reports[\\/](mutations|sensitivity|defects)[\\/])/;
const BASE = ['--max-calls', '20', '--i-confirm-preflight'];

function fakeDeps({ npmResults = {}, frozenOkSeq = null, dirty = '', runsLog = {}, others = [] } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'phase1-'));
  const calls = [];
  let frozenN = 0;
  const d = {
    repo: tmp,
    readRunsLog: (sv) => runsLog[sv] ?? '',
    otherProcesses: () => others,
    stateDir: path.join(tmp, 'state'),
    trackedChanges: () => dirty,
    frozen: () => ({ ok: frozenOkSeq ? frozenOkSeq[frozenN++] ?? true : true, line: 'effective rows: 22, mismatches: 0' }),
    tagExists: () => true,
    keyFacts: () => ({ envFileExists: true, definesKey: true, ignored: true }),
    npm: (script, args) => {
      calls.push({ script, args });
      const r = npmResults[script];
      const v = typeof r === 'function' ? r(args, calls) : r;
      return v ?? { status: 0, out: script === 'rq3:generate' ? 'Done: 30 completed, 30 LLM call(s), stopped by finished\nTotal          : 30 unit(s), 30 LLM call(s) expected, 90 HTTP requests worst case' : 'ok' };
    },
    listJson: (dir) => [path.join(dir, 'defect-matrix-2026.json')],
    exists: () => true,
  };
  return { d, calls, tmp };
}

test('refuses without --max-calls or --i-confirm-preflight, and LLM stages without --approve-llm', () => {
  const { d } = fakeDeps();
  assert.throws(() => runPhase1(['--i-confirm-preflight'], d), /--max-calls/);
  assert.throws(() => runPhase1(['--max-calls', '20'], d), /--i-confirm-preflight/);
  assert.throws(() => runPhase1(['--max-calls', '999', '--i-confirm-preflight'], d), /--max-calls/);
  assert.throws(() => runPhase1(BASE, d), /generate makes real LLM calls: it needs --approve-llm/);
});

test('runs every stage in plan order with the plan flags; a re-run skips completed stages', () => {
  const { d, calls } = fakeDeps();
  const r = runPhase1([...BASE, '--approve-llm'], d);
  assert.deepEqual(r.done, STAGES);
  assert.deepEqual(calls.map((c) => c.script), ['rq3:generate', 'rq3:generate', 'defects', 'defects', 'defects', 'defects', 'rq3:analyze', 'rq3:secondary', 'rq3:secondary']);
  assert.deepEqual(calls[1].args, ['--spec-set', 'detailed,vague', '--repeats', '3', '--order', 'repeat-first', '--max-calls', '20']);
  assert.ok(calls[2].args.join(' ').includes('--config baseline --no-llm --repeat 3'));
  assert.ok(calls[4].args.join(' ').includes('--config full-agent --no-llm --repeat 2'));
  const again = runPhase1([...BASE, '--approve-llm'], d);
  assert.deepEqual(again.done, []);
  assert.deepEqual(again.skipped, STAGES);
  assert.equal(calls.length, 9, 'no npm script ran on the re-run');
});

test('429 / quota stops cleanly with the resume command; the next run passes --resume', () => {
  let n = 0;
  const { d, calls } = fakeDeps({
    npmResults: {
      'rq3:generate': (args) => (args.includes('--dry-run') ? undefined : ++n === 1 ? { status: 3, out: 'STOP: HTTP 429 / quota on [detailed] login/r1\nDone: 5 completed, 6 LLM call(s), stopped by quota' } : undefined),
    },
  });
  assert.throws(() => runPhase1([...BASE, '--approve-llm'], d), (e) => /resume tomorrow/.test(e.message) && e.exitCode === 3 && /--approve-llm/.test(e.resume));
  const j = fs.readFileSync(path.join(d.stateDir, 'JOURNAL.md'), 'utf-8');
  assert.match(j, /STOP generate: HTTP 429/);
  runPhase1([...BASE, '--approve-llm'], d);
  const gens = calls.filter((c) => c.script === 'rq3:generate' && !c.args.includes('--dry-run'));
  assert.equal(gens.length, 2);
  assert.ok(gens[1].args.includes('--resume'));
  assert.equal(calls.filter((c) => c.args.includes('--dry-run')).length, 1, 'completed plan-check is not repeated');
});

test('stops at the first failing stage and does not run later stages', () => {
  const { d, calls } = fakeDeps({ npmResults: { defects: { status: 1, out: 'boom' } } });
  assert.throws(() => runPhase1([...BASE, '--approve-llm'], d), /defects --config baseline failed/);
  assert.equal(calls.filter((c) => c.script === 'rq3:analyze').length, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(d.stateDir, 'state.json'), 'utf-8')).stages['defects-baseline'].status, 'stopped');
});

test('a truncated generation stops the run (reported, not retried)', () => {
  const { d } = fakeDeps({ npmResults: { 'rq3:generate': (args) => (args.includes('--dry-run') ? undefined : { status: 3, out: 'Done: 1 completed, 2 LLM call(s), stopped by truncated' }) } });
  assert.throws(() => runPhase1([...BASE, '--approve-llm'], d), /stopped by truncated/);
});

test('refuses a dirty tree and stops on a hash mismatch after a stage', () => {
  assert.throws(() => runPhase1(BASE, fakeDeps({ dirty: ' M x.ts' }).d), /refused: the working tree/);
  const { d } = fakeDeps({ frozenOkSeq: [true, false] });
  assert.throws(() => runPhase1([...BASE, '--approve-llm'], d), /hash check failed after preflight/);
});

test('never passes a frozen or protected path as an output, and never writes into the old reports folders', () => {
  const { d, calls } = fakeDeps();
  runPhase1([...BASE, '--approve-llm'], d);
  for (const c of calls) {
    const outs = c.args.filter((_, i) => ['--output', '--out'].includes(c.args[i - 1]));
    for (const o of outs) {
      assert.ok(!FROZEN.test(o), `output path must not be frozen/protected: ${o}`);
      assert.match(o.replace(/\\/g, '/'), /reports\/rq3-phase1\//);
    }
  }
});

test('--dry-run executes nothing (no npm script, no hash check)', () => {
  const { d, calls } = fakeDeps();
  const r = runPhase1([...BASE, '--approve-llm', '--dry-run'], d);
  assert.equal(calls.length, 0);
  assert.equal(r.done.length, STAGES.length);
});

const logLine = (o) => JSON.stringify({ at: '2026-11-18T00:00:00Z', specSet: 'detailed', specVersion: 'demo-site-v1', ...o });

test('per-unit cap: an invalid_truncated unit is never retried (plan section 7 / A13); no generate call is made', () => {
  const runsLog = { 'demo-site-v1': [logLine({ specId: 'login', repeat: 1, status: 'invalid_truncated' })].join('\n') };
  const { d, calls } = fakeDeps({ runsLog });
  assert.throws(() => runPhase1([...BASE, '--approve-llm'], d), (e) => /invalid_truncated recorded for demo-site-v1\/login\/r1/.test(e.message) && e.exitCode === 5);
  assert.equal(calls.filter((c) => c.script === 'rq3:generate' && !c.args.includes('--dry-run')).length, 0);
});

test('per-unit cap: 3 quota/api attempts on one unit stop the generate stage; 2 attempts still run', () => {
  const three = [1, 2, 3].map((i) => logLine({ specId: 'counter', repeat: 2, status: i === 2 ? 'invalid_api' : 'invalid_quota' })).join('\n');
  const { d, calls } = fakeDeps({ runsLog: { 'demo-site-v1': three } });
  assert.throws(() => runPhase1([...BASE, '--approve-llm'], d), (e) => /demo-site-v1\/counter\/r2 \(quota 2, api 1\)/.test(e.message) && e.exitCode === 5);
  assert.equal(calls.filter((c) => c.script === 'rq3:generate' && !c.args.includes('--dry-run')).length, 0);
  const two = [1, 2].map(() => logLine({ specId: 'counter', repeat: 2, status: 'invalid_quota' })).join('\n');
  const ok = fakeDeps({ runsLog: { 'demo-site-v1': two + '\nnot json\n' + logLine({ specId: 'login', repeat: 1, status: 'completed' }) } });
  runPhase1([...BASE, '--approve-llm'], ok.d);
  assert.equal(ok.calls.filter((c) => c.script === 'rq3:generate' && !c.args.includes('--dry-run')).length, 1);
});

test('quiet-machine guard: another node / jest / vite / Playwright process refuses the generate stage, no call made', () => {
  const others = [{ pid: 4242, name: 'node.exe', cmd: 'node node_modules/jest/bin/jest.js' }];
  const { d, calls } = fakeDeps({ others });
  assert.throws(() => runPhase1([...BASE, '--approve-llm'], d), (e) => e.exitCode === 6 && /machine is not quiet/.test(e.message) && /pid 4242 node\.exe/.test(e.message));
  assert.equal(calls.filter((c) => c.script === 'rq3:generate' && !c.args.includes('--dry-run')).length, 0);
  // the earlier, non-browser stages still ran
  assert.equal(calls.filter((c) => c.args.includes('--dry-run')).length, 1);
});

test('quiet-machine guard: it also blocks the matrix stages; a quiet machine runs everything', () => {
  const { d, calls } = fakeDeps({ others: [{ pid: 7, name: 'chrome.exe', cmd: '', exe: 'C:/Users/x/AppData/Local/ms-playwright/chromium-1200/chrome-win/chrome.exe' }] });
  assert.throws(() => runPhase1([...BASE, '--approve-llm', '--only', 'defects-baseline'], d), /defects-baseline refused/);
  assert.equal(calls.length, 0);
  const quiet = fakeDeps();
  assert.deepEqual(runPhase1([...BASE, '--approve-llm'], quiet.d).done, STAGES);
});

test('blockingProcesses: excludes self, ancestors and descendants; ignores the desktop browser', () => {
  const list = [
    { pid: 1, ppid: 0, name: 'explorer.exe' },
    { pid: 10, ppid: 1, name: 'node.exe', cmd: 'npm run phase1' }, // ancestor (npm)
    { pid: 20, ppid: 10, name: 'node.exe', cmd: 'node tools/research/run-phase1.js' }, // self
    { pid: 30, ppid: 20, name: 'node.exe', cmd: 'ts-node src/rq3/generate-cli.ts' }, // child
    { pid: 40, ppid: 1, name: 'chrome.exe', cmd: '"C:/Program Files/Google/Chrome/Application/chrome.exe"', exe: 'C:/Program Files/Google/Chrome/Application/chrome.exe' },
    { pid: 50, ppid: 1, name: 'node.exe', cmd: 'node vite preview' },
    { pid: 60, ppid: 1, name: 'chrome-headless-shell.exe', cmd: '', exe: 'C:/x/ms-playwright/chromium_headless_shell-1200/chrome-headless-shell.exe' },
  ];
  assert.deepEqual(blockingProcesses(list, 20).map((p) => p.pid), [50, 60]);
});

test('--max-attempts-per-unit: default 3 blocks a unit with 3 invalid attempts; 4 allows exactly one more', () => {
  const three = [1, 2, 3].map(() => logLine({ specId: 'logout', repeat: 1, status: 'invalid_api' })).join('\n');
  const dflt = fakeDeps({ runsLog: { 'demo-site-v1': three } });
  assert.throws(() => runPhase1([...BASE, '--approve-llm'], dflt.d), (e) => e.exitCode === 5 && /3\+ invalid attempts/.test(e.message));
  const four = fakeDeps({ runsLog: { 'demo-site-v1': three } });
  runPhase1([...BASE, '--approve-llm', '--max-attempts-per-unit', '4'], four.d);
  assert.equal(four.calls.filter((c) => c.script === 'rq3:generate' && !c.args.includes('--dry-run')).length, 1);
  const fourFailed = fakeDeps({ runsLog: { 'demo-site-v1': three + '\n' + logLine({ specId: 'logout', repeat: 1, status: 'invalid_api' }) } });
  assert.throws(() => runPhase1([...BASE, '--approve-llm', '--max-attempts-per-unit', '4'], fourFailed.d), /4\+ invalid attempts/);
  assert.throws(() => runPhase1([...BASE, '--max-attempts-per-unit', '0'], fakeDeps().d), /--max-attempts-per-unit/);
});
