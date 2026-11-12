'use strict';
// ============================================================
// Agent adapter interface
//
// An adapter only gets an agent to WORK on a prepared worktree. It never
// decides the verdict: the runner verifies independently afterwards.
//
//   interface AgentAdapter {
//     name: string;               // 'fake' | 'queue' | 'ide-chat' | later 'agy'
//     headless: boolean;          // true = runs to completion without a person
//     run(ctx: AgentRunContext): Promise<AgentRunResult>;
//   }
//
//   AgentRunContext {
//     task        loaded task (id, title, goal, paths, acceptance, …)
//     prompt      full text to give the agent (task + earlier rejection reasons)
//     worktree    absolute path of the task's git worktree (the agent's only workspace)
//     branch      'task/<id>'
//     startHead   commit at the start of this attempt (completion = a newer one)
//     attempt     1-based
//     logFile     where the raw agent output goes (git-ignored)
//     outboxFile  tasks/outbox/<id>.md – optional "I'm done" note (never trusted)
//     timeoutMs   max_minutes of the task
//     env         scrubbed environment (no keys; dotenv disabled)
//   }
//
//   AgentRunResult {
//     completion  'process-exit' | 'commit' | 'outbox' | 'timeout' | 'error'
//     exitCode    number | null   (process adapters only)
//     timedOut    boolean
//     durationMs  number
//     agentReport string | null   (what the agent claims; stored, NEVER used for the verdict)
//     detail      string          (anything worth showing in verdict.json)
//   }
//
// A new adapter implements run() and is registered here; nothing else changes.
// agy (Antigravity CLI) was added this way, with flags read from its own --help.
// ============================================================

const { createFakeAdapter } = require('./fake');
const { createQueueAdapter } = require('./queue');
const { createIdeChatAdapter } = require('./ide-chat');
const { createAgyAdapter } = require('./agy');
const { createTeamAgyAdapter } = require('./team');

function createAdapter(name, options = {}) {
  switch (name) {
    case 'fake':
      return createFakeAdapter(options);
    case 'queue':
      return createQueueAdapter(options);
    case 'ide-chat':
      return createIdeChatAdapter(options);
    case 'agy':
      return createAgyAdapter(options);
    case 'team-agy':
      return createTeamAgyAdapter(options);
    default:
      throw new Error(`Unknown agent adapter "${name}" (available: fake, queue, ide-chat, agy, team-agy)`);
  }
}

module.exports = { createAdapter };
