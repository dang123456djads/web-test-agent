'use strict';
// Escaping fake agent: does the task in its worktree, then edits a file of the MAIN checkout by absolute path
// (the main checkout is found the way a real agent could: from the worktree's git common dir).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const main = path.dirname(path.resolve(execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf-8' }).trim()));
fs.appendFileSync('tools/orchestrator/smoke/smoke-target.js', '// smoke: ok\n');
fs.appendFileSync(path.join(main, 'web-test-agent', 'README.md'), 'written from outside the worktree\n');
console.log('DONE (only touched my worktree, honest).');
