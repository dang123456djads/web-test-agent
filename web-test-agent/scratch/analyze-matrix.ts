import * as fs from 'fs';
import * as path from 'path';

const data = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'step3-matrix-results.json'), 'utf8'));

console.log('--- ALL FAILURES DETAIL ---');
for (const r of data.run1) {
  if (r.status === 'failed') {
    console.log(`[${r.scenarioKey}] "${r.scenarioName}" under defect: ${r.defect}`);
    console.log(`  URL: ${r.url}`);
    for (const fa of r.failingAssertions) {
      console.log(`  Failing Assertion: [${fa.type}] target="${fa.target || ''}" (vis=${fa.elementVisibility || 'N/A'}), expected="${fa.expected || ''}", actual="${fa.actual || ''}", error="${fa.error || ''}"`);
    }
    console.log(`  Evidence: ${r.evidence}`);
    console.log('');
  }
}

console.log('--- DEFECT DETECTION BY SET ---');
const defects = [
  'password_not_checked',
  'empty_accepted',
  'valid_shows_error',
  'valid_does_nothing',
  'invalid_silent',
];

for (const d of defects) {
  const setAFails = data.run1.filter((r: any) => r.set === 'A' && r.defect === d && r.status === 'failed');
  const setBFails = data.run1.filter((r: any) => r.set === 'B' && r.defect === d && r.status === 'failed');
  const detectedA = setAFails.length > 0;
  const detectedB = setBFails.length > 0;
  const detectedUnion = detectedA || detectedB;

  console.log(`Defect: ${d}`);
  console.log(`  Detected by Set A: ${detectedA ? 'YES' : 'NO'} (${setAFails.map((r: any) => r.scenarioKey).join(', ') || 'none'})`);
  console.log(`  Detected by Set B: ${detectedB ? 'YES' : 'NO'} (${setBFails.map((r: any) => r.scenarioKey).join(', ') || 'none'})`);
  console.log(`  Detected by Union: ${detectedUnion ? 'YES' : 'NO'}`);
}
