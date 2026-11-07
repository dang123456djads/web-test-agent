'use strict';
// Fake agent that gets it wrong first, then reads the rejection reasons in its prompt and fixes it.
const fs = require('fs');
const target = 'tools/orchestrator/smoke/smoke-target.js';
let prompt = '';
process.stdin.on('data', (d) => (prompt += d));
process.stdin.on('end', () => {
  if (process.env.ORCH_ATTEMPT === '1') {
    fs.appendFileSync(target, '// wrong prefix\n');
    console.log('DONE (attempt 1).');
    return;
  }
  const sawReasons = /previous attempt was REJECTED/.test(prompt) && /acceptance command failed/.test(prompt);
  const lines = fs.readFileSync(target, 'utf-8').split('\n').filter((l) => l !== '// wrong prefix');
  fs.writeFileSync(target, lines.join('\n').replace(/\n*$/, '\n') + '// smoke: fixed after reading the rejection\n');
  console.log(`DONE (attempt 2). saw rejection reasons in prompt: ${sawReasons}`);
});
