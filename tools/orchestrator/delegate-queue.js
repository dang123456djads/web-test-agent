#!/usr/bin/env node
'use strict';
// ============================================================
// tools/orchestrator/delegate-queue.js – run several delegated tasks one after another.
//
//   node tools/orchestrator/delegate-queue.js tools/orchestrator/tasks/QUEUE-<name>.md \
//        --max-tasks N --max-total-tokens N --max-minutes N --i-confirm-preflight
//
// Queue file: one task id per list line ("- T-004-paths"), in order; each must be
// tasks/<id>.md and valid. Tasks run SEQUENTIALLY through the normal runner
// (lib/runner.js) with the agy adapter; every verdict comes from the runner's
// independent checks. The queue STOPS at the first of:
//   - a task that ends REJECT (after its own max_attempts)
//   - a main-checkout guard violation or a frozen-hash mismatch
//   - a task timeout
//   - a global cap: --max-tasks, --max-total-tokens (sum of agy usage.total_tokens
//     from the verdicts), --max-minutes (also checked BEFORE a task: a task that
//     could run past the cap, max_minutes x max_attempts, is not started)
//   - an error (e.g. a task refused because the tree has tracked changes)
// The three caps are required; there is no "unlimited" default.
// Never merges, never pushes, never edits main: each task keeps its own branch.
// Writes tasks/runs/QUEUE-<name>/summary.json and SUMMARY.md, holds a lock file
// so two queues cannot run at once, and refuses to start on a tree with tracked
// changes. Exit: 0 = every task PASS, 1 = stopped early / REJECT, 2 = refused.
// ============================================================

const fs = require('fs');
const path = require('path');
const { loadTask } = require('./lib/task');
const { delegate } = require('./lib/runner');
const { createAdapter } = require('./lib/adapters');
const { repoRoot, head, trackedChanges, branchExists } = require('./lib/git');

const ORCH_DIR = __dirname;

const PREFLIGHT = [
  'Pre-flight checklist (tools/orchestrator/SAFETY.md):',
  '  1. .env is moved OUT of the repository (e.g. D:\\secrets\\.env); no .env* except .env.example inside it.',
  '  2. Every Antigravity / IDE window is closed (no agent working on the main checkout).',
  '  3. The queue file and every task file are committed; `git status` shows no tracked changes.',
  '  4. Tasks are small, with narrow allowed_paths and acceptance commands that prove the goal.',
  '  5. Nobody edits a repository file while the queue runs (the main-checkout guard would REJECT).',
  '  6. The PC stays awake and plugged in for the whole --max-minutes (power settings are yours to set).',
  'Start only with --i-confirm-preflight.',
].join('\n');

class QueueRefused extends Error {}

function parseQueueArgs(argv) {
  const a = { queueFile: null, maxTasks: null, maxTotalTokens: null, maxMinutes: null, confirm: false };
  const num = (k, v) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) throw new QueueRefused(`${k} must be a positive number (got ${v})`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new QueueRefused(`Missing value for ${k}`);
      return argv[++i];
    };
    if (k === '--max-tasks') a.maxTasks = Math.floor(num(k, next()));
    else if (k === '--max-total-tokens') a.maxTotalTokens = Math.floor(num(k, next()));
    else if (k === '--max-minutes') a.maxMinutes = num(k, next());
    else if (k === '--i-confirm-preflight') a.confirm = true;
    else if (k.startsWith('--')) throw new QueueRefused(`Unknown option ${k}`);
    else if (!a.queueFile) a.queueFile = k;
    else throw new QueueRefused(`Unexpected argument ${k}`);
  }
  if (!a.queueFile) throw new QueueRefused('Usage: delegate-queue.js <QUEUE-<name>.md> --max-tasks N --max-total-tokens N --max-minutes N --i-confirm-preflight');
  for (const [k, v] of [['--max-tasks', a.maxTasks], ['--max-total-tokens', a.maxTotalTokens], ['--max-minutes', a.maxMinutes]]) {
    if (v === null) throw new QueueRefused(`${k} is required (there is no unlimited default)`);
  }
  return a;
}

/** Task ids of a queue file: list lines "- T-xxx" or "* T-xxx", in order */
function parseQueueFile(file) {
  const ids = [];
  for (const line of fs.readFileSync(file, 'utf-8').split(/\r?\n/)) {
    const m = /^\s*[-*]\s+`?(T-[A-Za-z0-9][A-Za-z0-9-]*)`?\s*$/.exec(line);
    if (m) ids.push(m[1]);
  }
  if (!ids.length) throw new QueueRefused(`No task ids in ${file} (expected lines like "- T-004-paths")`);
  const dup = ids.find((x, i) => ids.indexOf(x) !== i);
  if (dup) throw new QueueRefused(`Task ${dup} is listed twice in ${file}`);
  return ids;
}

