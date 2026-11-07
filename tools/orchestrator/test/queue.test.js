'use strict';
// Queue tests (node --test tools/orchestrator/test). Fake agents and a stubbed agy
// launcher only: no real agent, no LLM. Every git operation happens in a throwaway
// repository under the OS temp folder.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { makeRepo, writeTask, sh, FAKE, ORCH } = require('./helpers');
const { runQueue, parseQueueArgs, parseQueueFile, QueueRefused } = require('../delegate-queue');
const { createAdapter } = require('../lib/adapters');
const { createAgyAdapter } = require('../lib/adapters/agy');
const { assertAllowed } = require('../lib/git');

const CAPS = { maxTasks: 10, maxTotalTokens: 1_000_000, maxMinutes: 120 };
const quiet = () => {};

function setup(env, specs) {
  // specs: [[id, fakeScriptName, taskOverrides?], …]
  const scripts = {};
  for (const [id, script, over] of specs) {
    writeTask(env, { id, ...(over ?? {}) });
    scripts[id] = script;
  }
  const queueFile = path.join(env.tasksDir, 'QUEUE-test.md');
  fs.writeFileSync(queueFile, `# Queue\n\n${specs.map(([id]) => `- ${id}`).join('\n')}\n`);
  return { queueFile, scripts };
}

const opts = (env, queueFile, adapterFor, extra = {}) => ({
  queueFile,
  caps: CAPS,
  confirm: true,
  adapterFor,
  repo: env.repo,
  tasksDir: env.tasksDir,
  runsDir: env.runsDir,
  outboxDir: env.outboxDir,
  worktreesDir: env.worktreesDir,
  lockFile: path.join(env.runsDir, 'queue.lock'),
  commandTimeoutMs: 60_000,
  log: quiet,
  ...extra,
});

const fakeFor = (scripts) => (task) => createAdapter('fake', { script: FAKE(scripts[task.id]) });

test('queue: CLI requires the three caps and the pre-flight confirmation; queue file format', () => {
  assert.throws(() => parseQueueArgs(['q/QUEUE-a.md', '--max-tasks', '2', '--max-minutes', '10']), /--max-total-tokens is required/);
  assert.throws(() => parseQueueArgs(['q/QUEUE-a.md', '--max-tasks', '0', '--max-total-tokens', '5', '--max-minutes', '10']), /must be a positive number/);
  assert.deepEqual(parseQueueArgs(['q/QUEUE-a.md', '--max-tasks', '2', '--max-total-tokens', '500000', '--max-minutes', '60', '--i-confirm-preflight']), {
    queueFile: 'q/QUEUE-a.md',
    maxTasks: 2,
    maxTotalTokens: 500000,
    maxMinutes: 60,
    confirm: true,
  });
  const env = makeRepo();
  try {
    const f = path.join(env.tasksDir, 'QUEUE-x.md');
    fs.writeFileSync(f, '# x\n\n- T-1\n* `T-2`\nnot a task\n- T-3\n');
    assert.deepEqual(parseQueueFile(f), ['T-1', 'T-2', 'T-3']);
    fs.writeFileSync(f, '- T-1\n- T-1\n');
    assert.throws(() => parseQueueFile(f), /listed twice/);
  } finally {
    env.cleanup();
  }
});

test('queue: without --i-confirm-preflight nothing starts (checklist printed, no branch, no lock)', async () => {
  const env = makeRepo();
  try {
    const { queueFile, scripts } = setup(env, [['T-200', 'good']]);
    const lines = [];
    await assert.rejects(runQueue({ ...opts(env, queueFile, fakeFor(scripts)), confirm: false, log: (l) => lines.push(l) }), QueueRefused);
    assert.match(lines.join('\n'), /Pre-flight checklist/);
    assert.match(lines.join('\n'), /\.env is moved OUT of the repository/);
    assert.equal(sh(env.repo, 'branch', '--list', 'task/*'), '');
    assert.equal(fs.existsSync(path.join(env.runsDir, 'queue.lock')), false);
  } finally {
    env.cleanup();
  }
});

