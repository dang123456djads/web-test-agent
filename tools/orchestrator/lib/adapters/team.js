'use strict';
// ============================================================
// "team-agy" adapter: one delegated attempt run by a small team inside the task's worktree.
//
//   1. Analyst   = agy --mode plan (read-only): reads the code, writes a checklist / exact strings.
//   2. Developer = agy --mode accept-edits --sandbox: does the task, with the Analyst's notes.
//   3. Tester    = the orchestrator itself runs a test command in the worktree (deterministic;
//                  agy in headless mode cannot be relied on to run commands).
//   4. Fix       = on a failing test, the Developer gets the exact output tail in the SAME agy
//                  conversation (--conversation <id>), up to `fixRounds` times.
//
// The runner then verifies independently (diff scope, frozen hashes, acceptance, main-checkout
// guard) exactly as for the single-agent adapters. Nothing here can make a PASS on its own:
// the agents' replies are logged and the Analyst's text is only forwarded to the Developer.
// Claude Code (the coordinator) reviews the branch afterwards; the author approves any merge.
// ============================================================

const fs = require('fs');
const { launch, runShell } = require('../proc');
const { agyArgs, findAgy, reportedModel, parseAgyResult, responseText } = require('./agy');

const ANALYST_ROLE = [
  '## Your role in this team: ANALYST (read-only)',
  'You do NOT edit, create or delete any file. Read the files listed above and reply with, for the Developer:',
  '1. the exact strings / behaviour the task depends on, quoted from the code (no guessing);',
  '2. every branch / condition that must be covered, as a checklist;',
  '3. the minimal inputs or fixtures needed, from the type definitions.',
  'Keep it under 1500 words. Your reply is passed to the Developer verbatim.',
].join('\n');

const DEVELOPER_ROLE = [
  '## Your role in this team: DEVELOPER',
  'Do the task above. A Tester will run the tests after you and send you the exact output if they fail.',
  'The Analyst\'s notes below may contain mistakes: check every claim against the code before relying on it.',
].join('\n');

const tail = (s, n) => (s.length > n ? `…${s.slice(-n)}` : s);

const TESTER_ROLE = [
  '## Your role in this team: TESTER (Agent 3)',
  'The Developer has just made the change described above in this worktree. Write or extend the tests for it,',
  'only inside the allowed paths. Every test needs real assertions on what the code ACTUALLY does; no .skip/.only/.todo,',
  'no empty tests, no expect(true). Do not change the code under test. You cannot run commands: the orchestrator runs',
  'the tests after you and sends failures back. End with: files changed; what you could NOT verify.',
].join('\n');