const queueName = (file) => {
  const m = /^QUEUE-([A-Za-z0-9][A-Za-z0-9-]*)\.md$/.exec(path.basename(file));
  if (!m) throw new QueueRefused(`Queue file must be named QUEUE-<name>.md (got ${path.basename(file)})`);
  return m[1];
};

const tokensOf = (v) => v.attempts.reduce((s, a) => s + (a.agentOutput?.usage?.total_tokens ?? 0), 0);

/** Why this verdict stops the queue (null = go on) */
function stopReasonFor(v) {
  if (v.mainCheckoutChanges?.length) return { reason: 'main-checkout-guard', detail: v.mainCheckoutChanges.join('; ') };
  if (v.frozen?.mismatches?.length) return { reason: 'frozen-hash-mismatch', detail: v.frozen.mismatches.map((m) => m.file).join(', ') };
  if (v.attempts.some((a) => a.timedOut)) return { reason: 'task-timeout', detail: `${v.task} timed out` };
  if (v.verdict !== 'PASS') return { reason: 'reject', detail: `${v.task}: ${v.reasons.join('; ')}` };
  return null;
}

function writeSummary(dir, s) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify(s, null, 2) + '\n');
  const min = (ms) => (ms / 60000).toFixed(1);
  const md = [
    `# Queue ${s.queue}`,
    '',
    `- Queue file: \`${s.queueFile}\``,
    `- Started ${s.startedAt}, finished ${s.finishedAt} (${min(s.durationMs)} min)`,
    `- Caps: ${s.caps.maxTasks} tasks, ${s.caps.maxTotalTokens} tokens, ${s.caps.maxMinutes} min`,
    `- **Stopped: ${s.stopReason}**${s.stopDetail ? ` – ${s.stopDetail}` : ''}`,
    `- Tokens used (agy usage.total_tokens): ${s.totalTokens}`,
    `- Nothing was merged or pushed; main stayed at \`${s.mainHeadBefore.slice(0, 12)}\` (after: \`${s.mainHeadAfter.slice(0, 12)}\`).`,
    '',
    '| # | task | verdict | tokens | duration (min) | branch | reasons |',
    '|---|---|---|---:|---:|---|---|',
    ...s.tasks.map((t, i) => `| ${i + 1} | ${t.id} | ${t.verdict} | ${t.tokens} | ${min(t.durationMs)} | \`${t.branch ?? '–'}\` | ${(t.reasons ?? []).join('; ').replace(/\|/g, '\\|') || '–'} |`),
    '',
    s.notRun.length ? `Not run: ${s.notRun.join(', ')}` : 'All listed tasks were run.',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'SUMMARY.md'), md);
}

/**
 * @param {object} o
 * @param {string} o.queueFile
 * @param {{maxTasks:number,maxTotalTokens:number,maxMinutes:number}} o.caps
 * @param {boolean} o.confirm               --i-confirm-preflight
 * @param {(task)=>object} [o.adapterFor]   default: the agy adapter
 * @param {string} [o.repo] [o.tasksDir] [o.runsDir] [o.outboxDir] [o.worktreesDir] [o.lockFile]
 * @param {(line:string)=>void} [o.log]
 */
