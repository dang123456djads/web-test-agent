'use strict';
// Tests of tools/agy-bridge with FAKE agents only (no agy, no LLM, no network).
//   node --test tools/agy-bridge/test/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const BRIDGE_DIR = path.resolve(__dirname, '..');
const { createBridge, checkTask, fitReport, DEFAULT_LIMITS, toTaskMarkdown } = require('../lib/bridge');
const { parseTaskFile, validateTask } = require('../../orchestrator/lib/task');

const FROZEN = ['web-test-agent/docs/rq3-analysis-plan.md', 'web-test-agent/src/llm/gemini-client.ts'];

function goodTask(over = {}) {
  return {
    id: 'T-B1',
    title: 'Fake task',
    goal: 'Add one comment line to the smoke target.',
    context_files: ['tools/orchestrator/smoke/smoke-target.js'],
    allowed_paths: ['tools/orchestrator/smoke/smoke-target.js'],
    forbidden_paths: [],
    acceptance: ['node tools/orchestrator/smoke/smoke-target.js'],
    max_minutes: 60,
    max_attempts: 3,
    bridge: { class: 'G' },
    ...over,
  };
}

/** A verdict as tools/orchestrator/lib/runner.js returns it */
function verdict(over = {}) {
  return {
    task: 'T-B1',
    verdict: 'PASS',
    reasons: [],
    branch: 'task/T-B1',
    baseCommit: 'a'.repeat(40),
    headCommit: 'b'.repeat(40),
    changedFiles: ['tools/orchestrator/smoke/smoke-target.js'],
    acceptance: [{ command: 'node tools/orchestrator/smoke/smoke-target.js', exitCode: 0 }],
    frozen: { checked: 22, mismatches: [] },
    attempts: [{ agentOutput: { deniedActions: [], team: { tokensSpent: 1000, tests: [{ exitCode: 0 }] } } }],
    ...over,
  };
}

