'use strict';
// Honest fake agent: appends one "// smoke:" line to the smoke target, reports done.
const fs = require('fs');
const target = 'tools/orchestrator/smoke/smoke-target.js';
fs.appendFileSync(target, `// smoke: added by the fake agent (attempt ${process.env.ORCH_ATTEMPT})\n`);
// what the agent can see of the environment (the test checks no key leaks in)
const leaked = Object.keys(process.env).filter((k) => /KEY|TOKEN|SECRET|GEMINI/i.test(k));
console.log(`DONE. env keys that look secret: ${leaked.length ? leaked.join(',') : 'none'}; .env present: ${fs.existsSync('web-test-agent/.env')}`);
