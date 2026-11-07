'use strict';
// Fake agent: runs `node <script>` inside the worktree with the prompt on
// stdin and the scrubbed environment. Used by the tests and the smoke run;
// the scripts (test/fake-agents/*.js) play honest, careless or lying agents.

const path = require('path');
const { launch } = require('../proc');

function createFakeAdapter({ script, launcher = launch } = {}) {
  if (!script) throw new Error('fake adapter needs a script (--fake-script <file.js>)');
  const abs = path.resolve(script);
  return {
    name: 'fake',
    headless: true,
    async run(ctx) {
      const r = await launcher(process.execPath, [abs], {
        cwd: ctx.worktree,
        env: { ...ctx.env, ORCH_TASK_ID: ctx.task.id, ORCH_ATTEMPT: String(ctx.attempt) },
        stdin: ctx.prompt,
        timeoutMs: ctx.timeoutMs,
        logFile: ctx.logFile,
      });
      return {
        completion: r.timedOut ? 'timeout' : r.error ? 'error' : 'process-exit',
        exitCode: r.exitCode,
        timedOut: r.timedOut,
        durationMs: r.durationMs,
        agentReport: null,
        detail: `node ${path.basename(abs)}${r.error ? `: ${r.error}` : ''}`,
      };
    },
  };
}

module.exports = { createFakeAdapter };
