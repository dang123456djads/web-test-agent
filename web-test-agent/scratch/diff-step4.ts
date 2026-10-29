import * as fs from 'fs';
import * as path from 'path';

const logPath = 'C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/tasks/task-261.log';
const content = fs.readFileSync(logPath, 'utf-8');

const raw1Match = content.match(/--- CALL 1 ---[\s\S]*?RAW JSON:\r?\n([\s\S]*?)\r?\n--- CALL 2 ---/);
const raw2Match = content.match(/--- CALL 2 ---[\s\S]*?RAW JSON:\r?\n([\s\S]*?)\r?\n--- CALL 3 ---/);
const raw3Match = content.match(/--- CALL 3 ---[\s\S]*?RAW JSON:\r?\n([\s\S]*?)\r?\n================== DIFF/);

const c1 = JSON.parse(raw1Match![1]).scenarios;
const c2 = JSON.parse(raw2Match![1]).scenarios;
const c3 = JSON.parse(raw3Match![1]).scenarios;

console.log('=== SCENARIO NAMES ACROSS CALLS ===');
for (let i = 0; i < 4; i++) {
  console.log(`\nScenario ${i + 1}:`);
  console.log(`  Call 1: name="${c1[i].name}" (cat: ${c1[i].category})`);
  console.log(`  Call 2: name="${c2[i].name}" (cat: ${c2[i].category})`);
  console.log(`  Call 3: name="${c3[i].name}" (cat: ${c3[i].category})`);
  console.log('  Steps comparison:');
  console.log(`    C1 steps: ${c1[i].steps.map((s: any) => `${s.action.type}(${s.action.target_description}, val="${s.action.value || ''}")`).join(' -> ')}`);
  console.log(`    C2 steps: ${c2[i].steps.map((s: any) => `${s.action.type}(${s.action.target_description}, val="${s.action.value || ''}")`).join(' -> ')}`);
  console.log(`    C3 steps: ${c3[i].steps.map((s: any) => `${s.action.type}(${s.action.target_description}, val="${s.action.value || ''}")`).join(' -> ')}`);
  console.log('  Assertions comparison:');
  console.log(`    C1 assertions: ${JSON.stringify(c1[i].assertions)}`);
  console.log(`    C2 assertions: ${JSON.stringify(c2[i].assertions)}`);
  console.log(`    C3 assertions: ${JSON.stringify(c3[i].assertions)}`);
}
