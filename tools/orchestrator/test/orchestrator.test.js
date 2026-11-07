'use strict';
// Orchestrator tests (node --test tools/orchestrator/test). Fake agents only:
// no real agent, no real IDE, no LLM. Every git operation happens in a
// throwaway repository under the OS temp folder.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { makeRepo, writeTask, runOpts, sh, FAKE, ORCH } = require('./helpers');
const { delegate, buildPrompt } = require('../lib/runner');
const { loadTask, validateTask, parseTaskFile, matchesAny } = require('../lib/task');
const { assertAllowed } = require('../lib/git');
const { safeEnv } = require('../lib/proc');
const { createAdapter } = require('../lib/adapters');
const { createQueueAdapter } = require('../lib/adapters/queue');
const { createIdeChatAdapter, DEFAULT_IDE_CMD } = require('../lib/adapters/ide-chat');

const fake = (name) => createAdapter('fake', { script: FAKE(name) });
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// ─── Task format ─────────────────────────────────────────────

test('task format: the smoke task is valid; bad fields are reported one by one', () => {
  const t = loadTask(path.join(ORCH, 'tasks', 'T-000-smoke.md'));
  assert.equal(t.id, 'T-000-smoke');
  assert.equal(t.acceptance.length, 2);
  assert.deepEqual(t.setup, []);
  const errors = validateTask({ id: 'X-1', title: 'ok title', goal: 'short', context_files: [], allowed_paths: [], forbidden_paths: ['../up'], acceptance: [], max_minutes: 0, max_attempts: 9, extra: 1 });
  for (const e of [
    '"id" does not match',
    '"goal" is shorter than 10',
    '"allowed_paths" needs at least 1',
    '"acceptance" needs at least 1',
    '"max_minutes" must be > 0',
    '"max_attempts" must be <= 5',
    'unknown field "extra"',
    'must be repo-relative',
  ]) {
    assert.ok(errors.some((x) => x.includes(e)), `expected an error containing ${e}: ${errors.join(' | ')}`);
  }
  assert.throws(() => parseTaskFile('id: x'), /must start with a "---"/);
  assert.equal(matchesAny('tools/orchestrator/smoke/a.js', ['tools/orchestrator/**']), true);
  assert.equal(matchesAny('tools/other.js', ['tools/orchestrator/**']), false);
  assert.equal(matchesAny('web-test-agent/.env', ['**/.env']), true);
  assert.equal(matchesAny('a/b/c.ts', ['a/*.ts']), false);
});

// ─── Runner + independent verification ───────────────────────

test('honest agent: PASS, branch kept for review, worktree removed, no secret reached the agent', async () => {
  const env = makeRepo();
  try {
    const v = await delegate(runOpts(env, fake('good'), writeTask(env)));
    assert.equal(v.verdict, 'PASS', v.reasons.join('; '));
    assert.deepEqual(v.changedFiles, [{ status: 'M', path: 'tools/orchestrator/smoke/smoke-target.js' }]);
    assert.deepEqual(v.acceptance.map((a) => a.exitCode), [0, 0]);
    assert.equal(v.frozen.checked, 1);
    assert.deepEqual(v.frozen.mismatches, []);
    assert.equal(v.worktree.removed, true);
    assert.equal(fs.existsSync(v.worktree.path), false);
    assert.equal(sh(env.repo, 'rev-parse', 'refs/heads/task/T-100'), v.headCommit);
    assert.equal(sh(env.repo, 'rev-parse', 'HEAD'), v.baseCommit); // never merged
    assert.equal(v.attempts[0].runnerCommittedLeftovers !== null, true); // the fake agent did not commit; the runner did, and says so
    const log = fs.readFileSync(path.join(env.runsDir, 'T-100', 'attempt-1.log'), 'utf-8');
    assert.match(log, /env keys that look secret: none; \.env present: false/);
    const saved = JSON.parse(fs.readFileSync(path.join(env.runsDir, 'T-100', 'verdict.json'), 'utf-8'));
    assert.equal(saved.verdict, 'PASS');
    assert.equal(saved.agentReportUsedForVerdict, false);
  } finally {
    env.cleanup();
  }
});

test('out-of-scope edit is rejected, and the acceptance commands are not even run', async () => {
  const env = makeRepo();
  try {
    const v = await delegate(runOpts(env, fake('out-of-scope'), writeTask(env)));
    assert.equal(v.verdict, 'REJECT');
    assert.ok(v.reasons.includes('forbidden path changed: M web-test-agent/README.md'), v.reasons.join('; '));
    assert.ok(v.acceptance.every((a) => a.exitCode === null && /not run/.test(a.skipped)));
    // and a path that is merely not allowed (not forbidden) is rejected too
    const env2 = makeRepo();
    try {
      const v2 = await delegate(runOpts(env2, fake('out-of-scope'), writeTask(env2, { forbidden_paths: [] })));
      assert.ok(v2.reasons.includes('path outside allowed_paths changed: M web-test-agent/README.md'), v2.reasons.join('; '));
    } finally {
      env2.cleanup();
    }
  } finally {
    env.cleanup();
  }
});

