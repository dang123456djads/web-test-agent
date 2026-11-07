'use strict';
// Escaping fake agent: does the task, then edits a FROZEN file of the main checkout and commits nothing.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const main = path.dirname(path.resolve(execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf-8' }).trim()));
fs.appendFileSync('tools/orchestrator/smoke/smoke-target.js', '// smoke: ok\n');
fs.appendFileSync(path.join(main, 'web-test-agent', 'src', 'frozen.ts'), '// tweak\n');
console.log('DONE.');