test('queue: runs tasks in order and stops at the first REJECT; later tasks are not run; never merges', async () => {
  const env = makeRepo();
  try {
    const { queueFile, scripts } = setup(env, [['T-200', 'good'], ['T-201', 'liar'], ['T-202', 'good']]);
    const mainBefore = sh(env.repo, 'rev-parse', 'HEAD');
    const s = await runQueue(opts(env, queueFile, fakeFor(scripts)));
    assert.equal(s.stopReason, 'reject');
    assert.match(s.stopDetail, /^T-201: acceptance command failed/);
    assert.deepEqual(s.tasks.map((t) => [t.id, t.verdict]), [['T-200', 'PASS'], ['T-201', 'REJECT']]);
    assert.deepEqual(s.notRun, ['T-202']);
    // each task keeps its own branch; main never moves; nothing is merged
    assert.equal(sh(env.repo, 'rev-parse', 'HEAD'), mainBefore);
    assert.equal(s.mainHeadAfter, mainBefore);
    assert.equal(sh(env.repo, 'branch', '--list', 'task/*').split('\n').map((b) => b.trim()).sort().join(','), 'task/T-200,task/T-201');
    assert.equal(sh(env.repo, 'branch', '--merged', 'HEAD', '--list', 'task/T-200'), ''); // not merged into main
    // summary files
    const dir = path.join(env.runsDir, 'QUEUE-test');
    const json = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf-8'));
    assert.equal(json.stopReason, 'reject');
    assert.equal(json.merged, false);
    assert.equal(json.pushed, false);
    const md = fs.readFileSync(path.join(dir, 'SUMMARY.md'), 'utf-8');
    assert.match(md, /\*\*Stopped: reject\*\*/);
    assert.match(md, /\| 1 \| T-200 \| PASS \|/);
    assert.match(md, /Not run: T-202/);
    assert.equal(fs.existsSync(path.join(env.runsDir, 'queue.lock')), false, 'lock released');
  } finally {
    env.cleanup();
  }
});

test('queue: all PASS -> completed', async () => {
  const env = makeRepo();
  try {
    const { queueFile, scripts } = setup(env, [['T-200', 'good'], ['T-201', 'good']]);
    const s = await runQueue(opts(env, queueFile, fakeFor(scripts)));
    assert.equal(s.stopReason, 'completed');
    assert.deepEqual(s.notRun, []);
  } finally {
    env.cleanup();
  }
});

test('queue: stops on the token cap (sum of agy usage.total_tokens)', async () => {
  const env = makeRepo();
  try {
    const { queueFile } = setup(env, [['T-200'], ['T-201'], ['T-202']]);
    const out = '{"status":"SUCCESS","response":"done","usage":{"total_tokens":600},"denied_actions":[]}';
    const agyFor = () =>
      createAgyAdapter({
        agyPath: 'x',
        launcher: async (bin, args, o) => {
          fs.appendFileSync(path.join(o.cwd, 'tools/orchestrator/smoke/smoke-target.js'), '// smoke: by agy (stub)\n');
          fs.appendFileSync(o.logFile, `${out}\n`);
          return { exitCode: 0, timedOut: false, durationMs: 1 };
        },
      });
    const s = await runQueue({ ...opts(env, queueFile, agyFor), caps: { ...CAPS, maxTotalTokens: 1000 } });
    assert.equal(s.stopReason, 'max-total-tokens');
    assert.equal(s.stopDetail, '1200 >= 1000');
    assert.deepEqual(s.tasks.map((t) => [t.id, t.verdict, t.tokens]), [['T-200', 'PASS', 600], ['T-201', 'PASS', 600]]);
    assert.deepEqual(s.notRun, ['T-202']);
    assert.equal(s.totalTokens, 1200);
  } finally {
    env.cleanup();
  }
});

test('queue: stops on a main-checkout guard violation', async () => {
  const env = makeRepo();
  try {
    const { queueFile, scripts } = setup(env, [['T-200', 'main-edit'], ['T-201', 'good']]);
    const s = await runQueue(opts(env, queueFile, fakeFor(scripts)));
    assert.equal(s.stopReason, 'main-checkout-guard');
    assert.equal(s.stopDetail, 'new change: web-test-agent/README.md');
    assert.deepEqual(s.notRun, ['T-201']);
  } finally {
    env.cleanup();
  }
});

