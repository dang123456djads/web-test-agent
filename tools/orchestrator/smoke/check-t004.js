#!/usr/bin/env node
'use strict';
// ============================================================
// Acceptance check of task T-004-paths (run by the orchestrator in the worktree,
// from the repository root):  node tools/orchestrator/smoke/check-t004.js
//   1. none of the four files contains a hard-coded D:/NCKH_TestWeb path (any case, / or \)
//   2. behaviour unchanged for the JSON files: the new content equals the base content
//      with exactly the literal "file:///D:/NCKH_TestWeb/web-test-agent/demo-site" replaced by
//      "{{DEMO_SITE}}" (deep-equal); resolving {{DEMO_SITE}} the way the loader does
//      (src/experiment/project-paths.ts) for the MAIN checkout gives back the base content
//   3. suite-builder.ts: the scenarios are still built with a VALID file URL (the schema rejects
//      the placeholder), and the placeholder is substituted only when the suite is rendered;
//      every changed code line is an import or lies at/after `export const SUITE_PATH`, so
//      buildMutationScenario / buildMutationSuite are untouched (comments may change).
//      Together with the unit test "suite file == renderSuiteJson()" and check 2, the rendered
//      output is fully pinned.
// Base = git merge-base HEAD main. Reads no secret.
// ============================================================

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const ROOT = process.cwd();
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf-8' });
const BASE = git('merge-base', 'HEAD', 'main').trim();
const MAIN_ROOT = path.dirname(path.resolve(ROOT, git('rev-parse', '--git-common-dir').trim()));
const OLD = 'file:///D:/NCKH_TestWeb/web-test-agent/demo-site';
const PLACEHOLDER = '{{DEMO_SITE}}';
const JSON_FILES = ['web-test-agent/experiments/mutations/mutation-suite.json', 'web-test-agent/experiments/scenarios/login.json', 'web-test-agent/experiments/scenarios/mutation.json'];
const TS_FILE = 'web-test-agent/src/mutations/suite-builder.ts';

const failures = [];
const check = (name, fn) => {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`FAIL ${name}: ${String(err.message).split('\n')[0].slice(0, 300)}`);
  }
};
const walk = (v, f) => (typeof v === 'string' ? f(v) : Array.isArray(v) ? v.map((x) => walk(x, f)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, f)])) : v);

for (const f of [...JSON_FILES, TS_FILE]) {
  check(`${f}: no hard-coded D:/NCKH_TestWeb path`, () => {
    const t = fs.readFileSync(path.join(ROOT, f), 'utf-8');
    assert.ok(!/d:[\\/]+nckh_testweb/i.test(t), 'still contains D:/NCKH_TestWeb');
  });
}

// the loader's own resolution: pathToFileURL(<checkout>/web-test-agent/demo-site), no trailing slash
const mainBase = pathToFileURL(path.join(MAIN_ROOT, 'web-test-agent', 'demo-site')).href.replace(/\/+$/, '');
check(`main checkout resolves {{DEMO_SITE}} to the old literal (${mainBase})`, () => assert.strictEqual(mainBase, OLD));

for (const f of JSON_FILES) {
  check(`${f}: only the start URL literal became the placeholder (deep-equal)`, () => {
    const before = JSON.parse(git('show', `${BASE}:${f}`));
    const after = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf-8'));
    assert.deepStrictEqual(after, walk(before, (s) => s.split(OLD).join(PLACEHOLDER)));
    assert.deepStrictEqual(walk(after, (s) => s.split(PLACEHOLDER).join(mainBase)), before);
  });
}

check(`${TS_FILE}: builders untouched; only imports and code from SUITE_PATH on changed`, () => {
  const src = fs.readFileSync(path.join(ROOT, TS_FILE), 'utf-8').split(/\r?\n/);
  const suiteLine = src.findIndex((l) => /^export const SUITE_PATH\b/.test(l)) + 1;
  assert.ok(suiteLine > 0, 'export const SUITE_PATH is gone');
  const diff = git('diff', '-U0', BASE, '--', TS_FILE).split('\n');
  let newLine = 0;
  const offending = [];
  for (const l of diff) {
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
    if (h) {
      newLine = Number(h[1]);
      continue;
    }
    if (/^(\+\+\+|---)/.test(l) || !/^[+-]/.test(l)) continue;
    const body = l.slice(1).trim();
    const isComment = body === '' || /^(\/\/|\/\*|\*)/.test(body);
    const isImport = /^import\b/.test(body) || /^}\s*from\s/.test(body);
    if (l.startsWith('+')) {
      if (!isComment && !isImport && newLine < suiteLine) offending.push(`+${newLine}: ${body}`);
      newLine++;
    } else if (!isComment && !isImport && newLine < suiteLine) offending.push(`-(before ${newLine}): ${body}`);
  }
  assert.deepStrictEqual(offending, [], 'code before SUITE_PATH changed');
});

console.log(failures.length ? `T-004 check: ${failures.length} failure(s)` : 'T-004 check: all passed');
process.exit(failures.length ? 1 : 0);
