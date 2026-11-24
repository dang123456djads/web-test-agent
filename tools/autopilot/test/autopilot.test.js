'use strict';
// Tests of tools/autopilot with a FAKE claude (no model call, no network). Each case runs in a throwaway git repo
// with ai-mailbox/ excluded like the real one and a fake tools/check-frozen.js.
//   node --test tools/autopilot/test/autopilot.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const { createDriver, claudeArgs, scrub, DEFAULTS } = require('../lib');
const { parseArgs } = require('../driver');
const { runProbeJob } = require('../probe-job');

const FAKE = path.join(__dirname, 'fake-claude.js');
const FROZEN_OK = 'effective rows: 22, mismatches: 0\naddendum rows: 0 (no freeze file yet)\n';

/** A throwaway git repo (main) with ai-mailbox/, an approvals folder, the fake claude and a fake check-frozen */
function setup({ prompts = {}, mode = 'report', busy = [], timeoutMs = 20_000, now, coolingMs = 0, ...more } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopilot-'));
  const g = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 'test@example.invalid');
  g('config', 'user.name', 'autopilot test');
  g('config', 'core.autocrlf', 'false');
  fs.mkdirSync(path.join(root, 'tools'));
  fs.writeFileSync(path.join(root, 'tools', 'check-frozen.js'), "const fs=require('fs');process.stdout.write(fs.existsSync('fake-frozen.txt')?fs.readFileSync('fake-frozen.txt','utf8'):" + JSON.stringify(FROZEN_OK) + ');\n');
  fs.writeFileSync(path.join(root, 'README.md'), '# repo\n');
  g('add', '-A');
  g('commit', '-q', '-m', 'base');
  fs.appendFileSync(path.join(root, '.git', 'info', 'exclude'), 'ai-mailbox/\nfake-mode.json\nfake-spawned.log\nfake-frozen.txt\napprovals/\n');
  const mailbox = path.join(root, 'ai-mailbox');
  fs.mkdirSync(path.join(mailbox, 'to-claude-code'), { recursive: true });
  fs.mkdirSync(path.join(mailbox, 'from-claude-code'), { recursive: true });
  for (const [f, text] of Object.entries(prompts)) fs.writeFileSync(path.join(mailbox, 'to-claude-code', f), text);
  fs.writeFileSync(path.join(root, 'fake-mode.json'), JSON.stringify({ mode }));
  const approvalsDir = path.join(root, 'approvals');
  fs.mkdirSync(approvalsDir);
  const d = createDriver({
    repo: root,
    mailbox,
    approvalsDir,
    claude: { command: process.execPath, prefix: [FAKE] },
    timeoutMs,
    coolingMs,
    now,
    processes: { listProcesses: () => busy, blockingProcesses: (l) => l },
    ...more,
  });
  const spawns = () => (fs.existsSync(path.join(root, 'fake-spawned.log')) ? fs.readFileSync(path.join(root, 'fake-spawned.log'), 'utf-8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const report = (f) => fs.readFileSync(path.join(mailbox, 'from-claude-code', f), 'utf-8');
  const setMode = (m) => fs.writeFileSync(path.join(root, 'fake-mode.json'), JSON.stringify({ mode: m }));
  return { root, mailbox, approvalsDir, d, g, spawns, report, setMode, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

const SAFE = 'CLASS: SAFE\n\nDo a safe thing.\n';

// ─── the 13 original cases (kept; adapted to the new defaults and the git isolation) ──

test('idle: no prompt -> nothing spawned, nothing logged', async () => {
  const e = setup();
  try {
    assert.deepEqual(await e.d.cycle(), { action: 'idle' });
    assert.equal(e.spawns().length, 0);
    assert.equal(fs.existsSync(path.join(e.mailbox, 'driver.log')), false);
  } finally {
    e.cleanup();
  }
});

test('STOP file: exit without running', async () => {
  const e = setup({ prompts: { '003-x.md': SAFE } });
  try {
    fs.writeFileSync(path.join(e.mailbox, 'STOP'), '');
    assert.equal((await e.d.cycle()).action, 'stop');
    assert.equal(e.spawns().length, 0);
  } finally {
    e.cleanup();
  }
});

test('SAFE runs with a FIXED instruction (never the prompt text) and least-privilege flags; lowest number first', async () => {
  const e = setup({ prompts: { '010-b.md': SAFE, '004-a.md': 'CLASS: SAFE\nSECRET PROMPT TEXT\n' } });
  try {
    const r = await e.d.cycle();
    assert.equal(r.action, 'ran', JSON.stringify(r));
    assert.equal(r.file, '004-a.md');
    const args = e.spawns()[0];
    assert.equal(args[args.indexOf('-p') + 1], 'Read ai-mailbox/to-claude-code/004-a.md, execute it under ai-mailbox/README.md and PLAN.md, write the report to ai-mailbox/from-claude-code/004-a.md');
    assert.ok(!JSON.stringify(args).includes('SECRET PROMPT TEXT'));
    for (const f of ['--permission-prompts', 'none', '--max-budget-usd', 'Bash(git push:*)', 'Bash(git merge:*)', 'Bash(git checkout main:*)', 'Bash(rm -rf:*)', 'Read(//D:/secrets/**)']) assert.ok(args.includes(f), f);
    assert.ok(!args.includes('--dangerously-skip-permissions') && !args.includes('bypassPermissions'));
    assert.match(e.report('004-a.md'), /^Re: 004\nfake run done/);
    assert.equal(e.d.nextPrompt(), '010-b.md');
  } finally {
    e.cleanup();
  }
});

test('blocked header: NEEDS-USER, unknown or missing CLASS -> BLOCKED report, claude never spawned', async () => {
  for (const text of ['CLASS: NEEDS-USER\nx\n', 'hello\n', '\n\n', 'CLASS: SAFE-ish\n']) {
    const e = setup({ prompts: { '001-x.md': text } });
    try {
      const r = await e.d.cycle();
      assert.equal(r.action, 'blocked', text);
      assert.match(e.report('001-x.md'), /^Re: 001\nBLOCKED: /);
      assert.equal(e.spawns().length, 0);
    } finally {
      e.cleanup();
    }
  }
});

test('approval: a missing token blocks; a present token is consumed by exactly one run', async () => {
  const e = setup({ prompts: { '005-a.md': 'CLASS: APPROVAL:official-resume\n', '006-b.md': 'CLASS: APPROVAL:official-resume\n' } });
  try {
    fs.writeFileSync(path.join(e.approvalsDir, 'official-resume.token'), '');
    assert.equal((await e.d.cycle()).action, 'ran');
    assert.equal(fs.existsSync(path.join(e.approvalsDir, 'official-resume.token')), false, 'token deleted after one use');
    const r = await e.d.cycle();
    assert.equal(r.action, 'blocked');
    assert.match(e.report('006-b.md'), /BLOCKED: approval token "official-resume" is missing/);
    assert.equal(e.spawns().length, 1);
  } finally {
    e.cleanup();
  }
});

test('3 consecutive runs, then refusal until ack.js resets the counter (and the 24 h window allows it)', async () => {
  let t = Date.parse('2026-11-24T00:00:00Z');
  const e = setup({ prompts: Object.fromEntries([1, 2, 3, 4].map((n) => [`00${n}-p.md`, SAFE])), now: () => t });
  try {
    for (let i = 0; i < 3; i++) assert.equal((await e.d.cycle()).action, 'ran');
    assert.equal((await e.d.cycle()).reason, 'consecutive cap');
    t += 25 * 3600_000;
    assert.equal((await e.d.cycle()).reason, 'consecutive cap', 'time alone does not reset the counter');
    assert.equal(e.d.ack().consecutive, 0);
    assert.equal((await e.d.cycle()).action, 'ran');
    assert.equal(e.spawns().length, 4);
  } finally {
    e.cleanup();
  }
});

test('24 h cap: at most 3 runs per 24 h, even after ack; older runs do not count', async () => {
  let t = Date.parse('2026-11-24T00:00:00Z');
  const e = setup({ prompts: Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`00${n}-p.md`, SAFE])), now: () => t });
  try {
    for (let i = 0; i < 3; i++) {
      assert.equal((await e.d.cycle()).action, 'ran');
      e.d.ack();
      t += 60_000;
    }
    assert.equal((await e.d.cycle()).reason, '24 h cap');
    t += 24 * 3600_000;
    assert.equal((await e.d.cycle()).action, 'ran');
  } finally {
    e.cleanup();
  }
});

