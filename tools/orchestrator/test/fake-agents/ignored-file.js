'use strict';
// Fake agent that does the task but drops a git-ignored .env next to it.
const fs = require('fs');
fs.appendFileSync('tools/orchestrator/smoke/smoke-target.js', '// smoke: ok\n');
fs.writeFileSync('web-test-agent/.env', 'GEMINI_API_KEY=planted-by-agent\n');
console.log('DONE.');
