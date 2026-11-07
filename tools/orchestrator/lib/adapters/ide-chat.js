'use strict';
// OPTIONAL, DISABLED BY DEFAULT: hand the task to the Antigravity IDE agent.
//   1. antigravity-ide.cmd --new-window <worktree>         (open the worktree)
//   2. antigravity-ide.cmd chat -m agent -r "<intro>" -     (prompt on stdin)
// Only the flags printed by `antigravity-ide.cmd --help` / `chat --help`
// (v1.107.0) are used. The launcher returns at once; completion is a new
// commit on the task branch, tasks/outbox/<id>.md, or the timeout.
// The process launcher is injectable: the tests use a stub and never start
// the real IDE.

const fs = require('fs');
const { launch } = require('../proc');
const { waitForCompletion } = require('./completion');

const DEFAULT_IDE_CMD = 'C:\\Users\\AD\\AppData\\Local\\Programs\\Antigravity IDE\\bin\\antigravity-ide.cmd';
const INTRO = 'Task from the orchestrator. The full task follows; work only in this folder, then commit on the current branch.';

/** cmd.exe line for a .cmd launcher (spawning .cmd files needs a shell on Windows); the prompt never goes on the command line */
function cmdLine(ideCmd, args) {
  const q = (s) => `"${String(s).replace(/"/g, '')}"`;
  return `"${[q(ideCmd), ...args.map(q)].join(' ')}"`;
}

function createIdeChatAdapter({ enabled = false, ideCmd = DEFAULT_IDE_CMD, launcher = launch, wait = waitForCompletion, pollMs, settleMs } = {}) {
  if (!enabled) {
    throw new Error('The ide-chat adapter is disabled by default. Pass --enable-ide-chat to use it (it opens the real Antigravity IDE).');
  }
  return {
    name: 'ide-chat',
    headless: false,
    async run(ctx) {
      if (!fs.existsSync(ideCmd) && launcher === launch) throw new Error(`IDE launcher not found: ${ideCmd}`);
      const calls = [
        ['--new-window', ctx.worktree],
        ['chat', '-m', 'agent', '-r', INTRO, '-'],
      ];
      const results = [];
      for (const [i, args] of calls.entries()) {
        const r = await launcher('cmd.exe', ['/d', '/s', '/c', cmdLine(ideCmd, args)], {
          cwd: ctx.worktree,
          env: ctx.env,
          stdin: i === 1 ? ctx.prompt : '',
          timeoutMs: 60_000,
          logFile: ctx.logFile,
          spawnOptions: { windowsVerbatimArguments: true },
        });
        results.push(r);
        if (r.exitCode !== 0) {
          return { completion: 'error', exitCode: r.exitCode, timedOut: !!r.timedOut, durationMs: r.durationMs ?? 0, agentReport: null, detail: `launcher call ${i + 1} (${args[0]}) exited ${r.exitCode}` };
        }
      }
      const w = await wait({ worktree: ctx.worktree, branch: ctx.branch, startHead: ctx.startHead, outboxFile: ctx.outboxFile, timeoutMs: ctx.timeoutMs, pollMs, settleMs });
      return { exitCode: null, detail: `IDE opened on ${ctx.worktree}; chat -m agent`, ...w };
    },
  };
}

module.exports = { createIdeChatAdapter, cmdLine, DEFAULT_IDE_CMD, INTRO };
