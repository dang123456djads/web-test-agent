'use strict';
// Independent verification of an agent's work. Nothing the agent says is
// used: only git, the frozen-hash table at the base commit, and the task's
// acceptance commands run here, by the orchestrator.

const { git } = require('./git');
const { checkFrozen, frozenPaths } = require('./frozen');
const { matchesAny } = require('./task');
const { runShell, safeEnv } = require('./proc');

/** Never changeable by a delegated task, whatever its allowed_paths say */
const BUILTIN_FORBIDDEN = [
  '.git/**',
  '**/.env',
  '**/.env.*',
  '.env',
  '.env.*',
  '**/*.pem',
  '**/*.key',
  '**/node_modules/**',
  // the project memory, the frozen-hash check and the verifier itself: a delegated agent never edits its own rules
  'CLAUDE.md',
  'tools/check-frozen.js',
  'tools/orchestrator/lib/**',
];

/** Commit whatever the agent left uncommitted (respects .gitignore). Returns the commit hash or null */
function commitLeftovers(worktree, attempt) {
  if (!git(worktree, ['status', '--porcelain']).trim()) return null;
  git(worktree, ['add', '-A']);
  git(worktree, ['commit', '-q', '--no-verify', '-m', `orchestrator: changes left uncommitted by the agent (attempt ${attempt})`]);
  return git(worktree, ['rev-parse', 'HEAD']);
}

/** Changed paths of HEAD vs base, renames split into delete + add */
function changedFiles(worktree, baseCommit) {
  const out = git(worktree, ['diff', '--name-status', '--no-renames', baseCommit, 'HEAD']);
  return out
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [status, ...rest] = l.split('\t');
      return { status, path: rest.join('\t') };
    });
}

/** Git-ignored files present in the worktree (invisible to the diff, so they can never pass silently) */
function ignoredFiles(worktree) {
  // "matching" + "normal": an ignored directory is one entry (node_modules/), not every file in it
  return git(worktree, ['status', '--porcelain', '--ignored=matching', '--untracked-files=normal'])
    .split('\n')
    .filter((l) => l.startsWith('!! '))
    .map((l) => l.slice(3).replace(/^"|"$/g, ''));
}

/**
 * @returns {{ verdict: 'PASS'|'REJECT', reasons: string[], changedFiles, ignoredFiles, frozen, setup, acceptance }}
 */
async function verifyWork({ repo, worktree, baseCommit, task, frozenOpts = {}, commandTimeoutMs }) {
  const reasons = [];
  // 1. History: the branch must build on the base commit
  try {
    git(worktree, ['merge-base', '--is-ancestor', baseCommit, 'HEAD']);
  } catch {
    reasons.push(`the branch no longer contains the base commit ${baseCommit.slice(0, 12)} (history rewritten)`);
  }

  // 2. Scope of the diff
  const changed = changedFiles(worktree, baseCommit);
  const forbidden = [...BUILTIN_FORBIDDEN, ...frozenPaths(repo, baseCommit, frozenOpts), ...task.forbidden_paths];
  if (!changed.length) reasons.push('no change at all compared with the base commit');
  for (const c of changed) {
    if (matchesAny(c.path, forbidden)) reasons.push(`forbidden path changed: ${c.status} ${c.path}`);
    else if (!matchesAny(c.path, task.allowed_paths)) reasons.push(`path outside allowed_paths changed: ${c.status} ${c.path}`);
  }

  // 3. Files git does not see
  // node_modules/ left by an earlier attempt's setup is allowed: setup rebuilds it before acceptance (npm ci deletes it first)
  const ignored = ignoredFiles(worktree).filter((f) => !((task.setup ?? []).length && /(^|\/)node_modules\/?$/.test(f)));
  for (const f of ignored) reasons.push(`git-ignored file left in the worktree (not on the branch, could influence acceptance): ${f}`);

  // 4. Frozen hashes, expected values from the plan at the base commit
  const frozen = checkFrozen(repo, baseCommit, worktree, frozenOpts);
  for (const m of frozen.mismatches) reasons.push(`frozen file changed: ${m.file} (expected ${m.expected.slice(0, 12)}…, got ${m.actual === 'missing' ? 'missing' : `${m.actual.slice(0, 12)}…`})`);

  // 5. Setup + acceptance, run here; skipped when the scope is already wrong (never run out-of-scope code)
  const env = safeEnv({ CI: '1' });
  let setup = [];
  let acceptance = [];
  if (reasons.length) {
    acceptance = task.acceptance.map((command) => ({ command, exitCode: null, skipped: 'scope or frozen check failed: not run' }));
  } else {
    for (const command of task.setup ?? []) {
      const r = await runShell(command, { cwd: worktree, env, timeoutMs: commandTimeoutMs });
      setup.push(r);
      if (r.exitCode !== 0) {
        reasons.push(`setup command failed (exit ${r.exitCode}${r.timedOut ? ', timeout' : ''}): ${command}`);
        break;
      }
    }
    if (!reasons.length) {
      for (const command of task.acceptance) {
        const r = await runShell(command, { cwd: worktree, env, timeoutMs: commandTimeoutMs });
        acceptance.push(r);
        if (r.exitCode !== 0) reasons.push(`acceptance command failed (exit ${r.exitCode}${r.timedOut ? ', timeout' : ''}): ${command}`);
      }
    }
  }
  return { verdict: reasons.length ? 'REJECT' : 'PASS', reasons, changedFiles: changed, ignoredFiles: ignored, frozen, setup, acceptance };
}

module.exports = { verifyWork, changedFiles, ignoredFiles, commitLeftovers, BUILTIN_FORBIDDEN };
