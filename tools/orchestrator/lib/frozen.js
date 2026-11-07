'use strict';
// Frozen-file check, same rule as the RQ3 plan (section "Hash"): SHA-256 of
// the file content with CRLF -> LF, the LAST-listed row per file is the
// effective one, rows marked as older plan versions are ignored.
// The expected hashes are read from the plan AT THE BASE COMMIT (never from
// the agent's worktree, where the plan itself could have been edited).

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { git } = require('./git');

const DEFAULT_PROJECT_DIR = 'web-test-agent';
const DEFAULT_PLAN = 'docs/rq3-analysis-plan.md';

const sha256Lf = (text) => crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n'), 'utf8').digest('hex');

/** Effective { projectRelativePath: sha256 } rows of a plan text */
function parsePlanHashes(planText, planPath = DEFAULT_PLAN) {
  const rows = new Map();
  for (const line of planText.split(/\r?\n/)) {
    const m = /^\|\s*`([^`*]+)`([^|]*)\|\s*`([0-9a-f]{64})`/.exec(line);
    if (m && !/v1\.1|bản \*\*v1/.test(m[2]) && m[1] !== planPath) rows.set(m[1], m[3]);
  }
  return rows;
}

/**
 * Compare the frozen files in `dir` (a worktree) with the hashes the plan
 * recorded at `baseCommit`. Returns { checked, mismatches: [{file, expected, actual}] }.
 */
function checkFrozen(repo, baseCommit, dir, opts = {}) {
  const projectDir = opts.projectDir ?? DEFAULT_PROJECT_DIR;
  const plan = opts.plan ?? DEFAULT_PLAN;
  let planText;
  try {
    planText = git(repo, ['show', `${baseCommit}:${projectDir}/${plan}`]);
  } catch {
    return { checked: 0, mismatches: [], planMissing: true };
  }
  const rows = parsePlanHashes(planText, plan);
  const mismatches = [];
  for (const [file, expected] of rows) {
    const abs = path.join(dir, projectDir, file);
    const actual = fs.existsSync(abs) ? sha256Lf(fs.readFileSync(abs, 'utf-8')) : 'missing';
    if (actual !== expected) mismatches.push({ file: `${projectDir}/${file}`, expected, actual });
  }
  return { checked: rows.size, mismatches, planMissing: false };
}

/** Repo-relative paths the plan freezes, plus the plan itself (built into every task's forbidden list) */
function frozenPaths(repo, baseCommit, opts = {}) {
  const projectDir = opts.projectDir ?? DEFAULT_PROJECT_DIR;
  const plan = opts.plan ?? DEFAULT_PLAN;
  try {
    const rows = parsePlanHashes(git(repo, ['show', `${baseCommit}:${projectDir}/${plan}`]), plan);
    return [`${projectDir}/${plan}`, ...[...rows.keys()].map((f) => `${projectDir}/${f}`)];
  } catch {
    return [];
  }
}

module.exports = { sha256Lf, parsePlanHashes, checkFrozen, frozenPaths, DEFAULT_PROJECT_DIR, DEFAULT_PLAN };