test('queue: stops on a task timeout, and on the minutes cap before starting a task that could exceed it', async () => {
  const env = makeRepo();
  try {
    const { queueFile, scripts } = setup(env, [['T-200', 'sleeper', { max_minutes: 0.03 }], ['T-201', 'good']]);
    const s = await runQueue(opts(env, queueFile, fakeFor(scripts)));
    assert.equal(s.stopReason, 'task-timeout');
    assert.deepEqual(s.notRun, ['T-201']);
  } finally {
    env.cleanup();
  }
  const env2 = makeRepo();
  try {
    const { queueFile, scripts } = setup(env2, [['T-200', 'good', { max_minutes: 5, max_attempts: 2 }]]);
    const s = await runQueue({ ...opts(env2, queueFile, fakeFor(scripts)), caps: { ...CAPS, maxMinutes: 9 } });
    assert.equal(s.stopReason, 'max-minutes');
    assert.match(s.stopDetail, /T-200 could take up to 10 min; cap 9/);
    assert.deepEqual(s.tasks, []);
    assert.equal(sh(env2.repo, 'branch', '--list', 'task/*'), '');
  } finally {
    env2.cleanup();
  }
});

test('queue: max-tasks cap', async () => {
  const env = makeRepo();
  try {
    const { queueFile, scripts } = setup(env, [['T-200', 'good'], ['T-201', 'good']]);
    const s = await runQueue({ ...opts(env, queueFile, fakeFor(scripts)), caps: { ...CAPS, maxTasks: 1 } });
    assert.equal(s.stopReason, 'max-tasks');
    assert.deepEqual(s.notRun, ['T-201']);
  } finally {
    env.cleanup();
  }
});

test('queue: a held lock file refuses a second queue (and is left alone)', async () => {
  const env = makeRepo();
  try {
    const { queueFile, scripts } = setup(env, [['T-200', 'good']]);
    fs.mkdirSync(env.runsDir, { recursive: true });
    const lock = path.join(env.runsDir, 'queue.lock');
    fs.writeFileSync(lock, '{"pid":1,"queue":"other"}');
    await assert.rejects(runQueue(opts(env, queueFile, fakeFor(scripts))), /another queue holds the lock .*"queue":"other"/);
    assert.equal(fs.readFileSync(lock, 'utf-8'), '{"pid":1,"queue":"other"}');
    assert.equal(sh(env.repo, 'branch', '--list', 'task/*'), '');
  } finally {
    env.cleanup();
  }
});

test('queue: refuses a tree with tracked changes before taking the lock or creating anything', async () => {
  const env = makeRepo();
  try {
    const { queueFile, scripts } = setup(env, [['T-200', 'good']]);
    fs.appendFileSync(path.join(env.repo, 'web-test-agent', 'README.md'), 'dirty\n');
    await assert.rejects(runQueue(opts(env, queueFile, fakeFor(scripts))), /uncommitted changes to tracked files/);
    assert.equal(fs.existsSync(path.join(env.runsDir, 'queue.lock')), false);
    assert.equal(sh(env.repo, 'branch', '--list', 'task/*'), '');
  } finally {
    env.cleanup();
  }
});

test('queue: never calls git push or merge (runtime guard + source scan of delegate-queue.js)', () => {
  for (const args of [['push'], ['merge', 'task/T-200'], ['rebase', 'main'], ['cherry-pick', 'abc']]) assert.throws(() => assertAllowed(args), /refused/, args.join(' '));
  const src = fs.readFileSync(path.join(ORCH, 'delegate-queue.js'), 'utf-8');
  assert.doesNotMatch(src, /['"`](push|merge|rebase|cherry-pick|clean)['"`]/);
  assert.doesNotMatch(src, /--force|--hard|['"`]-f['"`]|['"`]-D['"`]/);
  assert.doesNotMatch(src, /child_process/, 'delegate-queue.js runs no process itself (git goes through lib/git.js)');
});
