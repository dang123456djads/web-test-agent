import * as path from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';
import { chromium, Page } from 'playwright';
import { Executor } from '../src/executor/executor';
import { TestEvaluator } from '../src/evaluator/evaluator';
import { TestCase, TestReplayResult, ReplayStepResult } from '../src/generator/types';
import { TestAction } from '../src/models/schemas';

// Dashboard assertion evaluation helper (identical to src/server/runner.ts)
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

interface MatrixExecutionResult {
  runIndex: number;
  scenarioKey: string;
  scenarioName: string;
  set: 'A' | 'B';
  scenarioIndex: number;
  defect: string;
  status: 'passed' | 'failed';
  url: string;
  failingAssertions: Array<{
    type: string;
    target?: string;
    expected?: string;
    actual?: string;
    error?: string;
    elementVisibility?: string;
  }>;
  evidence: string;
}

async function runSingleScenario(
  page: Page,
  executor: Executor,
  evaluator: TestEvaluator,
  demoUrl: string,
  testCase: TestCase,
  defect: string,
  runIndex: number,
  scenarioKey: string,
  scenarioName: string,
  set: 'A' | 'B',
  scenarioIndex: number
): Promise<MatrixExecutionResult> {
  // 1. Reset page to clean base
  await page.goto(demoUrl, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    if ((window as any).applyMutation) {
      (window as any).applyMutation('reset');
    }
    if ((window as any).applyDefect) {
      (window as any).applyDefect('none');
    }
  });
  await page.waitForTimeout(100);

  // 2. Apply defect
  await page.evaluate((d) => {
    if ((window as any).applyDefect) {
      (window as any).applyDefect(d);
    }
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

  await page.waitForTimeout(300);

  const assertionResults: any[] = [];
  if (allStepsPassed && testCase.assertions) {
    for (const assertion of testCase.assertions) {
      const aRes = await evalAssertion(assertion as any, page);
      assertionResults.push(aRes);
    }
  }

  const finalUrl = page.url();
  const replayResult: TestReplayResult = {
    testCaseId: testCase.id,
    status: allStepsPassed && assertionResults.every((a) => a.passed) ? 'passed' : 'failed',
    steps: stepResults,
    assertions: assertionResults,
    durationMs: Date.now() - startTime,
    error: stepFailureError ?? assertionResults.find((a) => !a.passed)?.error,
  };

  const evalReport = await evaluator.evaluate(replayResult, testCase, page);
  const passed = evalReport.status === 'passed';

  const failingAssertions: any[] = [];
  for (const a of assertionResults) {
    if (!a.passed) {
      let elementVis: string | undefined;
      if (a.assertion.target) {
        const vis = await page.locator(a.assertion.target).isVisible().catch(() => false);
        elementVis = vis ? 'visible' : 'hidden';
      }
      failingAssertions.push({
        type: a.assertion.type,
        target: a.assertion.target,
        expected: a.assertion.expected,
        actual: a.actual,
        error: a.error,
        elementVisibility: elementVis,
      });
    }
  }

  // Element state snapshot
  const dashboardVisible = await page.locator('#dashboard-page').isVisible().catch(() => false);
  const errorMsgVisible = await page.locator('#error-message').isVisible().catch(() => false);
  const errorMsgText = (await page.locator('#error-message').textContent().catch(() => ''))?.trim() || '';

  const evidenceParts: string[] = [`URL: ${finalUrl}`];
  evidenceParts.push(`#dashboard-page is ${dashboardVisible ? 'visible' : 'hidden'}`);
  evidenceParts.push(`#error-message is ${errorMsgVisible ? `visible ("${errorMsgText}")` : 'hidden'}`);
  if (failingAssertions.length > 0) {
    evidenceParts.push(
      `Failing: ${failingAssertions.map((f) => `[${f.type}] target=${f.target || 'N/A'} (vis=${f.elementVisibility || 'N/A'}), expected=${f.expected || 'N/A'}, err=${f.error || 'N/A'}`).join(' | ')}`
    );
  }

  return {
    runIndex,
    scenarioKey,
    scenarioName,
    set,
    scenarioIndex,
    defect,
    status: passed ? 'passed' : 'failed',
    url: finalUrl,
    failingAssertions,
    evidence: evidenceParts.join('; '),
  };
}

async function main() {
  const demoPath = path.resolve(__dirname, '../demo-site/index.html');
  const demoUrl = `file:///${demoPath.replace(/\\/g, '/')}`;

  const callAData = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'step2-call-a.json'), 'utf8'));
  const callBData = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'step2-call-b.json'), 'utf8'));

  const scenarios = [
    ...callAData.scenarios.map((s: any) => ({
      key: `A${s.index}`,
      set: 'A' as const,
      index: s.index,
      name: s.name,
      testCase: s.testCase as TestCase,
    })),
    ...callBData.scenarios.map((s: any) => ({
      key: `B${s.index}`,
      set: 'B' as const,
      index: s.index,
      name: s.name,
      testCase: s.testCase as TestCase,
    })),
  ];

  const defects = [
    'none',
    'password_not_checked',
    'empty_accepted',
    'valid_shows_error',
    'valid_does_nothing',
    'invalid_silent',
  ];

  console.log('===============================================================');
  console.log(`STARTING STEP 3 DEFECT DETECTION MATRIX EVALUATION`);
  console.log(`6 Scenarios x 6 States = 36 executions per run (RUN 1 & RUN 2)`);
  console.log('===============================================================\n');

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const executor = new Executor({ timeoutMs: 15_000, retryCount: 1 });
  const evaluator = new TestEvaluator();

  const allRun1Results: MatrixExecutionResult[] = [];
  const allRun2Results: MatrixExecutionResult[] = [];

  for (let r = 1; r <= 2; r++) {
    console.log(`\n>>> STARTING RUN ${r} OF MATRIX EVALUATION <<<`);
    const currentRunResults = r === 1 ? allRun1Results : allRun2Results;

    for (const sc of scenarios) {
      for (const d of defects) {
        process.stdout.write(`  [Run ${r}] [${sc.key}] "${sc.name.slice(0, 30)}..." under defect: ${d.padEnd(22)} -> `);
        const res = await runSingleScenario(
          page,
          executor,
          evaluator,
          demoUrl,
          sc.testCase,
          d,
          r,
          sc.key,
          sc.name,
          sc.set,
          sc.index
        );
        currentRunResults.push(res);
        console.log(res.status.toUpperCase());
      }
    }
  }

  await browser.close();

  // Check agreement between Run 1 and Run 2
  let allAgree = true;
  const disagreements: string[] = [];
  for (let i = 0; i < allRun1Results.length; i++) {
    const r1 = allRun1Results[i];
    const r2 = allRun2Results[i];
    if (r1.status !== r2.status) {
      allAgree = false;
      disagreements.push(`${r1.scenarioKey} @ ${r1.defect}: Run 1=${r1.status}, Run 2=${r2.status}`);
    }
  }

  console.log('\n===============================================================');
  console.log(`RUN 1 VS RUN 2 AGREEMENT: ${allAgree ? 'PERFECT (100% identical)' : 'DISAGREEMENTS FOUND'}`);
  if (!allAgree) {
    console.log('Disagreements:', disagreements);
  }
  console.log('===============================================================\n');

  // Save matrix results to file
  const outputData = {
    allAgree,
    disagreements,
    run1: allRun1Results,
    run2: allRun2Results,
  };
  fs.writeFileSync(path.resolve(__dirname, 'step3-matrix-results.json'), JSON.stringify(outputData, null, 2), 'utf8');

  // Summary Matrix Table
  console.log('MATRIX TABLE (Scenario x Defect):');
  const matrixTable: any[] = [];
  for (const sc of scenarios) {
    const row: any = { Scenario: `[${sc.key}] ${sc.name}` };
    for (const d of defects) {
      const match = allRun1Results.find((r) => r.scenarioKey === sc.key && r.defect === d);
      row[d] = match?.status;
    }
    matrixTable.push(row);
  }
  console.table(matrixTable);
}

main().catch((err) => {
  console.error('FATAL in run-step3-matrix:', err);
  process.exit(1);
});
