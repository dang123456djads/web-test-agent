'use strict';
// Unit tests for the team-agy adapter (lib/adapters/team.js). No real agy, no LLM:
// a fake launcher prints agy-like JSON into the log, a fake shell plays the Tester.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createTeamAgyAdapter } = require('../lib/adapters/team');

function setup({ testExits, analystResponse = 'CHECKLIST: branch A, branch B' }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-test-'));
  const logFile = path.join(dir, 'attempt-1.log');
  fs.writeFileSync(logFile, '[orchestrator] start\n');
  const calls = [];
  const launcher = async (bin, args, opts) => {
    const prompt = args[args.indexOf('--print') + 1];
    const mode = args[args.indexOf('--mode') + 1];
    const conv = args.includes('--conversation') ? args[args.indexOf('--conversation') + 1] : null;
    calls.push({ mode, conv, prompt, model: args.includes('--model') ? args[args.indexOf('--model') + 1] : null, sandbox: args.includes('--sandbox') });
    const response = mode === 'plan' ? analystResponse : `wrote file (call ${calls.length})`;
    fs.appendFileSync(opts.logFile, `${JSON.stringify({ conversation_id: mode === 'plan' ? 'conv-analyst' : 'conv-dev', status: 'SUCCESS', response, num_turns: 3, model: 'gemini-4-argon-high' })}\n`);
    return { exitCode: 0, timedOut: false, durationMs: 10 };
  };
  const shellCalls = [];
  const shell = async (command) => {
    const exitCode = testExits[shellCalls.length] ?? 0;
    shellCalls.push(command);
    // same shape as lib/proc.js runShell (stdoutTail / stderrTail)
    return { command, exitCode, timedOut: false, stdoutTail: exitCode ? `FAIL expected "[FAIL]" received "[SKIP]" (round ${shellCalls.length})` : 'Tests: 9 passed', stderrTail: '' };
  };
  const ctx = { task: { id: 'T-x', model: 'gemini-4-argon-high' }, prompt: '# Task T-x', worktree: dir, logFile, timeoutMs: 60_000, env: {} };
  return { dir, ctx, calls, shellCalls, launcher, shell };
}

test('team-agy: analyst in plan mode, developer in accept-edits with the notes, tester passes first time', async () => {
  const s = setup({ testExits: [0] });
  const adapter = createTeamAgyAdapter({ agyPath: 'agy.exe', testCommand: 'npx jest x', launcher: s.launcher, shell: s.shell });
  const run = await adapter.run(s.ctx);
  assert.deepEqual(s.calls.map((c) => c.mode), ['plan', 'accept-edits']);
  assert.ok(s.calls.every((c) => c.sandbox && c.model === 'gemini-4-argon-high'));
  assert.match(s.calls[0].prompt, /ANALYST \(read-only\)/);
  assert.match(s.calls[1].prompt, /DEVELOPER[\s\S]*CHECKLIST: branch A, branch B/);
  assert.equal(s.calls[1].conv, null);
  assert.deepEqual(s.shellCalls, ['npx jest x']);
  assert.equal(run.completion, 'process-exit');
  assert.equal(run.modelReported, 'gemini-4-argon-high');
  assert.deepEqual(run.agentOutput.team.tests.map((t) => t.exitCode), [0]);
  assert.equal('response' in run.agentOutput, false, 'response text must not be carried into the verdict');
  fs.rmSync(s.dir, { recursive: true, force: true });
});

test('team-agy: failing test goes back to the developer in the same conversation with the exact output', async () => {
  const s = setup({ testExits: [1, 1, 0] });
  const adapter = createTeamAgyAdapter({ agyPath: 'agy.exe', testCommand: 'npx jest x', fixRounds: 2, launcher: s.launcher, shell: s.shell });
  const run = await adapter.run(s.ctx);
  assert.deepEqual(s.calls.map((c) => c.mode), ['plan', 'accept-edits', 'accept-edits', 'accept-edits']);
  assert.deepEqual(s.calls.map((c) => c.conv), [null, null, 'conv-dev', 'conv-dev']);
  assert.match(s.calls[2].prompt, /exited 1[\s\S]*received "\[SKIP\]" \(round 1\)/);
  assert.equal(s.shellCalls.length, 3);
  assert.deepEqual(run.agentOutput.team.calls.map((c) => c.role), ['analyst', 'developer', 'developer-fix-1', 'developer-fix-2']);
  const log = fs.readFileSync(s.ctx.logFile, 'utf-8');
  assert.match(log, /TESTER round 2: npx jest x -> exit 0/);
  fs.rmSync(s.dir, { recursive: true, force: true });
});

