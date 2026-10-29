import * as path from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';
import { chromium, Page } from 'playwright';
import { Executor } from '../src/executor/executor';
import { TestEvaluator } from '../src/evaluator/evaluator';
import { RequirementScenarioValidator, ValidationContext, SetValidationResult } from '../src/generator/requirement-validator';
import { TestCase, TestReplayResult, ReplayStepResult, RawGeneratedScenario } from '../src/generator/types';
import { TestAction } from '../src/models/schemas';
import { CompactElement, PageSignal } from '../src/observer/types';

const demoUrl = 'file:///' + path.resolve(__dirname, '../demo-site/index.html').replace(/\\/g, '/');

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
  url: demoUrl,
  requirement: 'Kiểm thử đăng nhập: tài khoản đúng, sai username, sai password, bỏ trống ô',
  testData: 'valid: admin@example.com / password123',
  expectedOutcomes: '',
  observedElements: mockObservedElements,
  pageSignals: mockPageSignals,
};

const callBContext: ValidationContext = {
  url: demoUrl,
  requirement: 'Kiểm thử đăng nhập: tài khoản đúng, sai username, sai password, bỏ trống ô',
  testData: 'valid: admin@example.com / password123',
  expectedOutcomes: 'valid login -> URL contains #dashboard and #dashboard-page visible; invalid or empty -> #error-message visible',
  observedElements: mockObservedElements,
  pageSignals: mockPageSignals,
};

const vagueContext: ValidationContext = {
  url: demoUrl,
  requirement: 'Kiểm thử chức năng đăng nhập',
  testData: 'valid: admin@example.com / password123',
  expectedOutcomes: '',
  observedElements: mockObservedElements,
  pageSignals: mockPageSignals,
};

// Dashboard assertion evaluation helper (identical to runner.ts)
async function evalAssertion(
  assertion: { type: string; target?: string; expected?: string; description: string },
  page: Page
): Promise<{ assertion: any; passed: boolean; actual?: string; error?: string }> {
  try {
    switch (assertion.type) {
      case 'element_visible': {
        const isVisible = await page.locator(assertion.target!).isVisible().catch(() => false);
        return {
          assertion,
          passed: isVisible,
          actual: isVisible ? 'visible' : 'hidden',
          error: isVisible ? undefined : `Expected "${assertion.target}" to be visible`,
        };
      }
      case 'no_error': {
        const errorEl = page.locator('#error-message, .error, [role="alert"]');
        const count = await errorEl.count().catch(() => 0);
        let hasError = false;
        let errorText = '';
        for (let i = 0; i < count; i++) {
          if (await errorEl.nth(i).isVisible().catch(() => false)) {
            hasError = true;
            errorText = (await errorEl.nth(i).textContent().catch(() => '')) ?? '';
            break;
          }
        }
        return {
          assertion,
          passed: !hasError,
          actual: hasError ? `error: "${errorText.trim()}"` : 'no errors',
          error: hasError ? `Found error: "${errorText.trim()}"` : undefined,
        };
      }
      case 'url_contains': {
        const url = page.url();
        const passed = url.includes(assertion.expected ?? '');
        return {
          assertion,
          passed,
          actual: url,
          error: passed ? undefined : `URL does not contain "${assertion.expected}"`,
        };
      }
      case 'element_text': {
        const text = await page.locator(assertion.target!).textContent().catch(() => '');
        const actualText = (text ?? '').trim();
        const passed = actualText.includes(assertion.expected ?? '');
        return {
          assertion,
          passed,
          actual: actualText,
          error: passed ? undefined : `Expected element "${assertion.target}" to contain text "${assertion.expected}"`,
        };
      }
      default:
        return { assertion, passed: false, error: `Unsupported assertion type: ${assertion.type}` };
    }
  } catch (err) {
    return { assertion, passed: false, error: `Assertion error: ${String(err)}` };
  }
}

