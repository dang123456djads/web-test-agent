'use strict';
// Queue mode (fallback when no agent runs headless): the task is written to
// tasks/inbox/<id>.md with the worktree path and branch; a person or an IDE
// agent works there, then commits on the branch and/or writes
// tasks/outbox/<id>.md. The runner waits for that (or the timeout) and then
// verifies independently, exactly as for any other adapter.

const fs = require('fs');
const path = require('path');
const { waitForCompletion } = require('./completion');

function inboxText(ctx) {
  return [
    `# ${ctx.task.id}: ${ctx.task.title} (attempt ${ctx.attempt})`,
    '',
    `- Worktree (work ONLY here): ${ctx.worktree}`,
    `- Branch: ${ctx.branch}`,
    `- When done: commit on ${ctx.branch}, and optionally write a note to ${ctx.outboxFile}`,
    `- Timeout: ${Math.round(ctx.timeoutMs / 60000)} min`,
    '- The orchestrator re-checks everything itself (changed paths, frozen files, acceptance commands); a "done" note is not taken as proof.',
    '',
    '---',
    '',
    ctx.prompt,
    '',
  ].join('\n');
}

function createQueueAdapter({ inboxDir, pollMs, settleMs, wait = waitForCompletion } = {}) {
  if (!inboxDir) throw new Error('queue adapter needs inboxDir');
  return {
    name: 'queue',
    headless: false,
    async run(ctx) {
      fs.mkdirSync(inboxDir, { recursive: true });
      const inbox = path.join(inboxDir, `${ctx.task.id}.md`);
      fs.writeFileSync(inbox, inboxText(ctx));
      fs.appendFileSync(ctx.logFile, `[orchestrator] queued ${inbox}; waiting for a commit on ${ctx.branch} or ${ctx.outboxFile}\n`);
      const r = await wait({ worktree: ctx.worktree, branch: ctx.branch, startHead: ctx.startHead, outboxFile: ctx.outboxFile, timeoutMs: ctx.timeoutMs, pollMs, settleMs });
      if (r.agentReport) fs.appendFileSync(ctx.logFile, `[orchestrator] outbox note (untrusted):\n${r.agentReport}\n`);
      return { exitCode: null, detail: `inbox ${path.basename(inbox)}`, ...r };
    },
  };
}

module.exports = { createQueueAdapter, inboxText };
