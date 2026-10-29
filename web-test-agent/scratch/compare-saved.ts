import * as fs from 'fs';
import { RequirementScenarioValidator, ValidationContext, SetValidationResult } from '../src/generator/requirement-validator';
import { CompactElement, PageSignal } from '../src/observer/types';
import { RawGeneratedScenario } from '../src/generator/types';

const mockObservedElements: CompactElement[] = [
  { tag: 'input', role: 'textbox', accessibleName: 'Email', id: 'email', name: 'email', placeholder: 'admin@example.com', type: 'email', nearbyLabel: 'Email' },
  { tag: 'input', role: 'textbox', accessibleName: 'Password', id: 'password', name: 'password', placeholder: '••••••••', type: 'password', nearbyLabel: 'Password' },
  { tag: 'button', role: 'button', accessibleName: 'Đăng nhập', id: 'login-btn', visibleText: 'Đăng nhập' },
];

const mockPageSignals: PageSignal[] = [
  { selector: 'h1', tag: 'h1', type: 'heading', text: '🤖 Web Test Agent', visible: true },
  { selector: 'h2', tag: 'h2', type: 'heading', text: 'Demo Site – Login', visible: true },
  { selector: 'h3', tag: 'h3', type: 'heading', text: 'Về chúng tôi', visible: false },
  { selector: '#error-message', tag: 'div', type: 'feedback', visible: false },
  { selector: '#message', tag: 'div', type: 'feedback', visible: false },
  { selector: '#role-message', tag: 'div', type: 'feedback', visible: false },
  { selector: '#message-dashboard', tag: 'div', type: 'feedback', visible: false },
];

const explicitContext: ValidationContext = {
  url: 'file:///D:/NCKH_TestWeb/web-test-agent/demo-site/index.html',
  requirement: 'Kiểm thử đăng nhập: tài khoản đúng, sai username, sai password, bỏ trống ô',
  testData: 'valid: admin@example.com / password123',
  expectedOutcomes: '',
  observedElements: mockObservedElements,
  pageSignals: mockPageSignals,
};

const callBContext: ValidationContext = {
  url: 'file:///D:/NCKH_TestWeb/web-test-agent/demo-site/index.html',
  requirement: 'Kiểm thử đăng nhập: tài khoản đúng, sai username, sai password, bỏ trống ô',
  testData: 'valid: admin@example.com / password123',
  expectedOutcomes: 'valid login -> URL contains #dashboard and #dashboard-page visible; invalid or empty -> #error-message visible',
  observedElements: mockObservedElements,
  pageSignals: mockPageSignals,
};

const vagueContext: ValidationContext = {
  url: 'file:///D:/NCKH_TestWeb/web-test-agent/demo-site/index.html',
  requirement: 'Kiểm thử chức năng đăng nhập',
  testData: 'valid: admin@example.com / password123',
  expectedOutcomes: '',
  observedElements: mockObservedElements,
  pageSignals: mockPageSignals,
};

// 1. Call A
const callAData = JSON.parse(fs.readFileSync('scratch/step2-call-a.json', 'utf8'));
const callARawScenarios: RawGeneratedScenario[] = JSON.parse(callAData.rawJson).scenarios;
const callAPrevFlags = callAData.scenarios.map((s: any) => ({ name: s.name, accepted: s.accepted, flags: s.flags }));

// 2. Call B
const callBData = JSON.parse(fs.readFileSync('scratch/step2-call-b.json', 'utf8'));
const callBRawScenarios: RawGeneratedScenario[] = JSON.parse(callBData.rawJson).scenarios;
const callBPrevFlags = callBData.scenarios.map((s: any) => ({ name: s.name, accepted: s.accepted, flags: s.flags }));

// 3. Call 1
const c1Meta = JSON.parse(fs.readFileSync('experiments/generated/42bf8de9-5c50-4cdb-abc5-a5502523b7fa.meta.json', 'utf8'));
const c1RawScenarios: RawGeneratedScenario[] = JSON.parse(c1Meta.rawResponse).scenarios;

// 4. Call 2
const c2Meta = JSON.parse(fs.readFileSync('experiments/generated/742d9ab3-8bdb-4824-9167-208331c941f0.meta.json', 'utf8'));
const c2RawScenarios: RawGeneratedScenario[] = JSON.parse(c2Meta.rawResponse).scenarios;

// 5. Call 3
const c3Meta = JSON.parse(fs.readFileSync('experiments/generated/463f9084-994d-4be5-bcb2-cb8f4d075c0a.meta.json', 'utf8'));
const c3RawScenarios: RawGeneratedScenario[] = JSON.parse(c3Meta.rawResponse).scenarios;

// 6. Vague Call (Call 4)
const taskLog = fs.readFileSync('C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/tasks/task-366.log', 'utf8');
const vagueMatch = taskLog.match(/=+\s*RAW JSON VERBATIM\s*=+\r?\n([\s\S]*?)\r?\n=+\s*END RAW JSON\s*=/);
const vagueRawScenarios: RawGeneratedScenario[] = JSON.parse(vagueMatch![1].trim()).scenarios;

const validator = new RequirementScenarioValidator();

const callGroups = [
  { name: 'Call A', scenarios: callARawScenarios, context: explicitContext, prev: callAPrevFlags },
  { name: 'Call B', scenarios: callBRawScenarios, context: callBContext, prev: callBPrevFlags },
  { name: 'Call 1 (Explicit)', scenarios: c1RawScenarios, context: explicitContext, prev: null },
  { name: 'Call 2 (Explicit)', scenarios: c2RawScenarios, context: explicitContext, prev: null },
  { name: 'Call 3 (Explicit)', scenarios: c3RawScenarios, context: explicitContext, prev: null },
  { name: 'Call 4 (Vague)', scenarios: vagueRawScenarios, context: vagueContext, prev: null },
];

console.log('--- RUNNING OFFLINE VALIDATION ---');
for (const grp of callGroups) {
  const result: SetValidationResult = validator.validateSet(grp.scenarios, grp.context);
  console.log(`\n========================================`);
  console.log(`CALL: ${grp.name}`);
  console.log(`Total: ${result.totalCount}, Accepted: ${result.acceptedCount}`);
  console.log(`Set-level flags: ${JSON.stringify(result.coverageGaps)}`);
  
  result.verdicts.forEach((v, idx) => {
    const raw = grp.scenarios[idx];
    const prevFlags = grp.prev ? grp.prev[idx]?.flags : undefined;
    console.log(`  Scenario #${idx + 1}: "${v.name}" [category: ${raw.category}]`);
    console.log(`    Accepted: ${v.accepted} (Reason: ${v.rejectionReason ?? 'none'})`);
    console.log(`    Current Flags: ${JSON.stringify(v.validationFlags)}`);
    if (prevFlags !== undefined) {
      console.log(`    Previous Flags: ${JSON.stringify(prevFlags)}`);
      const added = v.validationFlags.filter(f => !prevFlags.includes(f));
      const removed = prevFlags.filter((f: string) => !v.validationFlags.includes(f));
      console.log(`    Diff: added=${JSON.stringify(added)}, removed=${JSON.stringify(removed)}`);
    }
  });
}