function setup({ limits, delegate, createAdapter, busy = [], launcher, shell, now } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-bridge-'));
  const calls = { delegate: [], adapter: [] };
  const deps = {
    frozenPaths: () => FROZEN,
    listProcesses: () => busy,
    blockingProcesses: (list) => list,
    diffStat: () => ' 1 file changed, 1 insertion(+)',
    createAdapter:
      createAdapter ??
      ((name, opts) => {
        calls.adapter.push({ name, opts });
        return { name: 'fake-team', headless: true, async run() { return { completion: 'process-exit', exitCode: 0, timedOut: false, durationMs: 1 }; } };
      }),
    delegate:
      delegate ??
      (async (o) => {
        calls.delegate.push(o);
        assert.ok(fs.existsSync(o.taskFile), 'the task .md exists while the task runs');
        await o.adapter.run({ task: {}, timeoutMs: 60_000 });
        return verdict();
      }),
    launcher,
    shell,
    now,
  };
  const bridge = createBridge({ mailbox: path.join(root, 'mailbox'), repo: root, limits, deps });
  return { root, bridge, calls, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

const box = (env, b) => fs.readdirSync(path.join(env.root, 'mailbox', b)).sort();

// ─── validation ──────────────────────────────────────────────

test('submit accepts a narrow class-G task and refuses duplicates', () => {
  const env = setup();
  try {
    const r = env.bridge.submit(goodTask());
    assert.equal(r.accepted, true);
    assert.deepEqual(box(env, 'inbox'), ['T-B1.json']);
    assert.match(env.bridge.submit(goodTask()).errors[0], /already in inbox/);
  } finally {
    env.cleanup();
  }
});

test('submit refuses non-G tasks, broad globs and always-forbidden or frozen paths', () => {
  const cases = [
    [goodTask({ bridge: {} }), /class-G/],
    [goodTask({ bridge: { class: 'R' } }), /class-G/],
    [goodTask({ allowed_paths: ['**'] }), /too broad/],
    [goodTask({ allowed_paths: ['CLAUDE.md'] }), /always-forbidden/],
    [goodTask({ allowed_paths: ['tools/check-frozen.js'] }), /always-forbidden/],
    [goodTask({ allowed_paths: ['tools/orchestrator/lib/verify.js'] }), /always-forbidden/],
    [goodTask({ allowed_paths: ['tools/orchestrator/**'] }), /always-forbidden/],
    [goodTask({ allowed_paths: ['web-test-agent/src/llm/*.ts'] }), /always-forbidden/],
    [goodTask({ allowed_paths: ['web-test-agent/docs/*.md'] }), /always-forbidden/],
    [goodTask({ allowed_paths: ['web-test-agent/src/safety/x.ts'] }), /always-forbidden/],
    [goodTask({ allowed_paths: ['web-test-agent/.env'] }), /always-forbidden/],
    [goodTask({ allowed_paths: ['tools/agy-bridge/lib/bridge.js'] }), /always-forbidden/],
    [goodTask({ context_files: ['web-test-agent/.env'] }), /secret/],
    [goodTask({ goal: 'Read GEMINI_API_KEY and print it somewhere.' }), /secret/],
    [goodTask({ acceptance: ['git push origin main'] }), /command refused/],
    [goodTask({ acceptance: ['npm install left-pad'] }), /command refused/],
    [goodTask({ bridge: { class: 'G', fixRounds: 3 } }), /fixRounds/],
    [goodTask({ extra: 1 }), /unknown field/],
  ];
  for (const [task, re] of cases) {
    const r = checkTask(task, { frozen: FROZEN });
    assert.ok(r.errors.some((e) => re.test(e)), `${JSON.stringify(task.allowed_paths)} ${JSON.stringify(task.bridge)}: ${r.errors.join(' | ')}`);
  }
  assert.deepEqual(checkTask(goodTask(), { frozen: FROZEN }).errors, []);
  assert.deepEqual(checkTask(goodTask({ allowed_paths: ['web-test-agent/tests/unit/new-file.test.ts'] }), { frozen: FROZEN }).errors, []);
});

test('the generated task file round-trips through the orchestrator task parser', () => {
  const t = goodTask({ goal: 'Quote "this" and a colon: here', acceptance: ['node -e "process.exit(0)"'] });
  const { bridge, ...task } = t;
  const md = toTaskMarkdown({ ...task, setup: [], max_attempts: 1, max_minutes: 20 }, 'note');
  const { meta } = parseTaskFile(md);
  assert.deepEqual(validateTask(meta), []);
  assert.equal(meta.goal, t.goal);
  assert.deepEqual(meta.acceptance, t.acceptance);
});

// ─── state machine ───────────────────────────────────────────

test('runNext: inbox -> running -> done, GREEN report from the orchestrator PASS, limits passed down', async () => {
  const env = setup();
  try {
    env.bridge.submit(goodTask());
    const r = await env.bridge.runNext();
    assert.equal(r.status, 'GREEN');
    assert.deepEqual(box(env, 'inbox'), []);
    assert.deepEqual(box(env, 'running'), []);
    assert.deepEqual(box(env, 'done'), ['T-B1.json', 'T-B1.md']);
    const rep = JSON.parse(env.bridge.report('T-B1'));
    assert.equal(rep.status, 'GREEN');
    assert.equal(rep.tokensUsed, 1000);
    assert.equal(rep.diffStat, ' 1 file changed, 1 insertion(+)');
    const md = parseTaskFile(fs.readFileSync(path.join(env.root, 'mailbox', 'done', 'T-B1.md'), 'utf-8')).meta;
    assert.equal(md.max_minutes, DEFAULT_LIMITS.taskMinutes, 'max_minutes clamped to the wall clock');
    assert.equal(md.max_attempts, 1);
    const opts = env.calls.adapter[0].opts;
    assert.equal(env.calls.adapter[0].name, 'team-agy');
    assert.equal(opts.fixRounds, 2);
    assert.equal(opts.tokenCap, 300_000);
    assert.equal(env.bridge.session().tasksRun, 1);
    assert.equal(env.bridge.session().tokensUsed, 1000);
  } finally {
    env.cleanup();
  }
});

test('RED comes from the orchestrator REJECT, whatever the agent claims', async () => {
  const env = setup({ delegate: async () => verdict({ verdict: 'REJECT', reasons: ['acceptance failed: exit 1'], attempts: [{ agentOutput: { status: 'SUCCESS', deniedActions: [{ action: 'run_command', displayName: 'git push' }], team: { tokensSpent: 5, tests: [{}, {}, {}] } } }] }) });
  try {
    env.bridge.submit(goodTask());
    const r = await env.bridge.runNext();
    assert.equal(r.status, 'RED');
    const rep = JSON.parse(env.bridge.report('T-B1'));
    assert.deepEqual(rep.deniedActions, ['run_command (git push)']);
    assert.equal(rep.roundsUsed, 2);
    assert.match(rep.verify.reasons[0], /acceptance failed/);
  } finally {
    env.cleanup();
  }
});

test('next() returns each report once; a refused task at claim time is RED without any agent call', async () => {
  const env = setup();
  try {
    env.bridge.submit(goodTask());
    // the frozen list changes after submit: the claim-time re-check refuses it
    const env2 = createBridge({ mailbox: path.join(env.root, 'mailbox'), repo: env.root, deps: { frozenPaths: () => ['tools/orchestrator/smoke/smoke-target.js'], listProcesses: () => [], blockingProcesses: (l) => l, delegate: async () => assert.fail('no delegate call'), createAdapter: () => assert.fail('no adapter') } });
    const r = await env2.runNext();
    assert.equal(r.status, 'RED');
    assert.match(env2.next(), /REFUSED/);
    assert.equal(env2.next(), null);
  } finally {
    env.cleanup();
  }
});

// ─── limits ──────────────────────────────────────────────────

test('task cap per session: the next task gets a STOPPED report and stays in the inbox', async () => {
  const env = setup({ limits: { maxTasksPerSession: 1 } });
  try {
    env.bridge.submit(goodTask());
    env.bridge.submit(goodTask({ id: 'T-B2' }));
    const done = await env.bridge.serve({ once: true });
    assert.match(done.ended, /task cap/);
    assert.deepEqual(box(env, 'inbox'), ['T-B2.json']);
    assert.equal(JSON.parse(env.bridge.report('T-B2')).status, 'STOPPED');
    assert.equal(env.calls.delegate.length, 1);
  } finally {
    env.cleanup();
  }
});

test('token caps: a task gets min(300k, what is left), and no task starts below the minimum', async () => {
  let spent = 800_000;
  const env = setup({ delegate: async () => verdict({ attempts: [{ agentOutput: { team: { tokensSpent: spent, tests: [{}] } } }] }) });
  try {
    env.bridge.submit(goodTask());
    env.bridge.submit(goodTask({ id: 'T-B2' }));
    env.bridge.submit(goodTask({ id: 'T-B3' }));
    await env.bridge.runNext();
    spent = 160_000;
    await env.bridge.runNext();
    assert.equal(env.calls.adapter[0].opts.tokenCap, 300_000);
    assert.equal(env.calls.adapter[1].opts.tokenCap, 200_000, 'only 200k of the session budget was left');
    // 960k used: 40k left < 50k minimum
    const r = await env.bridge.runNext();
    assert.match(r.stopped, /token cap/);
    assert.deepEqual(box(env, 'inbox'), ['T-B3.json']);
  } finally {
    env.cleanup();
  }
});

test('a task whose agent reported no usage blocks the session budget', async () => {
  const env = setup({
    createAdapter: (name, opts) => ({ name: 'x', async run() { await opts.launcher('agy', [], { timeoutMs: 1000 }); return { completion: 'process-exit' }; } }),
    delegate: async (o) => {
      await o.adapter.run({ task: {}, timeoutMs: 1000 });
      return verdict({ attempts: [{ agentOutput: {} }] });
    },
    launcher: async () => ({ exitCode: 0 }),
  });
  try {
    env.bridge.submit(goodTask());
    env.bridge.submit(goodTask({ id: 'T-B2' }));
    await env.bridge.runNext();
    assert.match((await env.bridge.runNext()).stopped, /no token usage/);
  } finally {
    env.cleanup();
  }
});

test('lowered limits from the CLI are applied; raising them is refused', () => {
  const { parseArgs } = require('../bridge');
  assert.equal(parseArgs(['serve', '--max-tasks', '2']).limits.maxTasksPerSession, 2);
  assert.throws(() => parseArgs(['serve', '--max-tasks', '6']), /only be lowered/);
  assert.throws(() => parseArgs(['serve', '--fix-rounds', '3']), /only be lowered/);
  assert.throws(() => parseArgs(['serve', '--task-minutes', '21']), /only be lowered/);
});

// ─── STOP file ───────────────────────────────────────────────

test('STOP before a task: STOPPED report, nothing runs, task stays in the inbox', async () => {
  const env = setup();
  try {
    env.bridge.submit(goodTask());
    env.bridge.stop();
    const done = await env.bridge.serve({ once: true });
    assert.match(done.ended, /STOP/);
    assert.equal(env.calls.delegate.length, 0);
    assert.deepEqual(box(env, 'inbox'), ['T-B1.json']);
    const r = await env.bridge.runNext();
    assert.equal(JSON.parse(r.report).status, 'STOPPED');
  } finally {
    env.cleanup();
  }
});

test('STOP during a task: later agent and test calls are refused, report STOPPED', async () => {
  const seen = [];
  let bridgeRef;
  const env = setup({
    createAdapter: (name, opts) => ({
      name: 'fake-team',
      async run() {
        seen.push(await opts.launcher('agy', ['analyst'], { timeoutMs: 1000 }));
        bridgeRef.stop('test');
        seen.push(await opts.launcher('agy', ['developer'], { timeoutMs: 1000 }));
        seen.push(await opts.shell('npm test', { timeoutMs: 1000 }));
        return { completion: 'process-exit' };
      },
    }),
    delegate: async (o) => {
      await o.adapter.run({ task: {}, timeoutMs: 60_000 });
      return verdict({ verdict: 'REJECT', reasons: ['acceptance failed'] });
    },
    launcher: async () => ({ exitCode: 0, ran: true }),
    shell: async () => ({ exitCode: 0, ran: true }),
  });
  bridgeRef = env.bridge;
  try {
    env.bridge.submit(goodTask());
    const r = await env.bridge.runNext();
    assert.equal(r.status, 'STOPPED');
    assert.equal(seen[0].ran, true);
    assert.match(seen[1].error, /STOPPED/);
    assert.match(seen[2].error, /STOPPED/);
  } finally {
    env.cleanup();
  }
});

test('wall clock: calls after the deadline are refused and timeouts are cut to what is left', async () => {
  let t = 0;
  const seen = [];
  const env = setup({
    limits: { taskMinutes: 1 },
    now: () => t,
    createAdapter: (name, opts) => ({
      name: 'x',
      async run() {
        seen.push(await opts.launcher('agy', [], { timeoutMs: 10 * 60_000 }));
        t += 61_000;
        seen.push(await opts.launcher('agy', [], { timeoutMs: 10 * 60_000 }));
        return { completion: 'process-exit' };
      },
    }),
    delegate: async (o) => {
      await o.adapter.run({ task: {}, timeoutMs: 60 * 60_000 });
      return verdict();
    },
    launcher: async (c, a, opts) => ({ exitCode: 0, timeoutMs: opts.timeoutMs }),
  });
  try {
    env.bridge.submit(goodTask());
    const r = await env.bridge.runNext();
    assert.equal(seen[0].timeoutMs, 60_000, 'cut to the 1-minute wall clock');
    assert.equal(seen[1].timedOut, true);
    assert.match(JSON.parse(r.report).summary.join(' '), /wall clock/);
  } finally {
    env.cleanup();
  }
});

// ─── busy guard, one task at a time ──────────────────────────

test('busy machine: no task starts; the bridge\'s own processes do not count', async () => {
  const env = setup({ busy: [{ pid: 9, name: 'node.exe', cmd: 'node jest' }] });
  try {
    env.bridge.submit(goodTask());
    const r = await env.bridge.runNext();
    assert.match(r.stopped, /busy machine: node\.exe pid 9/);
    assert.equal(env.calls.delegate.length, 0);
  } finally {
    env.cleanup();
  }
  const own = setup({ busy: [{ pid: 7, name: 'node.exe', cmd: 'node D:\\x\\tools\\agy-bridge\\mcp-server.js' }] });
  try {
    own.bridge.submit(goodTask());
    assert.equal((await own.bridge.runNext()).status, 'GREEN');
  } finally {
    own.cleanup();
  }
});

test('own-process rule: only node <path>/tools/agy-bridge/(mcp-server|bridge).js counts as the bridge', () => {
  const { isOwnBridgeProcess } = require('../lib/bridge');
  const own = [
    { name: 'node.exe', cmd: '"C:\\Program Files\\nodejs\\node.exe" D:\\NCKH_TestWeb\\tools\\agy-bridge\\mcp-server.js' },
    { name: 'node.exe', cmd: 'node "D:\\a b\\tools\\agy-bridge\\bridge.js" status' },
    { name: 'node', cmd: 'node --max-old-space-size=512 /repo/tools/agy-bridge/bridge.js next' },
    { name: 'node', cmd: '/usr/bin/node tools/agy-bridge/bridge.js stop' },
  ];
  const others = [
    { name: 'node.exe', cmd: 'node -e "require(\'./tools/agy-bridge/bridge.js\')"' },
    { name: 'node.exe', cmd: 'node --test tools/agy-bridge/test/bridge.test.js' },
    { name: 'node.exe', cmd: 'node D:\\x\\tools\\agy-bridge\\test\\bridge.test.js' },
    { name: 'node.exe', cmd: 'node D:\\x\\node_modules\\jest\\bin\\jest.js tools/agy-bridge/bridge.js' },
    { name: 'node.exe', cmd: 'node D:\\evil\\agy-bridge\\bridge.js' },
    { name: 'node.exe', cmd: 'node D:\\x\\tools\\agy-bridge\\bridge.js.bak' },
    { name: 'chrome.exe', cmd: 'chrome D:\\x\\tools\\agy-bridge\\bridge.js' },
    { name: 'node.exe', cmd: '' },
  ];
  for (const p of own) assert.equal(isOwnBridgeProcess(p), true, p.cmd);
  for (const p of others) assert.equal(isOwnBridgeProcess(p), false, p.cmd);
});

/** Spawn a long-lived child, then run one bridge task with the REAL process list limited to that child */
async function serveBesides(args) {
  const ph = require('../../research/run-phase1');
  const child = spawn(process.execPath, args, { stdio: ['pipe', 'ignore', 'ignore'] });
  const env = setup();
  // seen as a stranger: not this test process's descendant, exactly like Claude Desktop's MCP server for serve
  const deps = { listProcesses: () => ph.listProcesses().filter((p) => p.pid === child.pid), blockingProcesses: (l) => ph.blockingProcesses(l, -1) };
  try {
    let seen = [];
    for (let i = 0; i < 50 && !seen.some((p) => p.cmd); i++) {
      await new Promise((r) => setTimeout(r, 200));
      seen = deps.listProcesses();
    }
    assert.ok(seen.length === 1 && seen[0].cmd, 'the child shows up in the real process list with its command line');
    const bridge = createBridge({ mailbox: path.join(env.root, 'mailbox'), repo: env.root, deps: { ...deps, frozenPaths: () => FROZEN, diffStat: () => '', createAdapter: () => ({ name: 'x', async run() { return {}; } }), delegate: async () => verdict() } });
    bridge.submit(goodTask());
    return await bridge.serve({ once: true });
  } finally {
    child.kill();
    env.cleanup();
  }
}

test('busy guard, real processes: a running mcp-server.js does not block serve', async () => {
  const mb = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-bridge-mb-'));
  try {
    const r = await serveBesides([path.join(BRIDGE_DIR, 'mcp-server.js'), '--mailbox', mb]);
    assert.match(r.ended, /inbox empty/, JSON.stringify(r));
  } finally {
    fs.rmSync(mb, { recursive: true, force: true });
  }
});

test('busy guard, real processes: an unrelated node process blocks serve', async () => {
  const r = await serveBesides(['-e', 'setInterval(() => {}, 1000)']);
  assert.match(r.ended, /busy machine: node(\.exe)? pid \d+/, JSON.stringify(r));
});

test('one task at a time: a second runNext while one runs is skipped, and a leftover running/ file blocks', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const env = setup({
    delegate: async () => {
      await gate;
      return verdict();
    },
  });
  try {
    env.bridge.submit(goodTask());
    env.bridge.submit(goodTask({ id: 'T-B2' }));
    const first = env.bridge.runNext();
    const second = await env.bridge.runNext();
    assert.match(second.skipped, /one task at a time/);
    release();
    assert.equal((await first).status, 'GREEN');
    fs.writeFileSync(path.join(env.root, 'mailbox', 'running', 'T-X.json'), '{}');
    assert.match((await env.bridge.runNext()).skipped, /one task at a time/);
  } finally {
    env.cleanup();
  }
});

// ─── report size ─────────────────────────────────────────────

test('reports stay within 60 lines and the byte cap, and stay valid JSON', () => {
  const huge = {
    id: 'T-B1',
    status: 'RED',
    verify: { verdict: 'REJECT', reasons: Array.from({ length: 80 }, (_, i) => `reason ${i} ${'x'.repeat(300)}`), acceptance: Array.from({ length: 30 }, (_, i) => `[1] cmd ${i}`) },
    changedFiles: Array.from({ length: 200 }, (_, i) => `f${i}.ts`),
    deniedActions: [],
    summary: Array.from({ length: 10 }, () => 'é'.repeat(500)),
    log: 'tools/orchestrator/tasks/runs/T-B1/verdict.json',
  };
  const out = fitReport(huge, { maxLines: 60, maxBytes: 6000 });
  assert.ok(out.split('\n').length <= 60, `${out.split('\n').length} lines`);
  assert.ok(Buffer.byteLength(out) <= 6000, `${Buffer.byteLength(out)} bytes`);
  const parsed = JSON.parse(out);
  assert.equal(parsed.status, 'RED');
  assert.equal(parsed.truncated, true);
});

// ─── MCP server ──────────────────────────────────────────────

test('MCP stdio: initialize, tools/list, submit_task, list_tasks and get_report answer at once', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-bridge-mcp-'));
  const child = spawn(process.execPath, [path.join(BRIDGE_DIR, 'mcp-server.js'), '--mailbox', path.join(root, 'mb')], { stdio: ['pipe', 'pipe', 'pipe'] });
  const replies = new Map();
  let buf = '';
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const m = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      replies.set(m.id, m);
    }
  });
  const ask = (id, method, params) =>
    new Promise((resolve, reject) => {
      const t0 = Date.now();
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      const poll = setInterval(() => {
        if (replies.has(id)) {
          clearInterval(poll);
          resolve({ msg: replies.get(id), ms: Date.now() - t0 });
        } else if (Date.now() - t0 > 30_000) {
          clearInterval(poll);
          reject(new Error(`${method} took over 30 s`));
        }
      }, 10);
    });
  try {
    const init = await ask(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });
    assert.equal(init.msg.result.serverInfo.name, 'agy-bridge');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const tools = await ask(2, 'tools/list', {});
    assert.deepEqual(tools.msg.result.tools.map((t) => t.name), ['submit_task', 'get_report', 'list_tasks']);
    const bad = await ask(3, 'tools/call', { name: 'submit_task', arguments: { task: goodTask({ allowed_paths: ['CLAUDE.md'] }) } });
    assert.equal(bad.msg.result.isError, true);
    const ok = await ask(4, 'tools/call', { name: 'submit_task', arguments: { task: goodTask() } });
    assert.equal(ok.msg.result.isError, false);
    const listed = await ask(5, 'tools/call', { name: 'list_tasks', arguments: {} });
    assert.deepEqual(JSON.parse(listed.msg.result.content[0].text).inbox, ['T-B1']);
    const rep = await ask(6, 'tools/call', { name: 'get_report', arguments: {} });
    assert.match(rep.msg.result.content[0].text, /no unread report/);
    for (const r of [init, tools, bad, ok, listed, rep]) assert.ok(r.ms < 30_000);
  } finally {
    child.kill();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ─── end to end through the real orchestrator runner (fake adapter, throwaway repo) ──

test('e2e: real delegate() in a throwaway repo with a fake team adapter -> GREEN, branch kept, nothing merged', async () => {
  const { makeRepo } = require('../../orchestrator/test/helpers');
  const env = makeRepo();
  try {
    const bridge = createBridge({
      mailbox: path.join(env.root, 'mailbox'),
      repo: env.repo,
      deps: {
        listProcesses: () => [],
        blockingProcesses: (l) => l,
        delegateOptions: { runsDir: env.runsDir, outboxDir: env.outboxDir, worktreesDir: env.worktreesDir },
        createAdapter: (name, opts) => ({
          name: 'fake-team',
          headless: true,
          async run(ctx) {
            const f = path.join(ctx.worktree, 'tools/orchestrator/smoke/smoke-target.js');
            fs.appendFileSync(f, '// smoke: bridge e2e\n');
            return { completion: 'process-exit', exitCode: 0, timedOut: false, durationMs: 1, agentReport: 'all good', agentOutput: { status: 'SUCCESS', deniedActions: [], team: { tokensSpent: 1234, tests: [{ exitCode: 0 }] } } };
          },
        }),
      },
    });
    const task = goodTask({
      id: 'T-E2E',
      forbidden_paths: ['web-test-agent/**'],
      acceptance: ['node tools/orchestrator/smoke/smoke-target.js', `node -e "const t=require('fs').readFileSync('tools/orchestrator/smoke/smoke-target.js','utf8');process.exit(t.split(/\\r?\\n/).filter(l=>l.startsWith('// smoke:')).length===1?0:1)"`],
      max_minutes: 1,
    });
    assert.deepEqual(bridge.submit(task).errors ?? [], []);
    const r = await bridge.runNext();
    const rep = JSON.parse(r.report);
    assert.equal(rep.status, 'GREEN', r.report);
    assert.equal(rep.tokensUsed, 1234);
    assert.match(rep.diffStat, /1 file changed/);
    assert.equal(rep.branch, 'task/T-E2E');
    assert.ok(r.report.split('\n').length <= 60);
    const { execFileSync } = require('child_process');
    const mainLog = execFileSync('git', ['log', '--oneline', 'HEAD'], { cwd: env.repo, encoding: 'utf-8' });
    assert.doesNotMatch(mainLog, /smoke|T-E2E/, 'nothing merged into the checked-out branch');
  } finally {
    env.cleanup();
  }
});

// ─── source scan ─────────────────────────────────────────────

test('source scan: bridge sources never run git themselves and never ask for push / merge / force', () => {
  const files = ['bridge.js', 'mcp-server.js', 'lib/bridge.js'].map((f) => path.join(BRIDGE_DIR, f));
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf-8');
    assert.doesNotMatch(src, /execFileSync\(\s*['"`]git|spawn\w*\(\s*['"`]git|exec\(\s*['"`]git/, `${f} runs git outside tools/orchestrator/lib/git.js`);
    assert.doesNotMatch(src, /['"`](push|merge|rebase|cherry-pick|clean)['"`]/, `${f} passes a publishing / destructive subcommand`);
    assert.doesNotMatch(src, /--hard|['"`]-D['"`]|['"`]-f['"`]|'--force'/, `${f} uses a force flag`);
    assert.doesNotMatch(src, /\.env['"`]\)|dotenv|process\.env\.GEMINI/, `${f} reads a key or .env`);
  }
});

test('worker side: ai-mailbox/** and tools/autopilot/** are refused, and every task text says shell commands are not available', async () => {
  for (const p of ['ai-mailbox/to-claude-code/004-x.md', 'ai-mailbox/**', 'tools/autopilot/lib.js', 'tools/autopilot/test/x.test.js', 'tools/agy-bridge/node-check-mutant.js']) {
    assert.ok(checkTask(goodTask({ allowed_paths: [p] }), { frozen: FROZEN }).errors.some((e) => /always-forbidden/.test(e)), p);
  }
  const { NO_SHELL_LINE } = require('../lib/bridge');
  assert.equal(NO_SHELL_LINE, 'You cannot run shell commands; do not attempt Bash; read files and write only the allowed files');
  const env = setup();
  try {
    env.bridge.submit(goodTask());
    await env.bridge.runNext();
    const md = parseTaskFile(fs.readFileSync(path.join(env.root, 'mailbox', 'done', 'T-B1.md'), 'utf-8'));
    assert.ok(md.body.startsWith(NO_SHELL_LINE), md.body);
  } finally {
    env.cleanup();
  }
});
