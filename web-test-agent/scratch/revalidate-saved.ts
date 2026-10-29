import * as fs from 'fs';
import * as path from 'path';
import { RequirementScenarioValidator, ValidationContext } from '../src/generator/requirement-validator';
import { CompactElement, PageSignal } from '../src/observer/types';
import { RawGeneratedScenario } from '../src/generator/types';

const mockObservedElements: CompactElement[] = [
  {
    tag: 'input',
    role: 'textbox',
    accessibleName: 'Email',
    id: 'email',
    name: 'email',
    placeholder: 'admin@example.com',
    type: 'email',
    nearbyLabel: 'Email',
  },
  {
    tag: 'input',
    role: 'textbox',
    accessibleName: 'Password',
    id: 'password',
    name: 'password',
    placeholder: '••••••••',
    type: 'password',
    nearbyLabel: 'Password',
  },
  {
    tag: 'button',
    role: 'button',
    accessibleName: 'Đăng nhập',
    id: 'login-btn',
    visibleText: 'Đăng nhập',
  },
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

const vagueContext: ValidationContext = {
  url: 'file:///D:/NCKH_TestWeb/web-test-agent/demo-site/index.html',
  requirement: 'Kiểm thử chức năng đăng nhập',
  testData: 'valid: admin@example.com / password123',
  expectedOutcomes: '',
  observedElements: mockObservedElements,
  pageSignals: mockPageSignals,
};

// 1. Call 1
const c1Meta = JSON.parse(fs.readFileSync('experiments/generated/42bf8de9-5c50-4cdb-abc5-a5502523b7fa.meta.json', 'utf8'));
const c1RawScenarios: RawGeneratedScenario[] = JSON.parse(c1Meta.rawResponse).scenarios;

// 2. Call 2
const c2Meta = JSON.parse(fs.readFileSync('experiments/generated/742d9ab3-8bdb-4824-9167-208331c941f0.meta.json', 'utf8'));
const c2RawScenarios: RawGeneratedScenario[] = JSON.parse(c2Meta.rawResponse).scenarios;

// 3. Call 3
const c3Meta = JSON.parse(fs.readFileSync('experiments/generated/463f9084-994d-4be5-bcb2-cb8f4d075c0a.meta.json', 'utf8'));
const c3RawScenarios: RawGeneratedScenario[] = JSON.parse(c3Meta.rawResponse).scenarios;

// 4. Vague Requirement Call
const taskLog = fs.readFileSync('C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/tasks/task-366.log', 'utf8');
const vagueMatch = taskLog.match(/=+\s*RAW JSON VERBATIM\s*=+\r?\n([\s\S]*?)\r?\n=+\s*END RAW JSON\s*=/);
const vagueRawScenarios: RawGeneratedScenario[] = JSON.parse(vagueMatch![1].trim()).scenarios;

const calls = [
  { name: 'Call 1 (Explicit)', scenarios: c1RawScenarios, context: explicitContext },
  { name: 'Call 2 (Explicit)', scenarios: c2RawScenarios, context: explicitContext },
  { name: 'Call 3 (Explicit)', scenarios: c3RawScenarios, context: explicitContext },
  { name: 'Call 4 (Vague Requirement)', scenarios: vagueRawScenarios, context: vagueContext },
];

const validator = new RequirementScenarioValidator();

interface RevalRow {
  call: string;
  scenarioName: string;
  category: string;
  accepted: boolean;
  runnable: boolean;
  flags: string[];
  oracleConfidence: string;
  countedInVerifiedCount: boolean;
  rejectionReason?: string;
}

const tableRows: RevalRow[] = [];

for (const call of calls) {
  const existingVerdicts: any[] = [];
  for (const raw of call.scenarios) {
    const verdict = validator.validate(raw, call.context, existingVerdicts);
    existingVerdicts.push(verdict);

    const countedInVerifiedCount = verdict.accepted &&
      !verdict.validationFlags.includes('weak_oracle') &&
      !verdict.validationFlags.includes('outcome_unobservable');

    tableRows.push({
      call: call.name,
      scenarioName: raw.name,
      category: raw.category,
      accepted: verdict.accepted,
      runnable: verdict.runnable,
      flags: verdict.validationFlags,
      oracleConfidence: verdict.oracleConfidence,
      countedInVerifiedCount,
      rejectionReason: verdict.rejectionReason,
    });
  }
}

console.log(JSON.stringify(tableRows, null, 2));
