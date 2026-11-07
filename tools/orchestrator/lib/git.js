'use strict';
// The ONLY way the orchestrator calls git. Arguments are passed as an array
// (no shell); a deny-list refuses anything that publishes or destroys work:
// push, any force flag, reset --hard, clean, branch -D, tag deletion.

const { execFileSync } = require('child_process');

const DENIED = [
  { test: (a) => a[0] === 'push', why: 'push is never allowed' },
  { test: (a) => a[0] === 'merge' || a[0] === 'rebase' || a[0] === 'cherry-pick', why: 'merging into another branch is the author\'s decision, never the orchestrator\'s' },
  { test: (a) => a.includes('--force') || a.includes('-f') || a.includes('--force-with-lease'), why: 'force flags are never allowed' },
  { test: (a) => a[0] === 'reset' && a.includes('--hard'), why: 'reset --hard is never allowed' },
  { test: (a) => a[0] === 'clean', why: 'clean is never allowed' },
  { test: (a) => a[0] === 'branch' && (a.includes('-D') || a.includes('-d') || a.includes('--delete')), why: 'deleting branches is never allowed' },
  { test: (a) => a[0] === 'tag' && (a.includes('-d') || a.includes('--delete')), why: 'deleting tags is never allowed' },
];

function assertAllowed(args) {
  for (const d of DENIED) if (d.test(args)) throw new Error(`git ${args.join(' ')} refused: ${d.why}`);
}

/** Run git in `cwd`; returns trimmed stdout; throws with stderr on a non-zero exit */
function git(cwd, args, opts = {}) {
  assertAllowed(args);
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'], env: opts.env ?? process.env, maxBuffer: 64 * 1024 * 1024 }).trimEnd();
  } catch (err) {
    const msg = String(err.stderr || err.message).trim();
    throw new Error(`git ${args.join(' ')} failed: ${msg}`);
  }
}

const repoRoot = (cwd) => git(cwd, ['rev-parse', '--show-toplevel']);
const head = (cwd) => git(cwd, ['rev-parse', 'HEAD']);
/** Tracked files with changes (staged or not); untracked files are not counted */
const trackedChanges = (cwd) => git(cwd, ['status', '--porcelain', '--untracked-files=no']).split('\n').filter(Boolean);
const branchExists = (cwd, name) => {
  try {
    git(cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`]);
    return true;
  } catch {
    return false;
  }
};

module.exports = { git, assertAllowed, repoRoot, head, trackedChanges, branchExists, DENIED };
