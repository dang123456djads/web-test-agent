'use strict';
// ============================================================
// Runner: one delegated task, start to verdict.
//   a) validate the task; refuse a dirty tree (tracked changes) or an existing branch
//   b) git worktree add -b task/<id> <worktreesDir>/<id> HEAD
//   c) let the adapter work there (scrubbed env, no .env in the worktree)
//   d) raw agent output -> tasks/runs/<id>/attempt-N.log
//   e) verify independently (lib/verify.js): diff scope, frozen hashes, acceptance
//   f) tasks/runs/<id>/verdict.json
//   g) PASS: leave the branch for review (never merge, never push);
//      REJECT: retry up to max_attempts with the reasons appended to the prompt
//   h) git worktree remove (no force); the branch is kept
// ============================================================

const fs = require('fs');
const path = require('path');
const { loadTask } = require('./task');
const { git, repoRoot, head, trackedChanges, branchExists } = require('./git');
const { safeEnv } = require('./proc');
const { verifyWork, commitLeftovers } = require('./verify');
const { snapshotMain, compareMain } = require('./main-guard');

const ORCH_DIR = path.resolve(__dirname, '..');

/** Which model was asked for and which one the agent's output says answered (visible, never a REJECT by itself) */
function modelInfo(task, adapter, run) {
  const requested = task.model ?? null;
  const passedToAgent = !!(requested && adapter.selectsModel);
  const reported = run.modelReported ?? null;
  return {
    requested,
    passedToAgent,
    reported,
    mismatch: !!(requested && reported && requested.toLowerCase() !== reported.toLowerCase()),
    note: requested && !adapter.selectsModel ? `adapter ${adapter.name} does not select a model; the field was not used` : reported ? null : 'the agent output does not state the model',
  };
}

/** Closing instructions of the prompt; an adapter may replace them (agy: no shell commands in headless mode) */
const DEFAULT_CLOSING = 'Commit your work on the current branch. Do not push, do not use force flags, do not rewrite history.';

function buildPrompt(task, previous, adapter) {
  const lines = [
    `# Task ${task.id}: ${task.title}`,
    '',
    `## Goal`,
    task.goal,
    '',
    task.body ? `## Details\n${task.body}\n` : '',
    '## Read first',
    ...(task.context_files.length ? task.context_files.map((f) => `- ${f}`) : ['- (nothing)']),
    '',
    '## You may change ONLY these paths',
    ...task.allowed_paths.map((p) => `- ${p}`),
    '',
    '## Never change',
    ...(task.forbidden_paths.length ? task.forbidden_paths.map((p) => `- ${p}`) : []),
    '- any file whose SHA-256 is recorded in web-test-agent/docs/rq3-analysis-plan.md, and that plan itself',
    '- .env files, keys, anything git-ignored',
    '',
    '## Done means these commands exit 0 (the orchestrator runs them itself; your own report is not used)',
    ...task.acceptance.map((c) => `- \`${c}\``),
    '',
    adapter?.promptClosing ?? DEFAULT_CLOSING,
  ];
  if (previous?.length) {
    lines.push('', '## Your previous attempt was REJECTED for these reasons', ...previous.map((r) => `- ${r}`), 'Fix them; the same checks run again.');
  }
  return lines.filter((l) => l !== undefined).join('\n');
}

/** .env-like files anywhere in the worktree (there must be none: git never checks them out) */
function findSecrets(dir) {
  const hits = [];
  const walk = (d, depth) => {
    if (depth > 6) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (/^\.env(\..*)?$/.test(e.name) && !/\.(example|sample|template)$/.test(e.name)) hits.push(path.relative(dir, p));
    }
  };
  walk(dir, 0);
  return hits;
}