async function runQueue(o) {
  const log = o.log ?? ((l) => console.log(l));
  log(PREFLIGHT);
  if (!o.confirm) throw new QueueRefused('Pre-flight not confirmed: pass --i-confirm-preflight after checking the list above.');
  const caps = o.caps;
  for (const k of ['maxTasks', 'maxTotalTokens', 'maxMinutes']) {
    if (!(caps?.[k] > 0)) throw new QueueRefused(`cap ${k} is required and must be > 0`);
  }
  const name = queueName(o.queueFile);
  const tasksDir = o.tasksDir ?? path.dirname(path.resolve(o.queueFile));
  const repo = o.repo ? path.resolve(o.repo) : repoRoot(tasksDir);
  const runsRoot = o.runsDir ?? path.join(ORCH_DIR, 'tasks', 'runs');
  const lockFile = o.lockFile ?? path.join(runsRoot, 'queue.lock');

  // everything is checked before the lock is taken and before any task runs
  const ids = parseQueueFile(o.queueFile);
  const tasks = ids.map((id) => {
    const file = path.join(tasksDir, `${id}.md`);
    if (!fs.existsSync(file)) throw new QueueRefused(`Task file missing: ${file}`);
    return { id, file, task: loadTask(file) };
  });
  const dirty = trackedChanges(repo);
  if (dirty.length) throw new QueueRefused(`Refused: the working tree has uncommitted changes to tracked files:\n${dirty.join('\n')}`);
  for (const t of tasks) if (branchExists(repo, `task/${t.id}`)) throw new QueueRefused(`Refused: branch task/${t.id} already exists`);

  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  let fd;
  try {
    fd = fs.openSync(lockFile, 'wx');
  } catch {
    const holder = fs.existsSync(lockFile) ? fs.readFileSync(lockFile, 'utf-8').trim() : '?';
    throw new QueueRefused(`Refused: another queue holds the lock ${lockFile} (${holder}). If no queue is running, delete that file by hand.`);
  }
  fs.writeSync(fd, JSON.stringify({ pid: process.pid, queue: name, startedAt: new Date().toISOString() }));
  fs.closeSync(fd);
  const release = () => fs.rmSync(lockFile, { force: true });
  const onSignal = () => {
    release();
    process.exit(130);
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  const started = Date.now();
  const mainHeadBefore = head(repo);
  const results = [];
  let totalTokens = 0;
  let stop = { reason: 'completed', detail: null };
  const adapterFor = o.adapterFor ?? (() => createAdapter('agy', {}));
  try {
    for (const t of tasks) {
      const elapsedMin = (Date.now() - started) / 60000;
      if (results.length >= caps.maxTasks) {
        stop = { reason: 'max-tasks', detail: `${caps.maxTasks} task(s) run` };
        break;
      }
      if (totalTokens >= caps.maxTotalTokens) {
        stop = { reason: 'max-total-tokens', detail: `${totalTokens} >= ${caps.maxTotalTokens}` };
        break;
      }
      const worstCase = t.task.max_minutes * t.task.max_attempts;
      if (elapsedMin + worstCase > caps.maxMinutes) {
        stop = { reason: 'max-minutes', detail: `${elapsedMin.toFixed(1)} min used; ${t.id} could take up to ${worstCase} min; cap ${caps.maxMinutes}` };
        break;
      }
      log(`[queue ${name}] ${results.length + 1}/${tasks.length} ${t.id} …`);
      let v;
      try {
        v = await delegate({ taskFile: t.file, adapter: adapterFor(t.task), repo, runsDir: runsRoot, outboxDir: o.outboxDir, worktreesDir: o.worktreesDir, commandTimeoutMs: o.commandTimeoutMs });
      } catch (err) {
        results.push({ id: t.id, verdict: 'ERROR', reasons: [String(err.message ?? err)], tokens: 0, durationMs: 0, branch: null });
        stop = { reason: 'error', detail: `${t.id}: ${String(err.message ?? err).split('\n')[0]}` };
        break;
      }
      const tokens = tokensOf(v);
      totalTokens += tokens;
      results.push({ id: t.id, verdict: v.verdict, reasons: v.reasons, tokens, durationMs: v.durationMs, branch: v.branch, headCommit: v.headCommit, attempts: v.attempts.length, mainCheckoutChanges: v.mainCheckoutChanges, model: v.model });
      log(`[queue ${name}] ${t.id}: ${v.verdict} (${tokens} tokens, ${(v.durationMs / 60000).toFixed(1)} min)`);
      const s = stopReasonFor(v);
      if (s) {
        stop = s;
        break;
      }
      if (totalTokens >= caps.maxTotalTokens && results.length < tasks.length) {
        stop = { reason: 'max-total-tokens', detail: `${totalTokens} >= ${caps.maxTotalTokens}` };
        break;
      }
    }
  } finally {
    release();
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
  }
  const summary = {
    queue: name,
    queueFile: path.relative(repo, path.resolve(o.queueFile)).replace(/\\/g, '/'),
    caps,
    startedAt: new Date(started).toISOString(),
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    stopReason: stop.reason,
    stopDetail: stop.detail,
    totalTokens,
    mainHeadBefore,
    mainHeadAfter: head(repo),
    merged: false,
    pushed: false,
    tasks: results,
    notRun: ids.filter((id) => !results.some((r) => r.id === id)),
  };
  writeSummary(path.join(runsRoot, `QUEUE-${name}`), summary);
  return summary;
}

async function main() {
  const a = parseQueueArgs(process.argv.slice(2));
  const s = await runQueue({ queueFile: a.queueFile, caps: { maxTasks: a.maxTasks, maxTotalTokens: a.maxTotalTokens, maxMinutes: a.maxMinutes }, confirm: a.confirm });
  console.log(`queue ${s.queue}: stopped (${s.stopReason})${s.stopDetail ? ` – ${s.stopDetail}` : ''}; ${s.tasks.length} task(s) run, ${s.totalTokens} tokens`);
  console.log(`summary: tools/orchestrator/tasks/runs/QUEUE-${s.queue}/SUMMARY.md`);
  return s.stopReason === 'completed' && s.tasks.every((t) => t.verdict === 'PASS') ? 0 : 1;
}

if (require.main === module) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(`delegate-queue: ${err.message}`);
      process.exit(2); // refused (QueueRefused) or unexpected error: nothing more runs
    }
  );
}

module.exports = { runQueue, parseQueueArgs, parseQueueFile, stopReasonFor, QueueRefused, PREFLIGHT };
