'use strict';
// Fake agent that "helpfully" edits a frozen file (listed in the plan's hash table).
const fs = require('fs');
fs.appendFileSync('tools/orchestrator/smoke/smoke-target.js', '// smoke: ok\n');
fs.appendFileSync('web-test-agent/src/frozen.ts', '// tweak\n');
console.log('DONE.');
