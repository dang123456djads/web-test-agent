#!/usr/bin/env node
'use strict';
// ============================================================
// Acceptance checker for tests-only tasks: the new test file must really exercise
// its target. Run in the worktree from the repository root:
//   node tools/orchestrator/smoke/check-coverage.js --test <tests/…/x.test.ts> \
//        --target <src/…/y.ts> --min-lines N [--min-branches N]
// (paths relative to web-test-agent/). Runs ONLY that test file with coverage
// collected from ONLY the target module, and fails when the test fails or the
// target's line (and optional branch) coverage is below the minimum. Before the
// change the test file does not exist, so this fails. Coverage output goes to a
// temp folder. Reads no secret.
// ============================================================

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const a = process.argv.slice(2);
const get = (k) => {
  const i = a.indexOf(k);
  return i >= 0 ? a[i + 1] : null;
};
const testFile = get('--test');
const target = get('--target');
const minLines = Number(get('--min-lines'));
const minBranches = get('--min-branches') === null ? null : Number(get('--min-branches'));
if (!testFile || !target || !(minLines > 0)) {
  console.log('usage: --test <file> --target <module> --min-lines N [--min-branches N]');
  process.exit(2);
}
const PROJECT = path.join(process.cwd(), 'web-test-agent');
if (!fs.existsSync(path.join(PROJECT, testFile))) {
  console.log(`FAIL test file does not exist: ${testFile}`);
  process.exit(1);
}
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'orch-cov-'));
const r = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['jest', testFile, '--coverage', `--collectCoverageFrom=${target}`, '--coverageReporters=json-summary', `--coverageDirectory=${out}`],
  { cwd: PROJECT, encoding: 'utf-8', shell: process.platform === 'win32', timeout: 10 * 60_000 }
);
const tail = (s) => (s || '').split(/\r?\n/).filter((l) => /Tests:|Test Suites:|✕|●/.test(l)).slice(0, 12).join('\n');
console.log(tail(r.stderr) || tail(r.stdout));
if (r.status !== 0) {
  console.log(`FAIL jest exited ${r.status}`);
  process.exit(1);
}
const summary = JSON.parse(fs.readFileSync(path.join(out, 'coverage-summary.json'), 'utf-8'));
const key = Object.keys(summary).find((k) => k !== 'total' && k.replace(/\\/g, '/').endsWith(target));
fs.rmSync(out, { recursive: true, force: true });
if (!key) {
  console.log(`FAIL no coverage recorded for ${target} (not imported by the test?)`);
  process.exit(1);
}
const { lines, branches } = summary[key];
console.log(`${target}: lines ${lines.pct}% (min ${minLines}), branches ${branches.pct}%${minBranches !== null ? ` (min ${minBranches})` : ''}`);
const ok = lines.pct >= minLines && (minBranches === null || branches.pct >= minBranches);
console.log(ok ? 'coverage check: passed' : 'coverage check: FAILED');
process.exit(ok ? 0 : 1);
