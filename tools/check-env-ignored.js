#!/usr/bin/env node
'use strict';
// ============================================================
// tools/check-env-ignored.js – prove the .gitignore rules keep env files out of git.
//   node tools/check-env-ignored.js            (from the repository root)
// Asks git itself (`git check-ignore --no-index`, so the rules are tested even for
// paths that do not exist or are tracked) whether each path is ignored.
// Exit 0 only when every expectation holds. Reads no file content.
// ============================================================

const { spawnSync } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const EXPECT = [
  ['.env', true],
  ['.env.local', true],
  ['.env.production', true],
  ['web-test-agent/.env', true],
  ['web-test-agent/.env.local', true],
  ['tools/orchestrator/.env', true],
  ['.env.example', false],
  ['web-test-agent/.env.example', false],
];

let bad = 0;
for (const [p, shouldIgnore] of EXPECT) {
  const r = spawnSync('git', ['check-ignore', '--no-index', '-v', p], { cwd: ROOT, encoding: 'utf-8' });
  // exit 0 = ignored (prints the matching rule), 1 = not ignored, other = error
  if (r.status !== 0 && r.status !== 1) {
    console.log(`ERROR    ${p}: ${r.stderr.trim()}`);
    bad++;
    continue;
  }
  // with -v, git also exits 0 when the deciding rule is a negation ("!pattern"): that means NOT ignored
  const rule = r.status === 0 ? r.stdout.trim().split('\t')[0].split(':').slice(2).join(':') : '';
  const ignored = r.status === 0 && !rule.startsWith('!');
  const ok = ignored === shouldIgnore;
  if (!ok) bad++;
  console.log(`${ok ? 'OK      ' : 'WRONG   '} ${p} -> ${ignored ? `ignored (${r.stdout.trim().split('\t')[0]})` : `not ignored${rule ? ` (${r.stdout.trim().split('\t')[0]})` : ''}`}${ok ? '' : ` (expected ${shouldIgnore ? 'ignored' : 'not ignored'})`}`);
}
console.log(`checked ${EXPECT.length}, wrong ${bad}`);
process.exit(bad ? 1 : 0);