/** a task whose allowed paths include tests must carry a mutation check among its acceptance commands */
function mutationGate(task) {
  const touchesTests = (task.allowed_paths ?? []).some((p) => /(^|\/)tests?\//.test(p) || /\.test\.[jt]s$/.test(p));
  const hasMutant = (task.acceptance ?? []).some((c) => /check-mutant\.js/.test(c));
  return touchesTests && !hasMutant ? 'team-agy: the task may add tests but has no check-mutant.js acceptance command (every new test needs a mutation check)' : null;
}

function createTeamAgyAdapter({ agyPath, testCommand, fixRounds = 3, analyst = true, testerAgent = false, launcher = launch, shell = runShell, graceMs = 30_000, maxAnalysisChars = 12_000, maxTestChars = 6_000 } = {}) {
  const bin = agyPath ?? findAgy();
  if (!bin) throw new Error('agy not found on PATH nor at %USERPROFILE%\\.gemini\\bin\\agy.exe (pass --agy-path)');
  if (!testCommand) throw new Error('team-agy needs a Tester command (--team-test "<command>")');
  if (!Number.isInteger(fixRounds) || fixRounds < 0 || fixRounds > 3) throw new Error('--fix-rounds must be an integer 0..3');

  /** one agy call; returns its parsed result and what it printed */
  async function agy(ctx, role, prompt, opts) {
    const args = agyArgs({ prompt, timeoutMs: ctx.timeoutMs }, { model: ctx.task.model ?? null, ...opts });
    fs.appendFileSync(ctx.logFile, `\n[orchestrator] --- ${role} ---\n[orchestrator] ${bin} ${args.map((a) => (a === prompt ? '<prompt>' : a)).join(' ')}\n`);
    const from = fs.statSync(ctx.logFile).size;
    const r = await launcher(bin, args, { cwd: ctx.worktree, env: ctx.env, stdin: '', timeoutMs: ctx.timeoutMs + graceMs, logFile: ctx.logFile });
    // `from` is a byte offset: slice the bytes, not the decoded string (earlier replies may hold multi-byte characters)
    const output = fs.readFileSync(ctx.logFile).subarray(from).toString('utf-8').replace(/^\[orchestrator\].*$/gm, '');
    return { r, out: parseAgyResult(output), text: responseText(output), model: reportedModel(output) };
  }

  return {
    name: 'team-agy',
    headless: true,
    selectsModel: true,
    promptClosing: 'Do not run shell commands and do not commit: the orchestrator runs the tests and commits what is on disk.',
    async run(ctx) {
      const calls = [];
      const record = (role, c) => {
        calls.push({ role, exitCode: c.r.exitCode, timedOut: !!c.r.timedOut, durationMs: c.r.durationMs, status: c.out?.status ?? null, deniedActions: c.out?.deniedActions ?? [], usage: c.out?.usage ?? null, model: c.model });
        return c;
      };
      const failed = (c) => c.r.timedOut || c.r.error;

      // 0. gate before any agent call: tests need a mutation check
      const gate = mutationGate(ctx.task);
      if (gate) {
        fs.appendFileSync(ctx.logFile, `\n[orchestrator] REFUSED before any agent call: ${gate}\n`);
        return { completion: 'error', exitCode: null, timedOut: false, durationMs: 0, agentReport: null, modelRequested: ctx.task.model ?? null, modelReported: null, agentOutput: null, detail: gate };
      }

      // 1. Analyst (optional; plan mode = agy's read-only mode)
      const a = analyst ? record('analyst', await agy(ctx, 'ANALYST', `${ctx.prompt}\n\n${ANALYST_ROLE}`, { mode: 'plan', sandbox: true })) : null;
      const analysis = tail(a?.text ?? '', maxAnalysisChars);

      // 2. Developer
      const devPrompt = `${ctx.prompt}\n\n${DEVELOPER_ROLE}\n\n## Analyst's notes\n${analysis || '(no Analyst notes; work from the code)'}`;
      let d = a && failed(a) ? null : record('developer', await agy(ctx, 'DEVELOPER', devPrompt, { mode: 'accept-edits', sandbox: true }));

      // 2b. Tester agent (optional): writes / extends tests in the same worktree
      if (testerAgent && d && !failed(d)) {
        const t = record('tester', await agy(ctx, 'TESTER', `${ctx.prompt}\n\n${TESTER_ROLE}`, { mode: 'accept-edits', sandbox: true }));
        if (failed(t)) d = null;
      }
      const conversation = d?.out?.conversationId ?? null;

      // 3./4. Tester + fix rounds in the Developer's conversation
      const tests = [];
      if (d && !failed(d)) {
        for (let round = 0; round <= fixRounds; round++) {
          const t = await shell(testCommand, { cwd: ctx.worktree, env: ctx.env, timeoutMs: 10 * 60_000 });
          // lib/proc.js runShell returns stdoutTail / stderrTail (reading stdout/stderr sent EMPTY reports in the real T-G2 run)
          const text = `${t.stdoutTail ?? ''}\n${t.stderrTail ?? ''}`;
          tests.push({ round, exitCode: t.exitCode, timedOut: !!t.timedOut });
          fs.appendFileSync(ctx.logFile, `\n[orchestrator] --- TESTER round ${round}: ${testCommand} -> exit ${t.exitCode} ---\n${tail(text, maxTestChars)}\n`);
          if (t.exitCode === 0 || round === fixRounds || !conversation) break;
          const fixPrompt = [
            `## Tester report (round ${round}): \`${testCommand}\` exited ${t.exitCode}${t.timedOut ? ' (timeout)' : ''}`,
            'Exact output (tail):',
            '```',
            tail(text, maxTestChars),
            '```',
            'Fix your change so this passes. Same rules as before: change only the allowed paths; do not change the code under test to fit a test.',
          ].join('\n');
          d = record(`developer-fix-${round + 1}`, await agy(ctx, `DEVELOPER fix ${round + 1}`, fixPrompt, { mode: 'accept-edits', sandbox: true, conversation }));
          if (failed(d)) break;
        }
      }

      const last = calls[calls.length - 1];
      const anyTimeout = calls.some((c) => c.timedOut);
      const denied = calls.flatMap((c) => c.deniedActions);
      const lastTest = tests[tests.length - 1];
      return {
        completion: anyTimeout ? 'timeout' : !d ? 'error' : 'process-exit',
        exitCode: last?.exitCode ?? null,
        timedOut: anyTimeout,
        durationMs: calls.reduce((s, c) => s + (c.durationMs ?? 0), 0),
        agentReport: null,
        modelRequested: ctx.task.model ?? null,
        modelReported: calls.map((c) => c.model).filter(Boolean).pop() ?? null,
        // only facts that can ADD reasons to reject; the response text is not kept here
        agentOutput: { status: d?.out?.status ?? null, responseLength: d?.out?.responseLength ?? null, deniedActions: denied, conversationId: conversation, team: { calls, tests } },
        detail: `team-agy: analyst ${a ? (a.out?.status ?? `exit ${a.r.exitCode}`) : "off"}, developer ${d ? (d.out?.status ?? `exit ${d.r.exitCode}`) : 'not run'}, tester ${tests.length} round(s)${lastTest ? `, last exit ${lastTest.exitCode}` : ''}`,
      };
    },
  };
}

module.exports = { createTeamAgyAdapter, mutationGate, ANALYST_ROLE, DEVELOPER_ROLE, TESTER_ROLE };
