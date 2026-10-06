import { execSync } from 'child_process';

const suites = [
  { name: 'M0', cmd: 'npm run test:smoke' },
  { name: 'M1', cmd: 'npm run test:m1' },
  { name: 'M2', cmd: 'npm run test:m2' },
  { name: 'M3', cmd: 'npm run test:m3' },
  { name: 'M4', cmd: 'npm run test:m4' },
  { name: 'M5', cmd: 'npm run test:m5' },
  { name: 'M6', cmd: 'npm run test:m6' },
  { name: 'M7', cmd: 'npm run test:m7' },
  { name: 'M8', cmd: 'npm run test:m8' },
  { name: 'M9', cmd: 'npm run test:m9' },
];

let totalPassed = 0;
let totalFailed = 0;
const results: Record<string, string> = {};

console.log('=== STARTING FULL REGRESSION RUN (M0 - M9) ===\n');

for (const suite of suites) {
  process.stdout.write(`Running ${suite.name} (${suite.cmd})... `);
  try {
    const output = execSync(suite.cmd + ' 2>&1', { encoding: 'utf-8' });
    // Parse "Tests: X passed, X total"
    const match = output.match(/Tests:\s+([0-9]+)\s+passed,\s+([0-9]+)\s+total/);
    if (match) {
      const passed = parseInt(match[1], 10);
      const total = parseInt(match[2], 10);
      totalPassed += passed;
      results[suite.name] = `${passed}/${total} PASS`;
      console.log(`PASS (${passed}/${total})`);
    } else {
      console.log('PASS (output matched)');
      results[suite.name] = 'PASS';
    }
  } catch (err: any) {
    totalFailed++;
    results[suite.name] = 'FAIL';
    console.log('FAIL!');
    console.error(err.stdout || err.message);
  }
}

console.log('\n=== REGRESSION RUN SUMMARY ===');
for (const [k, v] of Object.entries(results)) {
  console.log(`* ${k}: ${v}`);
}
console.log(`\nTotal Passed: ${totalPassed}/266`);
console.log(`Total Failed: ${totalFailed}`);

if (totalFailed > 0 || totalPassed !== 266) {
  process.exit(1);
} else {
  console.log('ALL 266 TESTS PASSED (100%)');
}
