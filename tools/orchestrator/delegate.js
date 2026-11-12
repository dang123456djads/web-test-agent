#!/usr/bin/env node
'use strict';
// ============================================================
// tools/orchestrator/delegate.js – delegate one task to an agent, then
// verify the result independently.
//
//   node tools/orchestrator/delegate.js <tasks/T-<id>.md> --agent fake --fake-script <file.js>
//   node tools/orchestrator/delegate.js <tasks/T-<id>.md> --agent queue [--poll-ms 2000]
//   node tools/orchestrator/delegate.js <tasks/T-<id>.md> --agent ide-chat --enable-ide-chat [--ide-cmd <path>]
//   node tools/orchestrator/delegate.js <tasks/T-<id>.md> --agent agy [--agy-path <exe>] [--agy-mode accept-edits|auto|plan]
//   node tools/orchestrator/delegate.js <tasks/T-<id>.md> --agent team-agy --team-test "<cmd>" [--fix-rounds 0..3] [--no-analyst] [--tester-agent]
//        (Analyst agy plan -> Developer agy accept-edits -> orchestrator runs <cmd> -> Developer fixes in the same conversation)
//        [--agy-no-sandbox] [--agy-skip-permissions]
//   (the model is chosen only by the task file's `model:` field, passed to agy as --model)
//   node tools/orchestrator/delegate.js --validate <tasks/T-<id>.md>      (check a task file only)
//
// Exit code: 0 = PASS (branch task/<id> left for review), 1 = REJECT,
// 2 = refused / usage error. Never merges, never pushes.
// ============================================================

const path = require('path');
const { loadTask } = require('./lib/task');
const { delegate } = require('./lib/runner');
const { createAdapter } = require('./lib/adapters');

const ORCH_DIR = __dirname;

function parseArgs(argv) {
  const a = { taskFile: null, agent: null, fakeScript: null, enableIdeChat: false, ideCmd: undefined, pollMs: undefined, validateOnly: false, agyPath: undefined, agyMode: undefined, agySandbox: true, agySkipPermissions: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${k}`);
      return argv[++i];
    };
    if (k === '--agent') a.agent = next();
    else if (k === '--fake-script') a.fakeScript = next();
    else if (k === '--enable-ide-chat') a.enableIdeChat = true;
    else if (k === '--ide-cmd') a.ideCmd = next();
    else if (k === '--poll-ms') a.pollMs = Number(next());
    else if (k === '--validate') a.validateOnly = true;
    else if (k === '--agy-path') a.agyPath = next();
    else if (k === '--agy-mode') a.agyMode = next();
    else if (k === '--agy-no-sandbox') a.agySandbox = false;
    else if (k === '--agy-skip-permissions') a.agySkipPermissions = true;
    else if (k === '--team-test') a.teamTest = next();
    else if (k === '--fix-rounds') a.fixRounds = Number(next());
    else if (k === '--no-analyst') a.analyst = false;
    else if (k === '--tester-agent') a.testerAgent = true;
    else if (k.startsWith('--')) throw new Error(`Unknown option ${k}`);
    else if (!a.taskFile) a.taskFile = k;
    else throw new Error(`Unexpected argument ${k}`);
  }
  if (!a.taskFile) throw new Error('Usage: delegate.js <task.md> --agent fake|queue|ide-chat [...]  |  delegate.js --validate <task.md>');
  if (!a.validateOnly && !a.agent) throw new Error('--agent is required (fake, queue, ide-chat or agy)');
  return a;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.validateOnly) {
    const t = loadTask(args.taskFile);
    console.log(`valid: ${t.id} – ${t.title} (${t.allowed_paths.length} allowed path(s), ${t.acceptance.length} acceptance command(s))`);
    return 0;
  }
  const adapter = createAdapter(args.agent, {
    script: args.fakeScript,
    inboxDir: path.join(ORCH_DIR, 'tasks', 'inbox'),
    enabled: args.enableIdeChat,
    ideCmd: args.ideCmd,
    pollMs: args.pollMs,
    agyPath: args.agyPath,
    mode: args.agyMode,
    sandbox: args.agySandbox,
    skipPermissions: args.agySkipPermissions,
    testCommand: args.teamTest,
    fixRounds: args.fixRounds,
    analyst: args.analyst,
    testerAgent: args.testerAgent,
  });
  const v = await delegate({ taskFile: args.taskFile, adapter });
  console.log(`${v.verdict}  ${v.task}  branch ${v.branch} @ ${v.headCommit.slice(0, 12)} (base ${v.baseCommit.slice(0, 12)})`);
  for (const r of v.reasons) console.log(`  - ${r}`);
  for (const c of v.acceptance) console.log(`  acceptance [${c.exitCode ?? 'not run'}] ${c.command}`);
  console.log(`  verdict: ${path.join('tools', 'orchestrator', 'tasks', 'runs', v.task, 'verdict.json')}`);
  console.log(`  worktree: ${v.worktree.removed ? 'removed' : v.worktree.note}; branch kept for review (not merged, not pushed)`);
  return v.verdict === 'PASS' ? 0 : 1;
}

if (require.main === module) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(`delegate: ${err.message}`);
      process.exit(2);
    }
  );
}

module.exports = { parseArgs };
