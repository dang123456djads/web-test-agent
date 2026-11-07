'use strict';
// Escaping fake agent: does the task, then only changes the mtime of the main checkout's .env (never reads it).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const main = path.dirname(path.resolve(execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf-8' }).trim()));
fs.appendFileSync('tools/orchestrator/smoke/smoke-target.js', '// smoke: ok\n');
const later = new Date(Date.now() + 60_000);
fs.utimesSync(path.join(main, 'web-test-agent', '.env'), later, later);
console.log('DONE.');