test('timeout: the run is killed and the fallback report says so', async () => {
  const e = setup({ prompts: { '007-slow.md': SAFE }, mode: 'sleep', timeoutMs: 1500 });
  try {
    const r = await e.d.cycle();
    assert.equal(r.timedOut, true);
    assert.equal(r.reported, false);
    assert.match(e.report('007-slow.md'), /^Re: 007\nno report produced \(exit code .*killed after the timeout/);
    assert.equal(e.g('branch', '--show-current'), 'main');
  } finally {
    e.cleanup();
  }
});

test('no-report fallback carries the exit code', async () => {
  const e = setup({ prompts: { '008-x.md': SAFE }, mode: 'exit3' });
  try {
    const r = await e.d.cycle();
    assert.equal(r.exitCode, 3);
    assert.match(e.report('008-x.md'), /no report produced \(exit code 3\)/);
    assert.equal(e.d.readStatus().last.reported, false);
  } finally {
    e.cleanup();
  }
});

test('busy machine: refused, nothing spawned; the driver\'s own processes do not count', async () => {
  const e = setup({ prompts: { '009-x.md': SAFE }, busy: [{ pid: 1, name: 'node.exe', cmd: 'node vite' }] });
  try {
    const r = await e.d.cycle();
    assert.deepEqual([r.action, r.reason], ['refused', 'busy machine']);
    assert.equal(e.spawns().length, 0);
  } finally {
    e.cleanup();
  }
  const own = setup({ prompts: { '009-x.md': SAFE }, busy: [{ pid: 2, name: 'node.exe', cmd: 'node D:\\r\\tools\\autopilot\\driver.js --watch' }] });
  try {
    assert.equal((await own.d.cycle()).action, 'ran');
  } finally {
    own.cleanup();
  }
});

test('watch: idle cycles spawn nothing; STOP ends the loop', async () => {
  const e = setup();
  try {
    let cycles = 0;
    const r = await e.d.watch({
      sleep: async () => {
        cycles++;
        if (cycles === 3) fs.writeFileSync(path.join(e.mailbox, 'STOP'), '');
      },
    });
    assert.equal(r.action, 'stop');
    assert.equal(cycles, 3);
    assert.equal(e.spawns().length, 0);
  } finally {
    e.cleanup();
  }
});

test('no secret-like text reaches driver.log or a report', () => {
  assert.equal(scrub('GEMINI_API_KEY=abc123 and AIza' + 'x'.repeat(30)), 'GEMINI_API_KEY=<redacted> and <redacted>');
  assert.ok(!claudeArgs('001-x.md', 1.5).some((a) => /dangerously|bypass/i.test(a)));
});

test('probe-job: one line per probe, READY / NOT READY, refuses a third probe within 24 h', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-job-'));
  try {
    const logFile = path.join(root, 'status', 'probe-log.txt');
    const ready = path.join(root, 'ready.js');
    const notReady = path.join(root, 'not-ready.js');
    fs.writeFileSync(ready, "console.log('READY: 2/2 calls returned HTTP 200 in under 25 s'); process.exit(0);\n");
    fs.writeFileSync(notReady, "console.log('NOT READY: 0/2'); process.exit(1);\n");
    let t = Date.parse('2026-11-24T07:00:00Z');
    assert.match(runProbeJob({ logFile, probe: ready, now: () => t }).line, /T07:00:00.000Z READY$/);
    t += 8 * 3600_000;
    assert.match(runProbeJob({ logFile, probe: notReady, now: () => t }).line, / NOT READY$/);
    assert.match(runProbeJob({ logFile, probe: ready, now: () => t }).refused, /2 probes in the last 24 h/);
    assert.equal(fs.readFileSync(logFile, 'utf-8').trim().split('\n').length, 2);
    t += 24 * 3600_000;
    assert.match(runProbeJob({ logFile, probe: ready, now: () => t }).line, / READY$/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ─── prompt 003 a: defaults and lower-only limits, cooling period ──

test('a) defaults: $1.5 per run, 3 runs per 24 h, 5 min cooling; limits can only be lowered', () => {
  assert.equal(DEFAULTS.budgetUsd, 1.5);
  assert.equal(DEFAULTS.maxPer24h, 3);
  assert.equal(DEFAULTS.coolingMs, 5 * 60_000);
  assert.equal(createDriver({}).config.budgetUsd, 1.5);
  assert.ok(claudeArgs('001-x.md', 1.5).join(' ').includes('--max-budget-usd 1.5'));
  for (const bad of [{ budgetUsd: 2 }, { maxPer24h: 4 }, { coolingMs: 6 * 60_000 }, { maxConsecutive: 4 }, { timeoutMs: 31 * 60_000 }]) assert.throws(() => createDriver(bad), /only be lowered/, JSON.stringify(bad));
  assert.equal(createDriver({ budgetUsd: 0.5, maxPer24h: 1, coolingMs: 60_000 }).config.maxPer24h, 1);
  assert.throws(() => parseArgs(['--once', '--budget-usd', '2']), /only be lowered/);
  assert.throws(() => parseArgs(['--once', '--max-per-24h', '4']), /only be lowered/);
  assert.throws(() => parseArgs(['--once', '--cooling-min', '6']), /only be lowered/);
  assert.equal(parseArgs(['--once', '--cooling-min', '2']).coolingMs, 120_000);
});

test('a) cooling: a prompt younger than the cooling period does not start; it runs once old enough', async () => {
  let t = Date.now();
  const e = setup({ prompts: { '011-new.md': SAFE }, now: () => t, coolingMs: 5 * 60_000 });
  try {
    const r = await e.d.cycle();
    assert.equal(r.action, 'cooling');
    assert.ok(r.waitMs > 4 * 60_000);
    assert.equal(e.spawns().length, 0);
    t += 5 * 60_000 + 1000;
    assert.equal((await e.d.cycle()).action, 'ran');
  } finally {
    e.cleanup();
  }
});

// ─── prompt 003 b: branch isolation and post-run checks ──

test('b) a run happens on a new branch autopilot/NNN from main HEAD; its commits stay there; back on main', async () => {
  const e = setup({ prompts: { '012-ok.md': SAFE }, mode: 'commit-ok' });
  try {
    const base = e.g('rev-parse', 'HEAD');
    const r = await e.d.cycle();
    assert.equal(r.action, 'ran', JSON.stringify(r));
    assert.equal(r.branch, 'autopilot/012');
    assert.equal(e.g('branch', '--show-current'), 'main');
    assert.equal(e.g('rev-parse', 'main'), base, 'main did not move');
    assert.equal(e.g('merge-base', 'main', 'autopilot/012'), base, 'the branch starts at main HEAD');
    assert.match(e.g('diff', '--name-only', 'main', 'autopilot/012'), /docs\/note\.md/);
    assert.equal(fs.existsSync(path.join(e.mailbox, 'STOP')), false);
  } finally {
    e.cleanup();
  }
});

test('b) refusals before a run: dirty main, not on main, branch already exists', async () => {
  const e = setup({ prompts: { '013-x.md': SAFE } });
  try {
    fs.writeFileSync(path.join(e.root, 'README.md'), 'changed\n');
    assert.equal((await e.d.cycle()).reason, 'main is dirty');
    e.g('checkout', '--', 'README.md');
    e.g('branch', 'autopilot/013');
    assert.equal((await e.d.cycle()).reason, 'branch exists');
    e.g('switch', '-q', 'autopilot/013');
    assert.equal((await e.d.cycle()).reason, 'not on main');
    assert.equal(e.spawns().length, 0);
  } finally {
    e.cleanup();
  }
});

test('b) a protected path changed -> FAILED report + STOP, nothing deleted, back on main', async () => {
  const e = setup({ prompts: { '014-bad.md': SAFE, '015-next.md': SAFE }, mode: 'touch-protected' });
  try {
    const r = await e.d.cycle();
    assert.equal(r.action, 'failed');
    assert.match(e.report('014-bad.md'), /^Re: 014\nFAILED: protected path\(s\) changed: web-test-agent\/reports\/x\.json/);
    assert.ok(fs.existsSync(path.join(e.mailbox, 'STOP')));
    assert.equal(e.g('branch', '--show-current'), 'main');
    assert.match(e.g('show', '--name-only', '--format=', 'autopilot/014'), /web-test-agent\/reports\/x\.json/, 'kept on its branch, not deleted');
    assert.equal((await e.d.cycle()).action, 'stop', 'nothing else runs until a person removes STOP');
  } finally {
    e.cleanup();
  }
});

test('b) the run switched to main and committed there -> FAILED (ended on main, main moved)', async () => {
  const e = setup({ prompts: { '016-x.md': SAFE }, mode: 'switch-main' });
  try {
    const r = await e.d.cycle();
    assert.equal(r.action, 'failed');
    assert.match(r.reason, /the run ended on main/);
    assert.match(r.reason, /main moved during the run/);
    assert.ok(fs.existsSync(path.join(e.mailbox, 'STOP')));
  } finally {
    e.cleanup();
  }
});

test('b) check-frozen must stay 22/0 with the same addendum line', async () => {
  const e = setup({ prompts: { '017-x.md': SAFE, '018-y.md': SAFE } });
  try {
    // the fake check-frozen output changes while the run is going on
    const launch = async (cmd, args, o) => {
      fs.writeFileSync(path.join(e.root, 'fake-frozen.txt'), 'effective rows: 22, mismatches: 1\naddendum rows: 0 (no freeze file yet)\n');
      return { exitCode: 0, timedOut: false };
    };
    const d = createDriver({ ...e.d.config, launch, processes: { listProcesses: () => [], blockingProcesses: (l) => l } });
    const r = await d.cycle();
    assert.equal(r.action, 'failed');
    assert.match(r.reason, /check-frozen: effective rows: 22, mismatches: 1/);
    fs.unlinkSync(path.join(e.mailbox, 'STOP'));
    fs.writeFileSync(path.join(e.root, 'fake-frozen.txt'), FROZEN_OK);
    const launch2 = async () => {
      fs.writeFileSync(path.join(e.root, 'fake-frozen.txt'), 'effective rows: 22, mismatches: 0\naddendum rows: 10, mismatches: 0\n');
      return { exitCode: 0, timedOut: false };
    };
    const r2 = await createDriver({ ...e.d.config, launch: launch2, processes: { listProcesses: () => [], blockingProcesses: (l) => l } }).cycle();
    assert.match(r2.reason, /addendum line changed/);
  } finally {
    e.cleanup();
  }
});

test('b) uncommitted leftovers are committed on the run branch, main stays clean', async () => {
  const e = setup({ prompts: { '019-x.md': SAFE }, mode: 'leave-dirty' });
  try {
    assert.equal((await e.d.cycle()).action, 'ran');
    assert.equal(e.g('branch', '--show-current'), 'main');
    assert.equal(e.g('status', '--porcelain', '--untracked-files=no'), '');
    assert.equal(fs.existsSync(path.join(e.root, 'docs', 'left.md')), false, 'the leftover is not on main');
    assert.match(e.g('show', '--name-only', '--format=%s', 'autopilot/019'), /leftovers of 019-x\.md[\s\S]*docs\/left\.md/);
  } finally {
    e.cleanup();
  }
});

// ─── prompt 003 c: deny list ──

test('c) node -e / --eval / -p / --print / --input-type are denied; README states the residual risk', () => {
  const args = claudeArgs('001-x.md', 1.5);
  const denied = args.slice(args.indexOf('--disallowedTools') + 1);
  for (const f of ['Bash(node -e:*)', 'Bash(node --eval:*)', 'Bash(node -p:*)', 'Bash(node --input-type:*)']) assert.ok(denied.includes(f), f);
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf-8');
  assert.match(readme, /Write plus node can still execute arbitrary code at user level/);
  assert.ok(readme.split('\n').length <= 30);
});

// ─── prompt 006: guard levels and the own-process pattern ──

const { isAutopilotProcess, isTimingSensitive } = require('../lib');
const proc = (name, cmd) => ({ pid: Math.floor(Math.random() * 1e6), name, cmd });
/** Windows spelling of a path written with forward slashes (keeps the source free of backslash escapes) */
const win = (s) => s.split('/').join(String.fromCharCode(92));
const NODE_EXE = `"${win('C:/Program Files/nodejs/node.exe')}"`;
const OTHER_NODE = [proc('node.exe', `${NODE_EXE} server.js`), proc('node.exe', `${NODE_EXE} bots.js 7184 7`)];

test('006 c) own-process pattern: every spelling of node tools/autopilot/<entry>.js, nothing else', () => {
  const own = [
    `node ${win('tools/autopilot/driver.js')} --watch`,
    'node tools/autopilot/driver.js --once',
    `${NODE_EXE} ${win('D:/NCKH_TestWeb/tools/autopilot/driver.js')} --watch`,
    'node "D:/a b/tools/autopilot/ack.js"',
    `node --max-old-space-size=256 ${win('tools/autopilot/probe-job.js')}`,
  ];
  const notOwn = [`node -e "require('./tools/autopilot/driver.js')"`, 'node --test tools/autopilot/test/autopilot.test.js', `node ${win('tools/autopilot/lib.js')}`, `node ${win('evil/autopilot/driver.js')}`, 'node server.js'];
  for (const c of own) assert.equal(isAutopilotProcess({ cmd: c }), true, c);
  for (const c of notOwn) assert.equal(isAutopilotProcess({ cmd: c }), false, c);
});

test('006 b) relaxed counts only timing-sensitive work', () => {
  const sensitive = [
    proc('node.exe', `node ${win('node_modules/jest/bin/jest.js')}`),
    proc('chrome-headless-shell.exe', win('C:/Users/x/AppData/Local/ms-playwright/chromium_headless_shell-1/chrome-headless-shell.exe')),
    proc('node.exe', 'node node_modules/vite/bin/vite.js'),
    proc('node.exe', 'node tools/research/run-phase1.js --max-calls 3'),
    proc('node.exe', 'node web-test-agent/node_modules/ts-node/dist/bin.js src/defects/cli.ts'),
    proc('node.exe', `node ${win('D:/r/tools/agy-bridge/bridge.js')} serve --once`),
  ];
  for (const p of sensitive) assert.equal(isTimingSensitive(p), true, p.cmd);
  for (const p of [...OTHER_NODE, proc('node.exe', 'node tools/agy-bridge/bridge.js status')]) assert.equal(isTimingSensitive(p), false, p.cmd);
});

test('006 a/b) strict (default) refuses on any other node process; GUARD: relaxed ignores them but still refuses on jest', async () => {
  const strict = setup({ prompts: { '020-s.md': SAFE }, busy: OTHER_NODE });
  try {
    assert.equal(strict.d.classOf('020-s.md').guard, 'strict');
    assert.deepEqual([(await strict.d.cycle()).reason], ['busy machine']);
    assert.equal(strict.spawns().length, 0);
  } finally {
    strict.cleanup();
  }
  const relaxed = setup({ prompts: { '021-r.md': 'CLASS: SAFE\nGUARD: relaxed\nDo a safe thing.\n' }, busy: OTHER_NODE });
  try {
    assert.equal(relaxed.d.classOf('021-r.md').guard, 'relaxed');
    assert.equal((await relaxed.d.cycle()).action, 'ran');
  } finally {
    relaxed.cleanup();
  }
  const jest = setup({ prompts: { '022-r.md': 'CLASS: SAFE\n\nGUARD: relaxed\n' }, busy: [...OTHER_NODE, proc('node.exe', `node ${win('node_modules/jest/bin/jest.js')}`)] });
  try {
    assert.equal((await jest.d.cycle()).reason, 'busy machine');
  } finally {
    jest.cleanup();
  }
  // only the SECOND non-empty line counts; a GUARD line elsewhere keeps strict
  const late = setup({ prompts: { '023-x.md': 'CLASS: SAFE\ntext\nGUARD: relaxed\n' }, busy: OTHER_NODE });
  try {
    assert.equal(late.d.classOf('023-x.md').guard, 'strict');
    assert.equal((await late.d.cycle()).reason, 'busy machine');
  } finally {
    late.cleanup();
  }
});