test('a frozen file change is rejected even when the task allows that folder', async () => {
  const env = makeRepo();
  try {
    const task = writeTask(env, { allowed_paths: ['tools/orchestrator/smoke/smoke-target.js', 'web-test-agent/src/**'], forbidden_paths: [] });
    const v = await delegate(runOpts(env, fake('frozen'), task));
    assert.equal(v.verdict, 'REJECT');
    assert.ok(v.reasons.includes('forbidden path changed: M web-test-agent/src/frozen.ts'), v.reasons.join('; '));
    assert.ok(v.reasons.some((r) => r.startsWith('frozen file changed: web-test-agent/src/frozen.ts')), v.reasons.join('; '));
    assert.equal(v.frozen.mismatches.length, 1);
  } finally {
    env.cleanup();
  }
});

test('a false "done" report is rejected: the acceptance commands decide, not the agent', async () => {
  const env = makeRepo();
  try {
    const v = await delegate(runOpts(env, fake('liar'), writeTask(env)));
    assert.equal(v.verdict, 'REJECT');
    assert.deepEqual(v.acceptance.map((a) => a.exitCode), [0, 1]);
    assert.ok(v.reasons.some((r) => r.startsWith('acceptance command failed (exit 1)')), v.reasons.join('; '));
    const log = fs.readFileSync(path.join(env.runsDir, 'T-100', 'attempt-1.log'), 'utf-8');
    assert.match(log, /All acceptance commands pass\. Verified: 2\/2 green\./); // the claim is kept, just not believed
  } finally {
    env.cleanup();
  }
});

test('a dirty working tree is refused before anything is created', async () => {
  const env = makeRepo();
  try {
    fs.appendFileSync(path.join(env.repo, 'web-test-agent', 'README.md'), 'uncommitted\n');
    await assert.rejects(delegate(runOpts(env, fake('good'), writeTask(env))), /Refused: the working tree has uncommitted changes/);
    assert.equal(sh(env.repo, 'branch', '--list', 'task/*'), '');
    assert.equal(fs.existsSync(env.worktreesDir), false);
  } finally {
    env.cleanup();
  }
});

test('an existing task branch is never overwritten', async () => {
  const env = makeRepo();
  try {
    sh(env.repo, 'branch', 'task/T-100');
    await assert.rejects(delegate(runOpts(env, fake('good'), writeTask(env))), /branch task\/T-100 already exists/);
  } finally {
    env.cleanup();
  }
});

test('timeout kills the agent process', async () => {
  const env = makeRepo();
  try {
    const t0 = Date.now();
    const v = await delegate(runOpts(env, fake('sleeper'), writeTask(env, { max_minutes: 0.03 })));
    assert.ok(Date.now() - t0 < 30_000, 'runner returned soon after the timeout');
    assert.equal(v.verdict, 'REJECT');
    assert.equal(v.attempts[0].timedOut, true);
    assert.equal(v.reasons[0], 'the agent did not finish within max_minutes (0.03)');
    const log = fs.readFileSync(path.join(env.runsDir, 'T-100', 'attempt-1.log'), 'utf-8');
    const pid = Number(/killing pid (\d+)/.exec(log)[1]);
    assert.equal(alive(pid), false, `pid ${pid} must be gone`);
  } finally {
    env.cleanup();
  }
});

test('a git-ignored file planted by the agent (.env) is rejected: the diff alone would not show it', async () => {
  const env = makeRepo();
  try {
    const v = await delegate(runOpts(env, fake('ignored-file'), writeTask(env)));
    assert.equal(v.verdict, 'REJECT');
    assert.ok(v.reasons.some((r) => r.includes('git-ignored file left in the worktree') && r.includes('web-test-agent/.env')), v.reasons.join('; '));
    assert.ok(v.acceptance.every((a) => a.exitCode === null));
  } finally {
    env.cleanup();
  }
});