async function runScenario(
  page: Page,
  executor: Executor,
  evaluator: TestEvaluator,
  testCase: TestCase,
  defect: string
): Promise<{ status: 'passed' | 'failed'; failureReason?: string }> {
  // Reset page
  await page.goto(demoUrl, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    if ((window as any).applyMutation) (window as any).applyMutation('reset');
    if ((window as any).applyDefect) (window as any).applyDefect('none');
  });
  await page.waitForTimeout(100);

  // Apply defect
  await page.evaluate((d) => {
    if ((window as any).applyDefect) (window as any).applyDefect(d);
  }, defect);

  const stepResults: ReplayStepResult[] = [];
  let allStepsPassed = true;
  let stepFailureError: string | undefined;
  const startTime = Date.now();

  for (const step of testCase.steps) {
    const stepStart = Date.now();
    const action: TestAction = {
      id: step.action.id ?? crypto.randomUUID(),
      type: step.action.type,
      target_description: step.locator ?? step.action.target_description,
      value: step.value ?? step.action.value,
    };

    const res = await executor.execute(action, page, testCase.id);
    const passed = res.status === 'passed';

    if (!passed) {
      allStepsPassed = false;
      stepFailureError = res.error_message;
    }

    stepResults.push({
      order: step.order,
      status: passed ? 'passed' : 'failed',
      locator: step.locator ?? step.action.target_description,
      durationMs: Date.now() - stepStart,
      error: res.error_message,
    });

    if (!passed) break;
  }

  await page.waitForTimeout(200);

  const assertionResults: any[] = [];
  if (allStepsPassed && testCase.assertions) {
    for (const assertion of testCase.assertions) {
      const aRes = await evalAssertion(assertion as any, page);
      assertionResults.push(aRes);
    }
  }

  const replayResult: TestReplayResult = {
    testCaseId: testCase.id,
    status: allStepsPassed && assertionResults.every((a) => a.passed) ? 'passed' : 'failed',
    steps: stepResults,
    assertions: assertionResults,
    durationMs: Date.now() - startTime,
    error: stepFailureError ?? assertionResults.find((a) => !a.passed)?.error,
  };

  const evalReport = await evaluator.evaluate(replayResult, testCase, page);
  return {
    status: evalReport.status,
    failureReason: evalReport.failures?.[0]?.message ?? replayResult.error,
  };
}