/**
 * @param {object} o
 * @param {string} o.taskFile
 * @param {object} o.adapter            see lib/adapters/index.js
 * @param {string} [o.repo]             repository root (default: the one containing the task file)
 * @param {string} [o.runsDir]          default tools/orchestrator/tasks/runs
 * @param {string} [o.outboxDir]        default tools/orchestrator/tasks/outbox
 * @param {string} [o.worktreesDir]     default <repo>/../<repo name>-worktrees
 * @param {object} [o.frozenOpts]       { projectDir, plan } for the frozen-hash table
 * @param {number} [o.commandTimeoutMs] per setup / acceptance command (default 10 min)
 */
async function delegate(o) {
  const started = Date.now();
  const task = loadTask(o.taskFile);
  const repo = o.repo ? path.resolve(o.repo) : repoRoot(path.dirname(path.resolve(o.taskFile)));
  const runsDir = path.join(o.runsDir ?? path.join(ORCH_DIR, 'tasks', 'runs'), task.id);
  const outboxFile = path.join(o.outboxDir ?? path.join(ORCH_DIR, 'tasks', 'outbox'), `${task.id}.md`);
  const branch = `task/${task.id}`;

  // a) refuse a dirty tree / an existing branch
  const dirty = trackedChanges(repo);
  if (dirty.length) throw new Error(`Refused: the working tree has uncommitted changes to tracked files:\n${dirty.join('\n')}`);
  if (branchExists(repo, branch)) throw new Error(`Refused: branch ${branch} already exists (review or rename it first; it is never overwritten)`);
  const worktreesDir = o.worktreesDir ?? path.join(path.dirname(repo), `${path.basename(repo)}-worktrees`);
  const worktree = path.join(worktreesDir, task.id);
  if (fs.existsSync(worktree)) throw new Error(`Refused: ${worktree} already exists`);
  fs.mkdirSync(runsDir, { recursive: true });
  if (fs.existsSync(outboxFile)) throw new Error(`Refused: ${outboxFile} exists from an earlier run; move it away first`);

  // b) worktree on a new branch from HEAD
  const baseCommit = head(repo);
  fs.mkdirSync(worktreesDir, { recursive: true });
  git(repo, ['worktree', 'add', '-b', branch, worktree, baseCommit]);

  const attempts = [];
  let last = null;
  let previousReasons = [];
  try {
    const secrets = findSecrets(worktree);
    if (secrets.length) throw new Error(`Refused: secret-like files in the new worktree: ${secrets.join(', ')}`);
    const env = safeEnv();
    for (let n = 1; n <= task.max_attempts; n++) {
      const logFile = path.join(runsDir, `attempt-${n}.log`);
      fs.writeFileSync(logFile, `[orchestrator] ${task.id} attempt ${n} with adapter ${o.adapter.name} in ${worktree}\n`);
      const startHead = head(worktree);
      // main-checkout guard: what the main checkout looks like before the agent runs
      const mainBefore = snapshotMain(repo, o.frozenOpts);
      // c) the agent works
      let run;
      try {
        run = await o.adapter.run({ task, prompt: buildPrompt(task, previousReasons, o.adapter), worktree, branch, startHead, attempt: n, logFile, outboxFile, timeoutMs: task.max_minutes * 60_000, env });
      } catch (err) {
        run = { completion: 'error', exitCode: null, timedOut: false, durationMs: 0, agentReport: null, detail: String(err.message ?? err) };
      }
      if (run.agentReport) fs.appendFileSync(logFile, `\n[orchestrator] agent report (stored, not trusted):\n${run.agentReport}\n`);
      // e) independent checks on what is actually on the branch
      const runnerCommit = commitLeftovers(worktree, n);
      const v = await verifyWork({ repo, worktree, baseCommit, task, frozenOpts: o.frozenOpts, commandTimeoutMs: o.commandTimeoutMs ?? 10 * 60_000 });
      const reasons = [...v.reasons];
      // ... and after the agent, setup and acceptance: it must be exactly the same
      const mainDiffs = compareMain(mainBefore, snapshotMain(repo, o.frozenOpts));
      if (mainDiffs.length) reasons.unshift(`main checkout modified outside the worktree: ${mainDiffs.join('; ')}`);
      // facts from the agent's structured output can only ADD reasons to reject, never make a PASS
      const out = run.agentOutput ?? null;
      if (out?.deniedActions?.length) {
        reasons.unshift(`agent was denied permission to run: ${out.deniedActions.map((d) => (d.displayName ? `${d.action} (${d.displayName})` : d.action)).join(', ')}`);
      }
      if (out && /^success$/i.test(out.status ?? '') && out.responseLength === 0 && v.changedFiles.length === 0) {
        reasons.unshift('agent reported SUCCESS with an empty response and made no change');
      }
      if (run.timedOut) reasons.unshift(`the agent did not finish within max_minutes (${task.max_minutes})`);
      if (run.completion === 'error') reasons.unshift(`the agent could not be run: ${run.detail}`);
      last = { ...v, verdict: reasons.length ? 'REJECT' : 'PASS', reasons };
      attempts.push({
        attempt: n,
        adapter: o.adapter.name,
        completion: run.completion,
        exitCode: run.exitCode ?? null,
        timedOut: !!run.timedOut,
        durationMs: run.durationMs,
        detail: run.detail ?? null,
        agentReportStored: !!run.agentReport,
        runnerCommittedLeftovers: runnerCommit,
        mainCheckoutChanges: mainDiffs,
        agentOutput: run.agentOutput ?? null,
        model: modelInfo(task, o.adapter, run),
        verdict: last.verdict,
        reasons,
        log: path.relative(repo, logFile).replace(/\\/g, '/'),
      });
      if (last.verdict === 'PASS') break;
      // never hand a second attempt to an agent that wrote outside its worktree
      if (mainDiffs.length) break;
      previousReasons = reasons;
      if (fs.existsSync(outboxFile)) fs.renameSync(outboxFile, `${outboxFile}.attempt-${n}`);
    }
  } finally {
    // h) remove the worktree without force; keep the branch
    var worktreeNote;
    try {
      git(repo, ['worktree', 'remove', worktree]);
      worktreeNote = { path: worktree, removed: true };
    } catch (err) {
      worktreeNote = { path: worktree, removed: false, note: `kept (not removed without force): ${err.message}` };
    }
    // the worktrees folder is created on demand; remove it again when it is empty (rmdir fails on a non-empty folder)
    try {
      fs.rmdirSync(worktreesDir);
      worktreeNote.parentRemoved = true;
    } catch {
      worktreeNote.parentRemoved = false;
    }
  }

  const headCommit = git(repo, ['rev-parse', `refs/heads/${branch}`]);
  const verdict = {
    task: task.id,
    title: task.title,
    taskFile: path.relative(repo, path.resolve(o.taskFile)).replace(/\\/g, '/'),
    verdict: last ? last.verdict : 'REJECT',
    reasons: last ? last.reasons : ['no attempt ran'],
    branch,
    baseCommit,
    headCommit,
    branchLeftForReview: true,
    merged: false,
    pushed: false,
    agentReportUsedForVerdict: false,
    changedFiles: last?.changedFiles ?? [],
    ignoredFiles: last?.ignoredFiles ?? [],
    mainCheckoutChanges: attempts.length ? attempts[attempts.length - 1].mainCheckoutChanges : [],
    model: attempts.length ? attempts[attempts.length - 1].model : { requested: task.model ?? null, passedToAgent: false, reported: null, mismatch: false, note: 'no attempt ran' },
    frozen: last ? { checked: last.frozen.checked, mismatches: last.frozen.mismatches, planMissing: last.frozen.planMissing } : null,
    setup: last?.setup ?? [],
    acceptance: last?.acceptance ?? [],
    attempts,
    worktree: worktreeNote,
    startedAt: new Date(started).toISOString(),
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
  };
  fs.writeFileSync(path.join(runsDir, 'verdict.json'), JSON.stringify(verdict, null, 2) + '\n');
  return verdict;
}

module.exports = { delegate, buildPrompt, findSecrets, DEFAULT_CLOSING };