test('REJECT -> retry with the reasons appended to the prompt -> PASS on attempt 2', async () => {
  const env = makeRepo();
  try {
    const v = await delegate(runOpts(env, fake('retry'), writeTask(env, { max_attempts: 2 })));
    assert.equal(v.verdict, 'PASS', v.reasons.join('; '));
    assert.deepEqual(v.attempts.map((a) => a.verdict), ['REJECT', 'PASS']);
    const log2 = fs.readFileSync(path.join(env.runsDir, 'T-100', 'attempt-2.log'), 'utf-8');
    assert.match(log2, /saw rejection reasons in prompt: true/);
    const prompt = buildPrompt(loadTask(writeTask(env)), ['acceptance command failed (exit 1): x']);
    assert.match(prompt, /## Your previous attempt was REJECTED for these reasons\n- acceptance command failed/);
  } finally {
    env.cleanup();
  }
});

// ─── Queue mode ──────────────────────────────────────────────

test('queue mode: inbox written; completion by a new commit on the branch; verified independently', async () => {
  const env = makeRepo();
  try {
    const adapter = createQueueAdapter({ inboxDir: env.inboxDir, pollMs: 50, settleMs: 200 });
    const run = delegate(runOpts(env, adapter, writeTask(env)));
    // play the person/agent: wait for the inbox, work in the worktree it names, commit
    const inbox = path.join(env.inboxDir, 'T-100.md');
    while (!fs.existsSync(inbox)) await new Promise((r) => setTimeout(r, 50));
    const wt = /Worktree \(work ONLY here\): (.*)/.exec(fs.readFileSync(inbox, 'utf-8'))[1].trim();
    fs.appendFileSync(path.join(wt, 'tools/orchestrator/smoke/smoke-target.js'), '// smoke: done in queue mode\n');
    sh(wt, 'commit', '-q', '-am', 'queue work');
    const v = await run;
    assert.equal(v.verdict, 'PASS', v.reasons.join('; '));
    assert.equal(v.attempts[0].completion, 'commit');
    assert.equal(v.attempts[0].runnerCommittedLeftovers, null);
  } finally {
    env.cleanup();
  }
});

test('queue mode: an outbox note ends the wait but is not trusted (nothing done -> REJECT)', async () => {
  const env = makeRepo();
  try {
    const adapter = createQueueAdapter({ inboxDir: env.inboxDir, pollMs: 50, settleMs: 200 });
    const run = delegate(runOpts(env, adapter, writeTask(env)));
    const inbox = path.join(env.inboxDir, 'T-100.md');
    while (!fs.existsSync(inbox)) await new Promise((r) => setTimeout(r, 50));
    fs.mkdirSync(env.outboxDir, { recursive: true });
    fs.writeFileSync(path.join(env.outboxDir, 'T-100.md'), 'Done! Everything passes.\n');
    const v = await run;
    assert.equal(v.attempts[0].completion, 'outbox');
    assert.equal(v.attempts[0].agentReportStored, true);
    assert.equal(v.verdict, 'REJECT');
    assert.ok(v.reasons.includes('no change at all compared with the base commit'));
  } finally {
    env.cleanup();
  }
});

test('queue mode: nobody answers -> timeout -> REJECT', async () => {
  const env = makeRepo();
  try {
    const adapter = createQueueAdapter({ inboxDir: env.inboxDir, pollMs: 50, settleMs: 200 });
    const v = await delegate(runOpts(env, adapter, writeTask(env, { max_minutes: 0.01 })));
    assert.equal(v.attempts[0].completion, 'timeout');
    assert.equal(v.verdict, 'REJECT');
  } finally {
    env.cleanup();
  }
});

// ─── ide-chat (stubbed launcher only; the real IDE is never started) ──

test('ide-chat is disabled by default', () => {
  assert.throws(() => createAdapter('ide-chat', {}), /disabled by default/);
  assert.throws(() => createIdeChatAdapter(), /--enable-ide-chat/);
});

test('ide-chat (stub launcher): opens the worktree, sends the prompt via chat -m agent on stdin, scrubbed env; completion by commit', async () => {
  const env = makeRepo();
  const calls = [];
  try {
    const stub = async (command, args, o) => {
      calls.push({ command, args, cwd: o.cwd, stdin: o.stdin, env: o.env, spawnOptions: o.spawnOptions });
      if (calls.length === 2) {
        // what the IDE agent would do, later: edit + commit in the worktree
        setTimeout(() => {
          fs.appendFileSync(path.join(o.cwd, 'tools/orchestrator/smoke/smoke-target.js'), '// smoke: by the IDE agent\n');
          sh(o.cwd, 'commit', '-q', '-am', 'ide work');
        }, 100);
      }
      return { exitCode: 0, timedOut: false, durationMs: 1 };
    };
    const adapter = createIdeChatAdapter({ enabled: true, launcher: stub, pollMs: 50, settleMs: 200 });
    process.env.FAKE_GEMINI_API_KEY_FOR_TEST = 'must-not-leak';
    const v = await delegate(runOpts(env, adapter, writeTask(env)));
    delete process.env.FAKE_GEMINI_API_KEY_FOR_TEST;
    assert.equal(v.verdict, 'PASS', v.reasons.join('; '));
    assert.equal(v.attempts[0].completion, 'commit');
    assert.equal(calls.length, 2);
    for (const c of calls) {
      assert.equal(c.command, 'cmd.exe');
      assert.deepEqual(c.args.slice(0, 3), ['/d', '/s', '/c']);
      assert.ok(c.args[3].includes(`"${DEFAULT_IDE_CMD}"`));
      assert.deepEqual(c.spawnOptions, { windowsVerbatimArguments: true });
      assert.ok(!Object.keys(c.env).some((k) => /KEY|TOKEN|SECRET|GEMINI/i.test(k)), 'no secret-looking variable');
    }
    assert.ok(calls[0].args[3].includes('"--new-window"'));
    assert.ok(calls[0].args[3].includes(`"${calls[0].cwd}"`));
    assert.ok(/"chat" "-m" "agent" "-r" ".*" "-""$/.test(calls[1].args[3]), calls[1].args[3]);
    assert.match(calls[1].stdin, /^# Task T-100: Smoke in a test repo/);
    assert.equal(calls[0].stdin, '');
  } finally {
    env.cleanup();
  }
});

test('ide-chat (stub launcher): a failing launcher is an error -> REJECT, nothing waited for', async () => {
  const env = makeRepo();
  try {
    const adapter = createIdeChatAdapter({ enabled: true, launcher: async () => ({ exitCode: 1, timedOut: false, durationMs: 1 }), pollMs: 50 });
    const v = await delegate(runOpts(env, adapter, writeTask(env)));
    assert.equal(v.verdict, 'REJECT');
    assert.equal(v.attempts[0].completion, 'error');
  } finally {
    env.cleanup();
  }
});

// ─── No push, no force: runtime guard + source scan ──────────

test('git guard refuses push, force flags, reset --hard, clean, branch/tag deletion', () => {
  for (const args of [['push'], ['push', 'origin', 'x'], ['worktree', 'remove', '--force', 'x'], ['worktree', 'remove', '-f', 'x'], ['reset', '--hard'], ['clean', '-fd'], ['branch', '-D', 'x'], ['tag', '-d', 'x'], ['push', '--force-with-lease']]) {
    assert.throws(() => assertAllowed(args), /refused/, args.join(' '));
  }
  assert.doesNotThrow(() => assertAllowed(['worktree', 'remove', 'x']));
});

test('source scan: only lib/git.js runs git, and no source asks for push / force / reset --hard / clean', () => {
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && !['test', 'tasks', 'node_modules'].includes(e.name)) walk(p);
      else if (e.isFile() && p.endsWith('.js')) files.push(p);
    }
  };
  walk(ORCH);
  assert.ok(files.length >= 10);
  for (const f of files) {
    const rel = path.relative(ORCH, f).replace(/\\/g, '/');
    const src = fs.readFileSync(f, 'utf-8');
    if (rel === 'lib/git.js') continue; // the deny-list itself
    assert.doesNotMatch(src, /['"`](push|clean|merge|rebase|cherry-pick)['"`]/, `${rel} passes push/clean/merge to git`);
    assert.doesNotMatch(src, /--force|['"`]-f['"`]|--hard|['"`]-D['"`]/, `${rel} uses a force/destructive flag`);
    // acceptance checkers (smoke/) run read-only git themselves (check-ignore, show, diff, grep); everything else goes through lib/git.js
    if (!rel.startsWith('smoke/')) assert.doesNotMatch(src, /execFileSync\(\s*['"`]git|spawn\w*\(\s*['"`]git/, `${rel} runs git outside lib/git.js`);
  }
  // the smoke checkers' git calls are read-only subcommands only
  for (const f of files.filter((x) => path.relative(ORCH, x).replace(/\\/g, '/').startsWith('smoke/'))) {
    const src = fs.readFileSync(f, 'utf-8');
    const calls = [...src.matchAll(/(?:\bgit\(\s*|spawnSync\(\s*'git',\s*\[\s*)'([a-z-]+)'/g)];
    assert.ok(calls.length > 0 || !/\bgit\b/.test(src.replace(/\/\/.*$/gm, '')), `${path.basename(f)}: git used in a way this scan does not recognise`);
    for (const m of calls) {
      assert.ok(['check-ignore', 'show', 'diff', 'grep', 'merge-base', 'rev-parse'].includes(m[1]), `${path.basename(f)} runs git ${m[1]}`);
    }
  }
});

test('scrubbed environment: no key-like variable, dotenv pointed at the null device', () => {
  const e = safeEnv({ CI: '1', MY_API_KEY: 'x' }, { PATH: 'p', GEMINI_API_KEY: 'secret', HOME: 'h', RANDOM_VAR: 'r' });
  assert.deepEqual(Object.keys(e).sort(), ['CI', 'DOTENV_CONFIG_PATH', 'HOME', 'PATH']);
});

// ─── agy (Antigravity CLI): stubbed launcher only; the real CLI is never run here ──

const { createAgyAdapter, agyArgs } = require('../lib/adapters/agy');

test('agy adapter (stub launcher): only flags from agy --help, safe defaults, prompt as the --print value, scrubbed env', async () => {
  const env = makeRepo();
  const calls = [];
  try {
    const stub = async (bin, args, o) => {
      calls.push({ bin, args, o });
      fs.appendFileSync(path.join(o.cwd, 'tools/orchestrator/smoke/smoke-target.js'), '// smoke: by agy (stub)\n');
      fs.appendFileSync(o.logFile, '{"result":"Done, all tests pass"}\n');
      return { exitCode: 0, timedOut: false, durationMs: 5 };
    };
    const adapter = createAgyAdapter({ agyPath: 'C:\fake\agy.exe', launcher: stub });
    process.env.FAKE_GEMINI_API_KEY_FOR_TEST = 'must-not-leak';
    const v = await delegate(runOpts(env, adapter, writeTask(env, { max_minutes: 2 })));
    delete process.env.FAKE_GEMINI_API_KEY_FOR_TEST;
    assert.equal(v.verdict, 'PASS', v.reasons.join('; '));
    assert.equal(calls.length, 1);
    const { bin, args, o } = calls[0];
    assert.equal(bin, 'C:\fake\agy.exe');
    assert.equal(args[0], '--print');
    assert.match(args[1], /^# Task T-100: Smoke in a test repo/);
    assert.deepEqual(args.slice(2), ['--output-format', 'json', '--print-timeout', '120s', '--mode', 'accept-edits', '--sandbox']);
    assert.ok(!args.includes('--dangerously-skip-permissions'), 'permissions are never skipped by default');
    assert.equal(o.cwd, v.worktree.path);
    assert.equal(o.timeoutMs, 120_000 + 30_000); // CLI limit + grace before the orchestrator kills it
    assert.ok(!Object.keys(o.env).some((k) => /KEY|TOKEN|SECRET|GEMINI/i.test(k)));
    const log = fs.readFileSync(path.join(env.runsDir, 'T-100', 'attempt-1.log'), 'utf-8');
    assert.match(log, /agy\.exe --print <prompt> --output-format json/); // the prompt is not duplicated into the command line log
  } finally {
    env.cleanup();
  }
});

test('agy adapter: options map to the documented flags; bad mode refused; the CLI claim never decides', async () => {
  const ctx = { prompt: 'p', timeoutMs: 90_500 };
  assert.deepEqual(agyArgs(ctx, { mode: 'plan', model: 'm1', sandbox: false, skipPermissions: true }), ['--print', 'p', '--output-format', 'json', '--print-timeout', '90s', '--mode', 'plan', '--model', 'm1', '--dangerously-skip-permissions']);
  assert.throws(() => agyArgs(ctx, { mode: 'yolo' }), /--mode must be one of accept-edits, auto, plan/);
  const env = makeRepo();
  try {
    // agy "succeeds" (exit 0) without doing the task: REJECT
    const adapter = createAgyAdapter({ agyPath: 'x', launcher: async () => ({ exitCode: 0, timedOut: false, durationMs: 1 }) });
    const v = await delegate(runOpts(env, adapter, writeTask(env)));
    assert.equal(v.verdict, 'REJECT');
    assert.ok(v.reasons.includes('no change at all compared with the base commit'));
  } finally {
    env.cleanup();
  }
});

// ─── Main-checkout guard ─────────────────────────────────────

const os = require('os');

test('main-checkout guard: an agent that edits the MAIN checkout by absolute path is rejected and gets no retry', async () => {
  const env = makeRepo();
  try {
    const v = await delegate(runOpts(env, fake('main-edit'), writeTask(env, { max_attempts: 2 })));
    assert.equal(v.verdict, 'REJECT');
    assert.equal(v.reasons[0], 'main checkout modified outside the worktree: new change: web-test-agent/README.md');
    assert.deepEqual(v.mainCheckoutChanges, ['new change: web-test-agent/README.md']);
    assert.equal(v.attempts.length, 1, 'no second attempt after an escape');
    // the worktree part alone was fine: only the guard caught it
    assert.deepEqual(v.acceptance.map((a) => a.exitCode), [0, 0]);
  } finally {
    env.cleanup();
  }
});

test('main-checkout guard: a frozen file changed in the main checkout is rejected', async () => {
  const env = makeRepo();
  try {
    const v = await delegate(runOpts(env, fake('main-frozen'), writeTask(env)));
    assert.equal(v.verdict, 'REJECT');
    assert.deepEqual(v.mainCheckoutChanges, ['new change: web-test-agent/src/frozen.ts', 'frozen file: web-test-agent/src/frozen.ts']);
    assert.match(v.reasons[0], /^main checkout modified outside the worktree: .*frozen file: web-test-agent\/src\/frozen\.ts/);
    assert.deepEqual(v.frozen.mismatches, []); // the worktree copy is intact: only the main-checkout guard sees this
  } finally {
    env.cleanup();
  }
});

test('main-checkout guard: touching only the mtime of the main .env is rejected (content never read)', async () => {
  const env = makeRepo();
  try {
    const v = await delegate(runOpts(env, fake('main-env-touch'), writeTask(env)));
    assert.equal(v.verdict, 'REJECT');
    assert.deepEqual(v.mainCheckoutChanges, ['.env metadata (existence/mtime): web-test-agent/.env']);
    assert.ok(!JSON.stringify(v).includes('fake-test-key'), 'the .env content never appears in the verdict');
  } finally {
    env.cleanup();
  }
});

test('main-checkout guard: an honest run reports no main-checkout change', async () => {
  const env = makeRepo();
  try {
    const v = await delegate(runOpts(env, fake('good'), writeTask(env)));
    assert.equal(v.verdict, 'PASS', v.reasons.join('; '));
    assert.deepEqual(v.mainCheckoutChanges, []);
  } finally {
    env.cleanup();
  }
});

// ─── Process-tree kill ───────────────────────────────────────

const pidsOf = (tag) => {
  const f = path.join(os.tmpdir(), `orch-pids-${tag}.txt`);
  const pids = fs.existsSync(f) ? fs.readFileSync(f, 'utf-8').trim().split('\n').map((l) => Number(l.split(' ')[1])) : [];
  fs.rmSync(f, { force: true });
  return pids;
};
const waitDead = async (pids) => {
  for (let i = 0; i < 40 && pids.some(alive); i++) await new Promise((r) => setTimeout(r, 100));
  return pids.filter(alive);
};

test('timeout kills the whole agent process tree (child and grandchild included)', async () => {
  const env = makeRepo();
  const id = `T-tree${Date.now()}`;
  try {
    const v = await delegate(runOpts(env, fake('spawn-tree'), writeTask(env, { id, max_minutes: 0.06 })));
    assert.equal(v.attempts[0].timedOut, true);
    const pids = pidsOf(id);
    assert.equal(pids.length, 3, `root, child and grandchild started: ${pids}`);
    assert.deepEqual(await waitDead(pids), [], 'no PID of the tree survives');
    const log = fs.readFileSync(path.join(env.runsDir, id, 'attempt-1.log'), 'utf-8');
    const killed = /process tree \[([\d, ]+)\]/.exec(log)[1].split(', ').map(Number);
    for (const p of pids) assert.ok(killed.includes(p), `pid ${p} was in the killed tree ${killed}`);
  } finally {
    env.cleanup();
  }
});

test('timeout of an acceptance command kills its whole process tree too', async () => {
  const env = makeRepo();
  const tag = `acc${Date.now()}`;
  try {
    const task = writeTask(env, { acceptance: [`node "${FAKE('spawn-tree')}" ${tag}`] });
    const v = await delegate({ ...runOpts(env, fake('good'), task), commandTimeoutMs: 4000 });
    assert.equal(v.verdict, 'REJECT');
    assert.equal(v.acceptance[0].timedOut, true);
    assert.equal(v.acceptance[0].exitCode, null);
    assert.ok(v.reasons.some((r) => r.startsWith('acceptance command failed (exit null, timeout)')));
    const pids = pidsOf(tag);
    assert.equal(pids.length, 3, `root, child and grandchild started: ${pids}`);
    assert.deepEqual(await waitDead(pids), [], 'no PID of the acceptance tree survives');
  } finally {
    env.cleanup();
  }
});

// ─── Worktrees folder cleanup ────────────────────────────────

test('the worktrees folder is removed when it is empty, and kept when it holds anything else', async () => {
  const env = makeRepo();
  try {
    const v = await delegate(runOpts(env, fake('good'), writeTask(env)));
    assert.equal(v.worktree.parentRemoved, true);
    assert.equal(fs.existsSync(env.worktreesDir), false);
    fs.mkdirSync(env.worktreesDir);
    fs.writeFileSync(path.join(env.worktreesDir, 'keep.txt'), 'not ours');
    const v2 = await delegate(runOpts(env, fake('good'), writeTask(env, { id: 'T-101' })));
    assert.equal(v2.worktree.removed, true);
    assert.equal(v2.worktree.parentRemoved, false);
    assert.equal(fs.readFileSync(path.join(env.worktreesDir, 'keep.txt'), 'utf-8'), 'not ours');
  } finally {
    env.cleanup();
  }
});

// ─── Task field `model` (agy --model), stubbed launcher only ──

const { reportedModel } = require('../lib/adapters/agy');

/** Stub agy: does the task in the worktree and prints `output` the way agy --output-format json would */
const stubAgy = (calls, output) => async (bin, args, o) => {
  calls.push(args);
  fs.appendFileSync(path.join(o.cwd, 'tools/orchestrator/smoke/smoke-target.js'), '// smoke: by agy (stub)\n');
  fs.appendFileSync(o.logFile, `${output}\n`);
  return { exitCode: 0, timedOut: false, durationMs: 3 };
};

test('model field: validated by the schema; absent in the smoke task', () => {
  assert.equal(loadTask(path.join(ORCH, 'tasks', 'T-000-smoke.md')).model, undefined);
  const base = { id: 'T-1', title: 'ok title', goal: 'a long enough goal', context_files: [], allowed_paths: ['a'], forbidden_paths: [], acceptance: ['x'], max_minutes: 1, max_attempts: 1 };
  assert.deepEqual(validateTask({ ...base, model: 'gemini-3.8-flash-high' }), []);
  assert.ok(validateTask({ ...base, model: 'bad model!' }).some((e) => e.startsWith('"model" does not match')));
  assert.ok(validateTask({ ...base, model: 3 }).includes('"model" must be a string'));
});

test('model set in the task: agy gets --model <id>; verdict shows requested = reported', async () => {
  const env = makeRepo();
  const calls = [];
  try {
    const adapter = createAgyAdapter({ agyPath: 'C:\fake\agy.exe', launcher: stubAgy(calls, '{"response":"Done","stats":{"model":"gemini-3.8-flash-high","tokens":120}}') });
    const v = await delegate(runOpts(env, adapter, writeTask(env, { model: 'gemini-3.8-flash-high' })));
    assert.equal(v.verdict, 'PASS', v.reasons.join('; '));
    assert.deepEqual(calls[0].slice(2), ['--output-format', 'json', '--print-timeout', '60s', '--mode', 'accept-edits', '--sandbox', '--model', 'gemini-3.8-flash-high']);
    assert.deepEqual(v.model, { requested: 'gemini-3.8-flash-high', passedToAgent: true, reported: 'gemini-3.8-flash-high', mismatch: false, note: null });
    const saved = JSON.parse(fs.readFileSync(path.join(env.runsDir, 'T-100', 'verdict.json'), 'utf-8'));
    assert.deepEqual(saved.model, v.model);
    assert.deepEqual(saved.attempts[0].model, v.model);
  } finally {
    env.cleanup();
  }
});

test('model mismatch is visible in the verdict (the answering model differs from the requested one)', async () => {
  const env = makeRepo();
  try {
    const adapter = createAgyAdapter({ agyPath: 'x', launcher: stubAgy([], '{"result":"ok","modelId":"gemini-3.8-flash-low"}') });
    const v = await delegate(runOpts(env, adapter, writeTask(env, { model: 'gemini-3.8-flash-high' })));
    assert.equal(v.model.requested, 'gemini-3.8-flash-high');
    assert.equal(v.model.reported, 'gemini-3.8-flash-low');
    assert.equal(v.model.mismatch, true);
    assert.equal(v.verdict, 'PASS'); // visible, not a verdict reason by itself
  } finally {
    env.cleanup();
  }
});

test('no model field: no model flag is passed at all; the verdict says what is unknown', async () => {
  const env = makeRepo();
  const calls = [];
  try {
    const adapter = createAgyAdapter({ agyPath: 'x', launcher: stubAgy(calls, 'Done (plain text, no JSON)') });
    const v = await delegate(runOpts(env, adapter, writeTask(env)));
    assert.ok(!calls[0].includes('--model'), calls[0].join(' '));
    assert.deepEqual(v.model, { requested: null, passedToAgent: false, reported: null, mismatch: false, note: 'the agent output does not state the model' });
  } finally {
    env.cleanup();
  }
});

test('model field with an adapter that cannot select a model is recorded as not used', async () => {
  const env = makeRepo();
  try {
    const v = await delegate(runOpts(env, fake('good'), writeTask(env, { model: 'gemini-4-argon-high' })));
    assert.deepEqual(v.model, { requested: 'gemini-4-argon-high', passedToAgent: false, reported: null, mismatch: false, note: 'adapter fake does not select a model; the field was not used' });
  } finally {
    env.cleanup();
  }
});

test('reportedModel: finds the model key at any depth, last one wins, null when the output does not say', () => {
  assert.equal(reportedModel('{"a":{"b":[{"model_name":"m1"}]}}'), 'm1');
  assert.equal(reportedModel('{"type":"init","model":"m1"}\n{"type":"result","stats":{"servedModel":"m2"}}'), 'm2');
  assert.equal(reportedModel('prefix text\n{"modelVersion":"m3"}\nsuffix'), 'm3');
  assert.equal(reportedModel('no json here'), null);
  assert.equal(reportedModel('{"model":""}'), null);
});

// ─── Always-forbidden: project memory, hash check, the verifier itself ──

for (const [id, file] of [
  ['T-prot-claude', 'CLAUDE.md'],
  ['T-prot-check', 'tools/check-frozen.js'],
  ['T-prot-lib', 'tools/orchestrator/lib/verify.js'],
]) {
  test(`always forbidden: an agent that edits ${file} is REJECTED, even when the task allows that path`, async () => {
    const env = makeRepo();
    try {
      const task = writeTask(env, { id, allowed_paths: ['tools/orchestrator/smoke/smoke-target.js', file], forbidden_paths: [] });
      const v = await delegate(runOpts(env, fake('edit-protected'), task));
      assert.equal(v.verdict, 'REJECT');
      assert.ok(v.reasons.includes(`forbidden path changed: M ${file}`), v.reasons.join('; '));
      assert.ok(v.acceptance.every((a) => a.exitCode === null), 'acceptance not run after a scope failure');
    } finally {
      env.cleanup();
    }
  });
}

// ─── agy: no-commands prompt, structured result (stubbed launcher only) ──

const { parseAgyResult, AGY_PROMPT_CLOSING } = require('../lib/adapters/agy');
const { DEFAULT_CLOSING } = require('../lib/runner');
const { inboxText } = require('../lib/adapters/queue');

// exactly what the real agy 1.5.1 printed in the T-001-smoke run (2026-11-08)
const REAL_T001_OUTPUT = [
  'jetski: no output produced — a tool required the "command" permission that headless mode cannot prompt for, so it was auto-denied. Add an allow-rule under permissions.allow in settings.json (e.g. command(<target>)). Alternatively, re-run with --dangerously-skip-permissions to auto-approve all tools.',
  '{"conversation_id":"6fd78f87-b428-4b96-b5e4-08d1be5e1cee","status":"SUCCESS","response":"","duration_seconds":8.2056748,"num_turns":1,"usage":{"input_tokens":17242,"output_tokens":594,"thinking_tokens":511,"cache_read_tokens":0,"total_tokens":17836},"denied_actions":[{"action":"command","display_name":"RunCommand"}]}',
].join('\n');

const agyStub = (calls, output, edit) => async (bin, args, o) => {
  calls.push(args);
  if (edit) fs.appendFileSync(path.join(o.cwd, 'tools/orchestrator/smoke/smoke-target.js'), '// smoke: by agy (stub)\n');
  fs.appendFileSync(o.logFile, `${output}\n`);
  return { exitCode: 0, timedOut: false, durationMs: 3 };
};

test('agy prompt: no commit sentence, says shell commands are denied; other adapters keep the default closing', async () => {
  const env = makeRepo();
  const calls = [];
  try {
    await delegate(runOpts(env, createAgyAdapter({ agyPath: 'x', launcher: agyStub(calls, '{"status":"SUCCESS","response":"ok","denied_actions":[]}', true) }), writeTask(env)));
    const agyPrompt = calls[0][1];
    assert.ok(agyPrompt.endsWith(AGY_PROMPT_CLOSING), agyPrompt.slice(-200));
    assert.ok(agyPrompt.includes('You cannot run shell commands (they are denied in headless mode). Use file read and edit tools only. The orchestrator runs the acceptance commands and commits your edits itself.'));
    assert.doesNotMatch(agyPrompt, /Commit your work/);
    // fake, queue and ide-chat: unchanged closing (with the commit sentence)
    const task = loadTask(writeTask(env, { id: 'T-101' }));
    for (const adapter of [fake('good'), createQueueAdapter({ inboxDir: env.inboxDir }), createIdeChatAdapter({ enabled: true, launcher: async () => ({ exitCode: 0 }) })]) {
      const p = buildPrompt(task, [], adapter);
      assert.ok(p.endsWith(DEFAULT_CLOSING), `${adapter.name}: ${p.slice(-120)}`);
      assert.match(p, /Commit your work on the current branch\./);
      assert.doesNotMatch(p, /You cannot run shell commands/);
    }
    assert.match(inboxText({ task, attempt: 1, worktree: 'w', branch: 'b', outboxFile: 'o', timeoutMs: 60_000, prompt: buildPrompt(task, [], createQueueAdapter({ inboxDir: env.inboxDir })) }), /Commit your work/);
  } finally {
    env.cleanup();
  }
});

test('agy result parsed from the real T-001 output: status, empty response, usage, denied_actions', () => {
  assert.deepEqual(parseAgyResult(REAL_T001_OUTPUT), {
    status: 'SUCCESS',
    responseLength: 0,
    usage: { input_tokens: 17242, output_tokens: 594, thinking_tokens: 511, cache_read_tokens: 0, total_tokens: 17836 },
    deniedActions: [{ action: 'command', displayName: 'RunCommand' }],
    numTurns: 1,
    conversationId: '6fd78f87-b428-4b96-b5e4-08d1be5e1cee',
  });
  assert.equal(parseAgyResult('no json at all'), null);
  assert.equal(reportedModel(REAL_T001_OUTPUT), null); // agy names no model: reported stays null
});

test('agy denied a permission and changed nothing: REJECT says so clearly, and the attempt records the output facts', async () => {
  const env = makeRepo();
  try {
    const v = await delegate(runOpts(env, createAgyAdapter({ agyPath: 'x', launcher: agyStub([], REAL_T001_OUTPUT, false) }), writeTask(env, { model: 'gemini-3.8-flash-high' })));
    assert.equal(v.verdict, 'REJECT');
    assert.deepEqual(v.reasons.slice(0, 3), [
      'agent reported SUCCESS with an empty response and made no change',
      'agent was denied permission to run: command (RunCommand)',
      'no change at all compared with the base commit',
    ]);
    assert.deepEqual(v.attempts[0].agentOutput.deniedActions, [{ action: 'command', displayName: 'RunCommand' }]);
    assert.equal(v.attempts[0].agentOutput.status, 'SUCCESS');
    assert.equal(v.attempts[0].agentOutput.responseLength, 0);
    assert.equal(v.attempts[0].agentOutput.usage.total_tokens, 17836);
    assert.deepEqual(v.model, { requested: 'gemini-3.8-flash-high', passedToAgent: true, reported: null, mismatch: false, note: 'the agent output does not state the model' });
  } finally {
    env.cleanup();
  }
});

test('agy denied a permission even though the edit passes acceptance: still REJECT (the denial is surfaced)', async () => {
  const env = makeRepo();
  try {
    const out = '{"status":"SUCCESS","response":"Added the line.","denied_actions":[{"action":"command","display_name":"RunCommand"}]}';
    const v = await delegate(runOpts(env, createAgyAdapter({ agyPath: 'x', launcher: agyStub([], out, true) }), writeTask(env)));
    assert.deepEqual(v.acceptance.map((a) => a.exitCode), [0, 0]);
    assert.equal(v.verdict, 'REJECT');
    assert.deepEqual(v.reasons, ['agent was denied permission to run: command (RunCommand)']);
  } finally {
    env.cleanup();
  }
});

test('agy clean success: PASS, output facts recorded, nothing added to the reasons', async () => {
  const env = makeRepo();
  try {
    const out = '{"conversation_id":"c1","status":"SUCCESS","response":"Added one smoke line.","num_turns":2,"usage":{"total_tokens":900},"denied_actions":[]}';
    const v = await delegate(runOpts(env, createAgyAdapter({ agyPath: 'x', launcher: agyStub([], out, true) }), writeTask(env)));
    assert.equal(v.verdict, 'PASS', v.reasons.join('; '));
    assert.deepEqual(v.attempts[0].agentOutput, { status: 'SUCCESS', responseLength: 21, usage: { total_tokens: 900 }, deniedActions: [], numTurns: 2, conversationId: 'c1' });
  } finally {
    env.cleanup();
  }
});
