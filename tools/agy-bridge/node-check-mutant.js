#!/usr/bin/env node
'use strict';
// tools/agy-bridge/node-check-mutant.js – mutation check for node:test files (tools/**), where
// tools/orchestrator/smoke/check-mutant.js (jest, web-test-agent/ only) cannot run.
// NOTE: the team-agy gate (tools/orchestrator/lib/adapters/team.js mutationGate) only looks for the string
// "check-mutant.js" in an acceptance command; this script passes it because its file name contains that string.
// Session copy used in supervisor session 1 (2026-11-24), SHA-256 before these header lines were added:
//   398e362877e1b365ef0fba3c319ea428c13e54a7ae9e759704bee47a2d8d83ab
// Mutation check for node:test files (same idea as tools/orchestrator/smoke/check-mutant.js, which is jest-only):
//   node node-mutant.js --file <repo-relative source> --find "<exact text>" --replace "<text>" --test <repo-relative test>
// Run from the repository root (a task worktree). Steps: the test passes on the real source; the exact text
// (must occur exactly once) is replaced; the test must now FAIL; the source is restored byte for byte.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const a = process.argv.slice(2);
const get = (k) => {
  const i = a.indexOf(k);
  return i >= 0 ? a[i + 1] : null;
};
const file = get('--file');
const find = get('--find');
const replace = get('--replace') ?? '';
const test = get('--test');
if (!file || !find || !test) {
  console.log('usage: --file <src> --find "<text>" --replace "<text>" --test <test file>');
  process.exit(2);
}
const abs = path.resolve(file);
const original = fs.readFileSync(abs);
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const count = original.toString('utf-8').split(find).length - 1;
if (count !== 1) {
  console.log(`FAIL the text to mutate occurs ${count} time(s) in ${file} (must be exactly 1)`);
  process.exit(1);
}
// a clean env: inside a node:test run, NODE_TEST_CONTEXT would make the child report to the parent instead of exiting non-zero
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;
const runTest = () => spawnSync(process.execPath, ['--test', test], { encoding: 'utf-8', timeout: 300_000, env: childEnv });
const before = runTest();
if (before.status !== 0) {
  console.log(`FAIL ${test} does not pass on the real ${file} (exit ${before.status})`);
  process.exit(1);
}
let after;
try {
  fs.writeFileSync(abs, original.toString('utf-8').replace(find, replace));
  after = runTest();
} finally {
  fs.writeFileSync(abs, original);
}
if (hash(fs.readFileSync(abs)) !== hash(original)) {
  console.log(`FAIL ${file} was not restored byte for byte`);
  process.exit(1);
}
if (after.status === 0) {
  console.log(`FAIL the mutant survived: ${test} still passes with "${find}" -> "${replace}" in ${file}`);
  process.exit(1);
}
console.log(`PASS the mutant was killed: ${test} fails with "${find}" -> "${replace}" in ${file}; source restored`);
