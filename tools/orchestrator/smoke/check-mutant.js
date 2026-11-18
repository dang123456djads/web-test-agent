#!/usr/bin/env node
'use strict';
// ============================================================
// Mutation check: a test file must FAIL when the code it claims to test is broken.
// Run in the worktree from the repository root:
//   node tools/orchestrator/smoke/check-mutant.js --file <src/…/x.ts> --find "<exact text>" \
//        --replace "<text>" --test <tests/…/y.test.ts>
// (paths relative to web-test-agent/). Steps: the test passes on the real code; the
// exact text (which must occur exactly once) is replaced; the test must now fail;
// the original file is restored byte for byte (checked) whatever happens.
// Reads no secret.
// ============================================================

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
const testFile = get('--test');
const jestConfig = get('--jest-config'); // optional: e.g. jest.ui-e2e.config.ts for an e2e the default config ignores
if (!file || !find || !testFile) {
  console.log('usage: --file <src file> --find "<text>" --replace "<text>" --test <test file>');
  process.exit(2);
}
const PROJECT = path.join(process.cwd(), 'web-test-agent');
const abs = path.join(PROJECT, file);
const original = fs.readFileSync(abs);
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const text = original.toString('utf-8');
const count = text.split(find).length - 1;
if (count !== 1) {
  console.log(`FAIL the text to mutate occurs ${count} time(s) in ${file} (must be exactly 1)`);
  process.exit(1);
}
const jest = () =>
  spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['jest', ...(jestConfig ? ['-c', jestConfig, '--runInBand'] : []), testFile], { cwd: PROJECT, encoding: 'utf-8', shell: process.platform === 'win32', timeout: 5 * 60_000 });
const summary = (r) => (`${r.stderr}\n${r.stdout}`.split(/\r?\n/).find((l) => /^Tests:/.test(l)) ?? `exit ${r.status}`).trim();

let ok = true;
const real = jest();
console.log(`real code:    ${summary(real)}`);
if (real.status !== 0) {
  console.log('FAIL the test does not pass on the real code');
  ok = false;
} else {
  try {
    fs.writeFileSync(abs, text.replace(find, replace));
    const mutant = jest();
    console.log(`mutated code: ${summary(mutant)}`);
    if (mutant.status === 0) {
      console.log(`FAIL the test still passes with "${find}" replaced by "${replace}" in ${file}: it does not detect this defect`);
      ok = false;
    }
  } finally {
    fs.writeFileSync(abs, original);
  }
}
if (hash(fs.readFileSync(abs)) !== hash(original)) {
  console.log(`FAIL ${file} was not restored`);
  ok = false;
}
console.log(ok ? 'mutation check: passed (the test detects the mutant)' : 'mutation check: FAILED');
process.exit(ok ? 0 : 1);