test('team-agy: multi-byte text in an earlier reply does not break parsing of the next one (conversation id kept)', async () => {
  // regression: the log offset is in bytes; slicing the decoded string cut the Developer's JSON (real T-010-r2 run)
  const s = setup({ testExits: [1, 0], analystResponse: 'CHECKLIST – “TEST REPORT” ≥ 98 % – ' + 'é'.repeat(500) });
  const adapter = createTeamAgyAdapter({ agyPath: 'agy.exe', testCommand: 'npx jest x', fixRounds: 1, launcher: s.launcher, shell: s.shell });
  const run = await adapter.run(s.ctx);
  assert.equal(run.agentOutput.conversationId, 'conv-dev');
  assert.equal(run.agentOutput.status, 'SUCCESS');
  assert.deepEqual(s.calls.map((c) => c.conv), [null, null, 'conv-dev']);
  assert.match(s.calls[1].prompt, /CHECKLIST – “TEST REPORT” ≥ 98 %/);
  fs.rmSync(s.dir, { recursive: true, force: true });
});

test('team-agy: stops after fixRounds even if the tests still fail (runner then REJECTs on acceptance)', async () => {
  const s = setup({ testExits: [1, 1, 1, 1] });
  const adapter = createTeamAgyAdapter({ agyPath: 'agy.exe', testCommand: 'npx jest x', fixRounds: 1, launcher: s.launcher, shell: s.shell });
  const run = await adapter.run(s.ctx);
  assert.equal(s.calls.length, 3); // analyst, developer, one fix
  assert.equal(s.shellCalls.length, 2);
  assert.deepEqual(run.agentOutput.team.tests.map((t) => t.exitCode), [1, 1]);
  fs.rmSync(s.dir, { recursive: true, force: true });
});

test('team-agy: a task that may add tests without a check-mutant acceptance is refused before any agent call', async () => {
  const s = setup({ testExits: [0] });
  s.ctx.task = { id: 'T-x', allowed_paths: ['web-test-agent/tests/unit/x.test.ts'], acceptance: ['cd web-test-agent && npx jest tests/unit/x.test.ts'] };
  const adapter = createTeamAgyAdapter({ agyPath: 'agy.exe', testCommand: 'npx jest x', launcher: s.launcher, shell: s.shell });
  const run = await adapter.run(s.ctx);
  assert.equal(run.completion, 'error');
  assert.match(run.detail, /check-mutant/);
  assert.equal(s.calls.length, 0);
  assert.equal(s.shellCalls.length, 0);
  s.ctx.task.acceptance.push('node tools/orchestrator/smoke/check-mutant.js --file a --find b --replace c --test d');
  await adapter.run(s.ctx);
  assert.equal(s.calls.length, 2, 'with a mutation check the team runs');
  fs.rmSync(s.dir, { recursive: true, force: true });
});

test('team-agy: optional Tester agent writes tests after the Developer; Analyst can be switched off', async () => {
  const s = setup({ testExits: [0] });
  const adapter = createTeamAgyAdapter({ agyPath: 'agy.exe', testCommand: 'npx jest x', analyst: false, testerAgent: true, launcher: s.launcher, shell: s.shell });
  const run = await adapter.run(s.ctx);
  assert.deepEqual(run.agentOutput.team.calls.map((c) => c.role), ['developer', 'tester']);
  assert.ok(s.calls.every((c) => c.mode === 'accept-edits' && c.sandbox));
  assert.match(s.calls[1].prompt, /TESTER \(Agent 3\)/);
  assert.match(run.detail, /analyst off/);
  fs.rmSync(s.dir, { recursive: true, force: true });
});

test('team-agy: the fake shell has the same result shape as the real runShell (regression: empty Tester reports)', async () => {
  const { runShell } = require('../lib/proc');
  const real = await runShell('node -e "console.log(123)"', { cwd: os.tmpdir(), env: process.env, timeoutMs: 30_000 });
  const s = setup({ testExits: [0] });
  const fake = await s.shell('x');
  for (const k of ['stdoutTail', 'stderrTail', 'exitCode', 'timedOut']) {
    assert.ok(k in real, `runShell returns ${k}`);
    assert.ok(k in fake, `fake shell returns ${k}`);
  }
  assert.match(real.stdoutTail, /123/);
  fs.rmSync(s.dir, { recursive: true, force: true });
});

test('team-agy: refuses to start without a Tester command or with too many fix rounds', () => {
  assert.throws(() => createTeamAgyAdapter({ agyPath: 'agy.exe' }), /--team-test/);
  assert.throws(() => createTeamAgyAdapter({ agyPath: 'agy.exe', testCommand: 'x', fixRounds: 9 }), /fix-rounds/);
});
