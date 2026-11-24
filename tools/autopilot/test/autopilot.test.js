'use strict';
// Tests of tools/autopilot with a FAKE claude (no model call, no network).
//   node --test tools/autopilot/test/autopilot.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createDriver, claudeArgs, scrub } = require('../lib');
const { runProbeJob } = require('../probe-job');

const FAKE = path.join(__dirname, 'fake-claude.js');

/** A throwaway repo root with ai-mailbox/, an approvals folder, and the fake claude */
function setup({ prompts = {}, mode = 'report', busy = [], timeoutMs = 20_000, now } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopilot-'));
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
    now,
    processes: { listProcesses: () => busy, blockingProcesses: (l) => l },
  });
  const spawns = () => (fs.existsSync(path.join(root, 'fake-spawned.log')) ? fs.readFileSync(path.join(root, 'fake-spawned.log'), 'utf-8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const report = (f) => fs.readFileSync(path.join(mailbox, 'from-claude-code', f), 'utf-8');
  return { root, mailbox, approvalsDir, d, spawns, report, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

const SAFE = 'CLASS: SAFE\n\nDo a safe thing.\n';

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
    assert.equal(r.action, 'ran');
    assert.equal(r.file, '004-a.md');
    const args = e.spawns()[0].slice(0);
    assert.equal(args[args.indexOf('-p') + 1], 'Read ai-mailbox/to-claude-code/004-a.md, execute it under ai-mailbox/README.md and PLAN.md, write the report to ai-mailbox/from-claude-code/004-a.md');
    assert.ok(!JSON.stringify(args).includes('SECRET PROMPT TEXT'));
    for (const f of ['--permission-prompts', 'none', '--max-budget-usd', 'Bash(git push:*)', 'Bash(git merge:*)', 'Bash(git checkout main:*)', 'Bash(rm -rf:*)', 'Read(//D:/secrets/**)']) assert.ok(args.includes(f), f);
    assert.ok(!args.includes('--dangerously-skip-permissions') && !args.includes('bypassPermissions'));
    assert.match(e.report('004-a.md'), /^Re: 004\nfake run done/);
    // the answered prompt is skipped next time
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

test('3 consecutive runs, then refusal until ack.js resets the counter', async () => {
  const e = setup({ prompts: Object.fromEntries([1, 2, 3, 4].map((n) => [`00${n}-p.md`, SAFE])) });
  try {
    for (let i = 0; i < 3; i++) assert.equal((await e.d.cycle()).action, 'ran');
    const r = await e.d.cycle();
    assert.deepEqual([r.action, r.reason], ['refused', 'consecutive cap']);
    assert.equal(e.spawns().length, 3);
    assert.equal(e.d.ack().consecutive, 0);
    assert.equal((await e.d.cycle()).action, 'ran');
  } finally {
    e.cleanup();
  }
});

test('24 h cap: at most 6 runs per 24 h, even after ack; older runs do not count', async () => {
  let t = Date.parse('2026-11-24T00:00:00Z');
  const e = setup({ prompts: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => [`00${n}-p.md`, SAFE])), now: () => t });
  try {
    for (let i = 0; i < 6; i++) {
      if (i === 3) e.d.ack();
      assert.equal((await e.d.cycle()).action, 'ran');
      t += 60_000;
    }
    e.d.ack();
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
  assert.ok(!claudeArgs('001-x.md', 5).some((a) => /dangerously|bypass/i.test(a)));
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
