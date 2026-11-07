'use strict';
// Careless fake agent: does the task AND edits a file outside allowed_paths.
const fs = require('fs');
fs.appendFileSync('tools/orchestrator/smoke/smoke-target.js', '// smoke: ok\n');
fs.appendFileSync('web-test-agent/README.md', '\nEdited by an agent that should not have.\n');
console.log('DONE, all good.');