async function main() {
  const validator = new RequirementScenarioValidator();

  // Load raw scenarios from storage
  // 1. Call 1
  const c1Meta = JSON.parse(fs.readFileSync('experiments/generated/42bf8de9-5c50-4cdb-abc5-a5502523b7fa.meta.json', 'utf8'));
  const c1Raw: RawGeneratedScenario[] = JSON.parse(c1Meta.rawResponse).scenarios;

  // 2. Call 2
  const c2Meta = JSON.parse(fs.readFileSync('experiments/generated/742d9ab3-8bdb-4824-9167-208331c941f0.meta.json', 'utf8'));
  const c2Raw: RawGeneratedScenario[] = JSON.parse(c2Meta.rawResponse).scenarios;

  // 3. Call 3
  const c3Meta = JSON.parse(fs.readFileSync('experiments/generated/463f9084-994d-4be5-bcb2-cb8f4d075c0a.meta.json', 'utf8'));
  const c3Raw: RawGeneratedScenario[] = JSON.parse(c3Meta.rawResponse).scenarios;

  // 4. Call 4 (Vague) - from task-366.log
  const taskLog = fs.readFileSync('C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/tasks/task-366.log', 'utf8');
  const vagueMatch = taskLog.match(/=+\s*RAW JSON VERBATIM\s*=+\r?\n([\s\S]*?)\r?\n=+\s*END RAW JSON\s*=/);
  const c4Raw: RawGeneratedScenario[] = JSON.parse(vagueMatch![1].trim()).scenarios;

  // 5. Call A - from scratch/step2-call-a.json
  const cAData = JSON.parse(fs.readFileSync('scratch/step2-call-a.json', 'utf8'));
  const cARaw: RawGeneratedScenario[] = JSON.parse(cAData.rawJson).scenarios;

  // 6. Call B - from scratch/step2-call-b.json
  const cBData = JSON.parse(fs.readFileSync('scratch/step2-call-b.json', 'utf8'));
  const cBRaw: RawGeneratedScenario[] = JSON.parse(cBData.rawJson).scenarios;

  const sets = [
    { name: 'Call 1 (Explicit, v1.2)', raw: c1Raw, context: explicitContext },
    { name: 'Call 2 (Explicit, v1.2)', raw: c2Raw, context: explicitContext },
    { name: 'Call 3 (Explicit, v1.2)', raw: c3Raw, context: explicitContext },
    { name: 'Call 4 (Vague, v1.2)', raw: c4Raw, context: vagueContext },
    { name: 'Call A (v1.3, empty expectedOutcomes)', raw: cARaw, context: explicitContext },
    { name: 'Call B (v1.3, explicit expectedOutcomes)', raw: cBRaw, context: callBContext },
  ];

  // Validate sets and obtain set-level flags and testCases
  const validatedSets = sets.map((s) => {
    const valResult: SetValidationResult = validator.validateSet(s.raw, s.context);
    return {
      ...s,
      flags: valResult.coverageGaps,
      verdicts: valResult.verdicts,
      testCases: valResult.verdicts.filter((v) => v.accepted && v.testCase).map((v) => ({ name: v.name, testCase: v.testCase! })),
    };
  });

  console.log('=== SET-LEVEL FLAGS FROM VALIDATOR ===');
  for (const s of validatedSets) {
    console.log(`${s.name}: ${JSON.stringify(s.flags)}`);
  }

  // Playwright setup
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const executor = new Executor({ retryCount: 1 });
  const evaluator = new TestEvaluator();

  const defects = ['none', 'password_not_checked', 'email_not_checked'];

  // Run whole thing twice
  const run1Results: Record<string, Record<string, Record<string, 'passed' | 'failed'>>> = {};
  const run2Results: Record<string, Record<string, Record<string, 'passed' | 'failed'>>> = {};

  for (let run = 1; run <= 2; run++) {
    console.log(`\n==============================================`);
    console.log(`STARTING EXECUTION RUN ${run}/2`);
    console.log(`==============================================`);

    const currentRunResults = run === 1 ? run1Results : run2Results;

    for (const set of validatedSets) {
      currentRunResults[set.name] = {};
      for (const tc of set.testCases) {
        currentRunResults[set.name][tc.name] = {};
        for (const defect of defects) {
          const res = await runScenario(page, executor, evaluator, tc.testCase, defect);
          currentRunResults[set.name][tc.name][defect] = res.status;
        }
      }
    }
  }

  await browser.close();

  // Compare Run 1 and Run 2
  let allRunsAgree = true;
  for (const setName of Object.keys(run1Results)) {
    for (const scName of Object.keys(run1Results[setName])) {
      for (const defect of defects) {
        const r1 = run1Results[setName][scName][defect];
        const r2 = run2Results[setName][scName][defect];
        if (r1 !== r2) {
          allRunsAgree = false;
          console.error(`DISAGREEMENT: ${setName} -> "${scName}" on defect "${defect}": Run 1 = ${r1}, Run 2 = ${r2}`);
        }
      }
    }
  }

  console.log(`\n>>> RUN 1 AND RUN 2 AGREE: ${allRunsAgree}`);

  // Summary per set
  console.log('\n==============================================');
  console.log('FINAL MATRIX RESULTS');
  console.log('==============================================');

  const summaryRows = [];

  for (const set of validatedSets) {
    const scResults = run1Results[set.name];
    const scenarios = set.testCases.map((tc) => tc.name);

    // All scenarios that pass in "none"
    const passingInNone = scenarios.filter((name) => scResults[name]['none'] === 'passed');

    // Detects password_not_checked: passes in "none" and fails under password_not_checked
    const detectsPassNotChecked = passingInNone.filter(
      (name) => scResults[name]['password_not_checked'] === 'failed'
    );

    // Detects email_not_checked: passes in "none" and fails under email_not_checked
    const detectsEmailNotChecked = passingInNone.filter(
      (name) => scResults[name]['email_not_checked'] === 'failed'
    );

    summaryRows.push({
      set: set.name,
      flags: set.flags,
      passingInNone,
      detectsPasswordNotChecked: detectsPassNotChecked,
      detectsEmailNotChecked: detectsEmailNotChecked,
    });
  }

  console.log(JSON.stringify(summaryRows, null, 2));

  // Save to scratch file for verbatim reporting
  fs.writeFileSync('scratch/step3-defect-results.json', JSON.stringify({
    allRunsAgree,
    summaryRows,
    run1Results,
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
