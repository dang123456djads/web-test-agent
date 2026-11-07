'use strict';
// Completion detection for agents that do not run as a child process we
// own (queue, ide-chat): the attempt is over when
//   - the task branch gets a commit newer than the attempt's start, and it
//     stays unchanged for `settleMs` (the agent may commit several times), or
//   - tasks/outbox/<id>.md appears (its text is kept, never trusted), or
//   - the timeout expires.

const fs = require('fs');
const { git } = require('../git');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForCompletion({ worktree, branch, startHead, outboxFile, timeoutMs, pollMs = 2000, settleMs = 5000 }) {
  const started = Date.now();
  const branchHead = () => {
    try {
      return git(worktree, ['rev-parse', `refs/heads/${branch}`]);
    } catch {
      return startHead;
    }
  };
  let seenHead = null;
  let seenAt = 0;
  while (Date.now() - started < timeoutMs) {
    if (outboxFile && fs.existsSync(outboxFile)) {
      return { completion: 'outbox', timedOut: false, durationMs: Date.now() - started, agentReport: fs.readFileSync(outboxFile, 'utf-8') };
    }
    const h = branchHead();
    if (h !== startHead) {
      if (h !== seenHead) {
        seenHead = h;
        seenAt = Date.now();
      } else if (Date.now() - seenAt >= settleMs) {
        return { completion: 'commit', timedOut: false, durationMs: Date.now() - started, agentReport: null, detail: `new commit ${h.slice(0, 12)}` };
      }
    }
    await sleep(pollMs);
  }
  return { completion: 'timeout', timedOut: true, durationMs: Date.now() - started, agentReport: null };
}

module.exports = { waitForCompletion };
