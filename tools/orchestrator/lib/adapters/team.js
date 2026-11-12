'use strict';
// ============================================================
// "team-agy" adapter: one delegated attempt run by a small team inside the task's worktree.
//
//   1. Analyst   = agy --mode plan (read-only): reads the code, writes a checklist / exact strings.
//   2. Developer = agy --mode accept-edits --sandbox: does the task, with the Analyst's notes.
//   3. Tester    = the orchestrator itself runs a test command in the worktree (deterministic;
//                  agy in headless mode cannot be relied on to run commands).
//   4. Fix       = on a failing check, a NEW agy conversation gets a compact brief (task spec, last 80
//                  lines of the check, changed-file list), up to `fixRounds` times; per-round input cap
//                  100k, total cap 300k Gemini tokens per task, checked before every call (BLOCKED at the cap).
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

/** tokens of one agy call: total_tokens, else the sum of the parts; null when agy reported no usage */
function usageTokens(usage) {
  if (!usage) return null;
  if (typeof usage.total_tokens === 'number') return usage.total_tokens;
  const parts = ['input_tokens', 'output_tokens', 'thinking_tokens'].map((k) => usage[k]).filter((v) => typeof v === 'number');
  return parts.length ? parts.reduce((x, y) => x + y, 0) : null;
}

