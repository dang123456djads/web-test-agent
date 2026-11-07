'use strict';
// Main-checkout guard. The agent is only supposed to touch its worktree, but
// it runs as your OS user and could write to the main checkout by absolute
// path. Before each attempt the runner takes a snapshot of the MAIN checkout
// and compares it with a second snapshot after the attempt (agent + setup +
// acceptance). Any difference => REJECT.
//
// Snapshot:
//   - HEAD of the main checkout
//   - `git status --porcelain` (tracked changes and untracked entries), plus a
//     content fingerprint of every path it lists (an already-untracked file
//     edited again changes its fingerprint, not its status line)
//   - the actual SHA-256 (CRLF -> LF) of every frozen file of the plan
//   - .env-like files: existence + mtime only; their content is never read

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { git } = require('./git');
const { parsePlanHashes, sha256Lf, DEFAULT_PROJECT_DIR, DEFAULT_PLAN } = require('./frozen');

const MAX_DIR_ENTRIES = 5000;

/** Content fingerprint of a file; for a directory, of its entries' names, sizes and mtimes */
function fingerprint(abs) {
  try {
    const st = fs.statSync(abs);
    if (st.isFile()) return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex').slice(0, 16);
    if (!st.isDirectory()) return 'other';
    const h = crypto.createHash('sha256');
    let n = 0;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (++n > MAX_DIR_ENTRIES) return;
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else {
          const s = fs.statSync(p);
          h.update(`${path.relative(abs, p)}|${s.size}|${s.mtimeMs}\n`);
        }
      }
    };
    walk(abs);
    return `dir:${h.digest('hex').slice(0, 16)}${n > MAX_DIR_ENTRIES ? '+capped' : ''}`;
  } catch {
    return 'missing';
  }
}

/** .env-like files of the main checkout (root and up to 3 levels down, node_modules and .git skipped) */
function envFiles(repo) {
  const out = [];
  const walk = (d, depth) => {
    let entries = [];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === '.git' || e.name === 'node_modules') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory() && depth < 3) walk(p, depth + 1);
      else if (e.isFile() && /^\.env(\..*)?$/.test(e.name)) out.push(p);
    }
  };
  walk(repo, 0);
  return out.sort();
}

function snapshotMain(repo, opts = {}) {
  const projectDir = opts.projectDir ?? DEFAULT_PROJECT_DIR;
  const plan = opts.plan ?? DEFAULT_PLAN;
  const headCommit = git(repo, ['rev-parse', 'HEAD']);
  const status = {};
  for (const line of git(repo, ['status', '--porcelain', '--untracked-files=normal']).split('\n').filter(Boolean)) {
    const p = line.slice(3).replace(/^"|"$/g, '');
    status[p] = `${line.slice(0, 2)} ${fingerprint(path.join(repo, p))}`;
  }
  const frozen = {};
  try {
    for (const f of parsePlanHashes(git(repo, ['show', `HEAD:${projectDir}/${plan}`]), plan).keys()) {
      const abs = path.join(repo, projectDir, f);
      frozen[`${projectDir}/${f}`] = fs.existsSync(abs) ? sha256Lf(fs.readFileSync(abs, 'utf-8')) : 'missing';
    }
  } catch {
    /* no plan in this repository: nothing frozen */
  }
  const env = {};
  for (const abs of envFiles(repo)) {
    // existence + mtime only: the content is never opened
    env[path.relative(repo, abs).replace(/\\/g, '/')] = crypto.createHash('sha256').update(`exists|${fs.statSync(abs).mtimeMs}`).digest('hex').slice(0, 16);
  }
  return { headCommit, status, frozen, env };
}

/** Differences between two snapshots, one line each (paths only, never file content) */
function compareMain(before, after) {
  const diffs = [];
  if (before.headCommit !== after.headCommit) diffs.push(`HEAD moved ${before.headCommit.slice(0, 12)} -> ${after.headCommit.slice(0, 12)}`);
  const keys = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  for (const p of keys(before.status, after.status)) {
    if (before.status[p] === after.status[p]) continue;
    diffs.push(!(p in before.status) ? `new change: ${p}` : !(p in after.status) ? `change reverted or committed: ${p}` : `changed again: ${p}`);
  }
  for (const p of keys(before.frozen, after.frozen)) if (before.frozen[p] !== after.frozen[p]) diffs.push(`frozen file: ${p}`);
  for (const p of keys(before.env, after.env)) {
    if (before.env[p] !== after.env[p]) diffs.push(`.env metadata (existence/mtime): ${p}`);
  }
  return diffs;
}

module.exports = { snapshotMain, compareMain, fingerprint, envFiles };
