#!/usr/bin/env node
'use strict';
// ============================================================
// tools/agy-bridge/bridge.js – CLI of the bounded mailbox bridge (see README.md).
//
//   node tools/agy-bridge/bridge.js submit <task.json>
//   node tools/agy-bridge/bridge.js status
//   node tools/agy-bridge/bridge.js next                 (print the next unread report)
//   node tools/agy-bridge/bridge.js report <id>
//   node tools/agy-bridge/bridge.js stop                 (creates mailbox/STOP; serve stops at the next check)
//   node tools/agy-bridge/bridge.js serve [--once] [--new-session] [--poll-ms 5000] [--agy-path <exe>]
//        [--max-tasks 5] [--max-session-tokens 1000000] [--fix-rounds 2] [--task-minutes 20]
//
// Options for every command: --mailbox <dir> (default tools/agy-bridge/mailbox).
// Limits can only be lowered from the defaults, never raised. serve refuses to start while
// mailbox/STOP exists (delete it by hand to resume) and before every task re-checks the gates.
// Exit codes: 0 ok, 1 nothing to show / task refused, 2 usage error, 3 stopped by a gate.
// ============================================================

const fs = require('fs');
const path = require('path');
const { createBridge, DEFAULT_LIMITS } = require('./lib/bridge');

const REPO = path.resolve(__dirname, '..', '..');
const DEFAULT_MAILBOX = path.join(__dirname, 'mailbox');

function parseArgs(argv) {
  const a = { cmd: argv[0], rest: [], mailbox: DEFAULT_MAILBOX, once: false, newSession: false, pollMs: 5_000, limits: {}, agyPath: undefined };
  const lower = (key, v, max) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > max) throw new Error(`--${key} must be an integer 0..${max} (limits can only be lowered)`);
    return n;
  };
  for (let i = 1; i < argv.length; i++) {
    const k = argv[i];
    const v = () => {
      if (i + 1 >= argv.length) throw new Error(`missing value for ${k}`);
      return argv[++i];
    };
    if (k === '--mailbox') a.mailbox = path.resolve(v());
    else if (k === '--once') a.once = true;
    else if (k === '--new-session') a.newSession = true;
    else if (k === '--poll-ms') a.pollMs = lower('poll-ms', v(), 600_000);
    else if (k === '--agy-path') a.agyPath = v();
    else if (k === '--max-tasks') a.limits.maxTasksPerSession = lower('max-tasks', v(), DEFAULT_LIMITS.maxTasksPerSession);
    else if (k === '--max-session-tokens') a.limits.maxSessionTokens = lower('max-session-tokens', v(), DEFAULT_LIMITS.maxSessionTokens);
    else if (k === '--fix-rounds') a.limits.fixRounds = lower('fix-rounds', v(), DEFAULT_LIMITS.fixRounds);
    else if (k === '--task-minutes') a.limits.taskMinutes = lower('task-minutes', v(), DEFAULT_LIMITS.taskMinutes);
    else if (k.startsWith('--')) throw new Error(`unknown option ${k}`);
    else a.rest.push(k);
  }
  if (!['submit', 'status', 'next', 'report', 'stop', 'serve'].includes(a.cmd)) throw new Error('usage: bridge.js submit <task.json> | status | next | report <id> | stop | serve [--once] [--new-session]');
  if ((a.cmd === 'submit' || a.cmd === 'report') && a.rest.length !== 1) throw new Error(`${a.cmd} needs exactly one argument`);
  return a;
}

async function main(argv, out = (s) => console.log(s), deps) {
  const a = parseArgs(argv);
  const bridge = createBridge({ mailbox: a.mailbox, repo: REPO, limits: a.limits, deps: deps ?? (a.agyPath ? { agentOptions: { agyPath: a.agyPath } } : undefined) });
  switch (a.cmd) {
    case 'submit': {
      const r = bridge.submit(JSON.parse(fs.readFileSync(a.rest[0], 'utf-8')));
      out(r.accepted ? `accepted ${r.id} -> ${r.path}` : `refused:\n - ${r.errors.join('\n - ')}`);
      return r.accepted ? 0 : 1;
    }
    case 'status':
      out(JSON.stringify(bridge.status(), null, 1));
      return 0;
    case 'next': {
      const r = bridge.next();
      out(r ?? 'no unread report');
      return r ? 0 : 1;
    }
    case 'report': {
      const r = bridge.report(a.rest[0]);
      out(r ?? `no report for ${a.rest[0]}`);
      return r ? 0 : 1;
    }
    case 'stop':
      out(`STOP file written: ${bridge.stop()}`);
      return 0;
    case 'serve': {
      if (fs.existsSync(bridge.paths.STOP)) {
        out(`refused: ${bridge.paths.STOP} exists; delete it by hand to resume`);
        return 3;
      }
      if (a.newSession) bridge.newSession();
      const s = bridge.session();
      out(`serve: session ${s.id}, tasks ${s.tasksRun}/${bridge.limits.maxTasksPerSession}, tokens ${s.tokensUsed}/${bridge.limits.maxSessionTokens}, fix rounds ${bridge.limits.fixRounds}, ${bridge.limits.taskMinutes} min per task`);
      const r = await bridge.serve({ once: a.once, pollMs: a.pollMs, log: out });
      out(`serve ended: ${r.ended}`);
      return /inbox empty/.test(r.ended) ? 0 : 3;
    }
  }
  return 2;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      console.error(`bridge: ${err.message}`);
      process.exit(2);
    },
  );
}

module.exports = { main, parseArgs };