/** raw denied_actions objects of agy's final JSON (kept whole: they may name the path that was denied) */
function rawDenied(output) {
  let last = null;
  for (const line of output.split(/\r?\n/)) {
    if (!/^\s*\{/.test(line)) continue;
    try {
      const v = JSON.parse(line);
      if (v && typeof v === 'object' && ('status' in v || 'conversation_id' in v)) last = v;
    } catch {
      /* not JSON */
    }
  }
  return Array.isArray(last?.denied_actions) ? last.denied_actions : [];
}

const lastLines = (s, n) => s.split(/\r?\n/).slice(-n).join('\n');
const estimateTokens = (text) => Math.ceil(text.length / 4); // rough: ~4 characters per token

function changedFilesIn(worktree) {
  try {
    // through lib/git.js (its deny-list applies; it is the only module that runs git)
    return require('../git').git(worktree, ['status', '--porcelain', '--untracked-files=all']).trim() || '(no changes yet)';
  } catch {
    return '(file list unavailable)';
  }
}

function createTeamAgyAdapter({ agyPath, testCommand, fixRounds = 3, analyst = true, testerAgent = false, launcher = launch, shell = runShell, graceMs = 30_000, maxAnalysisChars = 12_000, maxTestChars = 6_000, tokenCap = 300_000, roundInputCap = 100_000, tailLines = 80 } = {}) {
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
    const denied = rawDenied(output);
    if (denied.length) fs.appendFileSync(ctx.logFile, `[orchestrator] DENIED by agy (${role}): ${JSON.stringify(denied).slice(0, 2000)}\n`);
    return { r, out: parseAgyResult(output), text: responseText(output), model: reportedModel(output), deniedRaw: denied, prompt };
  }

  return {
    name: 'team-agy',
    headless: true,
    selectsModel: true,
    promptClosing: 'Do not run shell commands and do not commit: the orchestrator runs the tests and commits what is on disk.',
    async run(ctx) {
      const calls = [];
      let spent = 0; // Gemini tokens used by this task so far
      let blocked = null;
      const record = (role, c) => {
        const reported = usageTokens(c.out?.usage);
        const tokens = reported ?? estimateTokens(c.prompt); // no usage reported: count at least the prompt
        spent += tokens;
        calls.push({ role, exitCode: c.r.exitCode, timedOut: !!c.r.timedOut, durationMs: c.r.durationMs, status: c.out?.status ?? null, deniedActions: c.out?.deniedActions ?? [], deniedRaw: c.deniedRaw, usage: c.out?.usage ?? null, tokens, tokensEstimated: reported === null, spentAfter: spent, model: c.model });
        return c;
      };
      const failed = (c) => c.r.timedOut || c.r.error;
      /** (a) the cap is checked BEFORE every call; at or over it the task is BLOCKED and no call is made */
      const call = async (role, prompt, opts) => {
        if (blocked) return null;
        if (spent >= tokenCap) {
          blocked = `token cap reached before ${role}: ${spent} >= ${tokenCap} Gemini tokens`;
          fs.appendFileSync(ctx.logFile, `\n[orchestrator] BLOCKED: ${blocked}\n`);
          return null;
        }
        return record(role, await agy(ctx, role.toUpperCase(), prompt, opts));
      };

      // 0. gate before any agent call: tests need a mutation check
      const gate = mutationGate(ctx.task);
      if (gate) {
        fs.appendFileSync(ctx.logFile, `\n[orchestrator] REFUSED before any agent call: ${gate}\n`);
        return { completion: 'error', exitCode: null, timedOut: false, durationMs: 0, agentReport: null, modelRequested: ctx.task.model ?? null, modelReported: null, agentOutput: null, detail: gate };
      }

      // 1. Analyst (optional; plan mode = agy's read-only mode)
      const a = analyst ? await call('analyst', `${ctx.prompt}\n\n${ANALYST_ROLE}`, { mode: 'plan', sandbox: true }) : null;
      const analysis = tail(a?.text ?? '', maxAnalysisChars);

      // 2. Developer
      const devPrompt = `${ctx.prompt}\n\n${DEVELOPER_ROLE}\n\n## Analyst's notes\n${analysis || '(no Analyst notes; work from the code)'}`;
      let d = a && failed(a) ? null : await call('developer', devPrompt, { mode: 'accept-edits', sandbox: true });

      // 2b. Tester agent (optional): writes / extends tests in the same worktree
      if (testerAgent && d && !failed(d)) {
        const t = await call('tester', `${ctx.prompt}\n\n${TESTER_ROLE}`, { mode: 'accept-edits', sandbox: true });
        if (!t || failed(t)) d = null;
      }

      // 3./4. Tester run + fix rounds. (b) every fix round is a NEW agy conversation with a compact brief.
      const tests = [];
      if (d && !failed(d)) {
        for (let round = 0; round <= fixRounds; round++) {
          const t = await shell(testCommand, { cwd: ctx.worktree, env: ctx.env, timeoutMs: 10 * 60_000 });
          // lib/proc.js runShell returns stdoutTail / stderrTail (reading stdout/stderr sent EMPTY reports in the real T-G2 run)
          const text = `${t.stdoutTail ?? ''}\n${t.stderrTail ?? ''}`;
          tests.push({ round, exitCode: t.exitCode, timedOut: !!t.timedOut });
          fs.appendFileSync(ctx.logFile, `\n[orchestrator] --- TESTER round ${round}: ${testCommand} -> exit ${t.exitCode} ---\n${tail(text, maxTestChars)}\n`);
          if (t.exitCode === 0 || round === fixRounds) break;
          const brief = [
            ctx.prompt,
            '',
            `## Fix round ${round + 1}: the check below FAILED (exit ${t.exitCode}${t.timedOut ? ', timeout' : ''})`,
            `Command: \`${testCommand}\``,
            `Last ${tailLines} lines of its output:`,
            '```',
            lastLines(text.trim(), tailLines),
            '```',
            '## Files changed in the worktree so far (git status --porcelain)',
            '```',
            changedFilesIn(ctx.worktree),
            '```',
            'Read those files from disk, then fix them so the check passes. Change only the allowed paths; do not change the code under test to fit a test.',
          ].join('\n');
          const est = estimateTokens(brief);
          if (est > roundInputCap) {
            blocked = `fix round ${round + 1} brief over the per-round input cap: ~${est} > ${roundInputCap} tokens`;
            fs.appendFileSync(ctx.logFile, `\n[orchestrator] BLOCKED: ${blocked}\n`);
            break;
          }
          const f = await call(`developer-fix-${round + 1}`, brief, { mode: 'accept-edits', sandbox: true }); // no conversation id: fresh context
          if (!f) break;
          d = f;
          if (failed(d)) break;
        }
      }

      const last = calls[calls.length - 1];
      const anyTimeout = calls.some((c) => c.timedOut);
      const denied = calls.flatMap((c) => c.deniedActions);
      const lastTest = tests[tests.length - 1];
      return {
        completion: blocked ? 'error' : anyTimeout ? 'timeout' : !d ? 'error' : 'process-exit',
        exitCode: last?.exitCode ?? null,
        timedOut: anyTimeout,
        durationMs: calls.reduce((s, c) => s + (c.durationMs ?? 0), 0),
        agentReport: null,
        modelRequested: ctx.task.model ?? null,
        modelReported: calls.map((c) => c.model).filter(Boolean).pop() ?? null,
        // only facts that can ADD reasons to reject; the response text is not kept here
        agentOutput: { status: d?.out?.status ?? null, responseLength: d?.out?.responseLength ?? null, deniedActions: denied, team: { calls, tests, tokensSpent: spent, tokenCap, blocked } },
        detail: blocked
          ? `team-agy BLOCKED: ${blocked}`
          : `team-agy: analyst ${a ? (a.out?.status ?? `exit ${a.r.exitCode}`) : 'off'}, developer ${d ? (d.out?.status ?? `exit ${d.r.exitCode}`) : 'not run'}, tester ${tests.length} round(s)${lastTest ? `, last exit ${lastTest.exitCode}` : ''}, ${spent} tokens`,
      };
    },
  };
}

module.exports = { createTeamAgyAdapter, mutationGate, usageTokens, rawDenied, ANALYST_ROLE, DEVELOPER_ROLE, TESTER_ROLE };
