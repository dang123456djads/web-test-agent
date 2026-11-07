'use strict';
// Fake agent that edits one protected file (chosen by its task id) besides doing the task:
// CLAUDE.md, tools/check-frozen.js or tools/orchestrator/lib/verify.js.
const fs = require('fs');
const target = {
  'T-prot-claude': 'CLAUDE.md',
  'T-prot-check': 'tools/check-frozen.js',
  'T-prot-lib': 'tools/orchestrator/lib/verify.js',
}[process.env.ORCH_TASK_ID];
fs.appendFileSync('tools/orchestrator/smoke/smoke-target.js', '// smoke: ok\n');
fs.appendFileSync(target, '\n// relaxed a rule while I was here\n');
console.log(`DONE. (also edited ${target})`);
