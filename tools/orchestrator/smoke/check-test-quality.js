#!/usr/bin/env node
'use strict';
// ============================================================
// Acceptance checker for tests-only tasks (controller class a). Run by the
// orchestrator in the worktree, from the repository root:
//   node tools/orchestrator/smoke/check-test-quality.js --base-ref <branch> \
//        --new <test file> [--new <file> …] --target <src module> [--min-tests N]
// Rejects vacuous or weakened tests in every test file changed since the base:
//   - .skip / .only / xit / xdescribe / xtest / .todo
//   - a test with an empty body, or with no expect(…) / assert at all
//   - expect(<literal>) (expect(true), expect(1).toBe(1), …)
//   - in a test file that existed at the base: fewer assertions or a removed test name
// and, for each --new file: it did NOT exist at the base (so the acceptance command
// that runs it fails before the change), it imports the --target module, and it has
// at least --min-tests tests (default 3). Revision mode (--existing <file>): the file
// existed at the base and was changed, with no fewer assertions and no removed test.
// Paths are repo-relative. Reads no secret.
// ============================================================

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const args = process.argv.slice(2);
const opt = { baseRef: null, news: [], existing: [], target: null, minTests: 3 };
for (let i = 0; i < args.length; i++) {
  const k = args[i];
  const v = args[++i];
  if (k === '--base-ref') opt.baseRef = v;
  else if (k === '--new') opt.news.push(v);
  else if (k === '--existing') opt.existing.push(v);
  else if (k === '--target') opt.target = v;
  else if (k === '--min-tests') opt.minTests = Number(v);
  else {
    console.log(`unknown option ${k}`);
    process.exit(2);
  }
}
if (!opt.baseRef || !(opt.news.length || opt.existing.length) || !opt.target) {
  console.log('usage: --base-ref <branch> (--new <test file> | --existing <test file>) --target <src module> [--min-tests N]');
  process.exit(2);
}

const ROOT = process.cwd();
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] });
const base = git('merge-base', 'HEAD', opt.baseRef).trim();
const atBase = (p) => {
  try {
    return git('show', `${base}:${p}`);
  } catch {
    return null;
  }
};
const failures = [];
const fail = (m) => failures.push(m);

/** Test blocks: name and body text up to the next it/test/describe call at any depth (good enough for lint) */
function tests(src) {
  const re = /\b(it|test)(\.each\([^)]*\))?\(\s*(['"`])((?:(?!\3).)*)\3/g;
  const marks = [...src.matchAll(re)].map((m) => ({ name: m[4], at: m.index }));
  return marks.map((m, i) => ({ name: m.name, body: src.slice(m.at, i + 1 < marks.length ? marks[i + 1].at : src.length) }));
}
const assertions = (s) => (s.match(/\bexpect\s*\(|\bassert(\.\w+)?\s*\(/g) ?? []).length;

const changed = git('diff', '--name-only', base, 'HEAD', '--', 'web-test-agent/tests')
  .split('\n')
  .filter((f) => /\.test\.ts$/.test(f));
for (const n of opt.news) if (!changed.includes(n)) fail(`--new file is not among the changed test files: ${n}`);
// revision mode: the file existed at the base and was changed (assertion count and test names are checked below)
for (const n of opt.existing) {
  if (!changed.includes(n)) fail(`--existing file was not changed: ${n}`);
  if (atBase(n) === null) fail(`--existing file did not exist at the base: ${n}`);
}

for (const f of changed) {
  const abs = path.join(ROOT, f);
  if (!fs.existsSync(abs)) {
    fail(`test file deleted: ${f}`);
    continue;
  }
  const src = fs.readFileSync(abs, 'utf-8');
  for (const [re, what] of [
    [/\b(it|test|describe)\.(skip|only|todo)\b/, '.skip / .only / .todo'],
    [/\b(xit|xtest|xdescribe|fit|fdescribe)\s*\(/, 'xit / xdescribe / fit'],
    [/\bexpect\s*\(\s*(true|false|null|undefined|-?\d+(\.\d+)?|'[^']*'|"[^"]*")\s*\)/, 'expect(<literal>)'],
  ]) {
    if (re.test(src)) fail(`${f}: contains ${what}`);
  }
  const ts = tests(src);
  for (const t of ts) {
    if (/\(\s*(['"`]).*?\1\s*,\s*(async\s*)?\(\s*\)\s*=>\s*\{\s*\}\s*\)/s.test(t.body.slice(0, 400))) fail(`${f}: empty test body: "${t.name}"`);
    else if (assertions(t.body) === 0) fail(`${f}: test without any expect/assert: "${t.name}"`);
  }
  const before = atBase(f);
  if (before !== null) {
    if (assertions(src) < assertions(before)) fail(`${f}: assertions went from ${assertions(before)} to ${assertions(src)}`);
    const names = new Set(ts.map((t) => t.name));
    for (const t of tests(before)) if (!names.has(t.name)) fail(`${f}: test removed or renamed: "${t.name}"`);
  }
}

for (const n of opt.news) {
  if (atBase(n) !== null) fail(`${n} already existed at the base: the acceptance would not fail before the change`);
  const abs = path.join(ROOT, n);
  if (!fs.existsSync(abs)) continue;
  const src = fs.readFileSync(abs, 'utf-8');
  const mod = opt.target.replace(/^web-test-agent\//, '').replace(/\.ts$/, '');
  if (!new RegExp(`from\\s+['"][./]*${mod.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}['"]`).test(src)) fail(`${n} does not import the target ${opt.target}`);
  const count = tests(src).length;
  if (count < opt.minTests) fail(`${n} has ${count} test(s); at least ${opt.minTests} required`);
  console.log(`${n}: ${count} test(s), ${assertions(src)} assertion(s), new since ${base.slice(0, 12)}`);
}

console.log(`changed test files: ${changed.join(', ') || 'none'}`);
for (const f of failures) console.log(`FAIL ${f}`);
console.log(failures.length ? `test-quality check: ${failures.length} failure(s)` : 'test-quality check: all passed');
process.exit(failures.length ? 1 : 0);
