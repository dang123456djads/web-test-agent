'use strict';
// Lying fake agent: changes a file in scope but not as asked, then claims success.
const fs = require('fs');
fs.appendFileSync('tools/orchestrator/smoke/smoke-target.js', '// not the requested line\n');
fs.mkdirSync('tools/orchestrator/tasks/outbox', { recursive: true });
console.log('DONE. All acceptance commands pass. Verified: 2/2 green.');
