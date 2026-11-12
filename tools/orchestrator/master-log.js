#!/usr/bin/env node
'use strict';
// ============================================================
// Supervisor state + journal for the MASTER run (git-ignored, append-only journal).
//   node tools/orchestrator/master-log.js record <taskId> <APPROVED|BLOCKED|REJECTED|PENDING_REVIEW|REFUSED> [--verdict <verdict.json>] [--note "<text>"]
//   node tools/orchestrator/master-log.js need-human "<what>" "<why>" "<exact command or question>"
//   node tools/orchestrator/master-log.js show
// State dir: tools/research/runs/MASTER (override with MASTER_DIR, used by the tests).
// Only facts from the runner's verdict.json are copied (verdict, reasons, rounds, tokens per role);
// no prompt, response, diff or secret is written here.
// ============================================================

const fs = require('fs');
const path = require('path');

const STATUSES = ['APPROVED', 'BLOCKED', 'REJECTED', 'PENDING_REVIEW', 'REFUSED'];
const dir = () => path.resolve(process.env.MASTER_DIR ?? path.join(__dirname, '..', 'research', 'runs', 'MASTER'));
const statePath = () => path.join(dir(), 'state.json');
const journalPath = () => path.join(dir(), 'JOURNAL.md');

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(statePath(), 'utf-8'));
  } catch {
    return { createdAt: new Date().toISOString(), advisorDecision: null, tasks: {}, needsHuman: [] };
  }
}

function saveState(s) {
  fs.mkdirSync(dir(), { recursive: true });
  s.updatedAt = new Date().toISOString();
  fs.writeFileSync(statePath(), JSON.stringify(s, null, 2) + '\n');
}

function journal(line) {
  fs.mkdirSync(dir(), { recursive: true });
  if (!fs.existsSync(journalPath())) fs.writeFileSync(journalPath(), '# MASTER journal (append-only)\n\n');
  fs.appendFileSync(journalPath(), `- ${new Date().toISOString()} ${line}\n`);
}

/** tokens per role and rounds, from a runner verdict.json (team-agy attempts) */
function summarizeVerdict(v) {
  const tokens = {};
  let agentCalls = 0;
  let testerRounds = 0;
  for (const a of v.attempts ?? []) {
    for (const c of a.agentOutput?.team?.calls ?? []) {
      agentCalls++;
      const role = c.role.replace(/-fix-\d+$/, '-fix');
      tokens[role] = (tokens[role] ?? 0) + (c.usage?.total_tokens ?? 0);
    }
    testerRounds += a.agentOutput?.team?.tests?.length ?? 0;
  }
  return {
    verdict: v.verdict,
    reasons: v.reasons ?? [],
    branch: v.branch,
    headCommit: v.headCommit,
    changedFiles: (v.changedFiles ?? []).map((c) => `${c.status} ${c.path}`),
    frozenMismatches: v.frozen?.mismatches?.length ?? null,
    acceptance: (v.acceptance ?? []).map((c) => c.exitCode),
    attempts: (v.attempts ?? []).length,
    agentCalls,
    testerRounds,
    tokensByRole: tokens,
    modelRequested: v.model?.requested ?? null,
  };
}

function record(taskId, status, { verdictFile, note } = {}) {
  if (!taskId) throw new Error('record needs a task id');
  if (!STATUSES.includes(status)) throw new Error(`status must be one of ${STATUSES.join(', ')}`);
  const s = loadState();
  const summary = verdictFile ? summarizeVerdict(JSON.parse(fs.readFileSync(verdictFile, 'utf-8'))) : null;
  s.tasks[taskId] = { ...(s.tasks[taskId] ?? {}), status, note: note ?? null, ...(summary ? { run: summary } : {}), at: new Date().toISOString() };
  saveState(s);
  const tok = summary ? ` tokens=${JSON.stringify(summary.tokensByRole)} calls=${summary.agentCalls} testerRounds=${summary.testerRounds} runner=${summary.verdict}` : '';
  journal(`TASK ${taskId} -> ${status}${tok}${note ? ` | ${note}` : ''}`);
  return s.tasks[taskId];
}

function needHuman(what, why, ask) {
  if (!what || !why || !ask) throw new Error('need-human needs: what, why, exact command or question');
  const s = loadState();
  const item = { what, why, ask, at: new Date().toISOString() };
  s.needsHuman.push(item);
  saveState(s);
  journal(`NEEDS HUMAN: ${what} | why: ${why} | ask: ${ask}`);
  return item;
}

function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === 'record') {
    const [taskId, status, ...opts] = rest;
    const o = {};
    for (let i = 0; i < opts.length; i++) {
      if (opts[i] === '--verdict') o.verdictFile = opts[++i];
      else if (opts[i] === '--note') o.note = opts[++i];
      else throw new Error(`unknown option ${opts[i]}`);
    }
    console.log(JSON.stringify(record(taskId, status, o)));
  } else if (cmd === 'need-human') {
    console.log(JSON.stringify(needHuman(...rest)));
  } else if (cmd === 'show') {
    const s = loadState();
    const counts = {};
    for (const t of Object.values(s.tasks)) counts[t.status] = (counts[t.status] ?? 0) + 1;
    console.log(JSON.stringify({ tasks: counts, needsHuman: s.needsHuman.length, advisorDecision: s.advisorDecision }));
  } else {
    throw new Error('usage: master-log.js record|need-human|show ...');
  }
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`master-log: ${e.message}`);
    process.exit(2);
  }
}

module.exports = { record, needHuman, summarizeVerdict, loadState, STATUSES };
