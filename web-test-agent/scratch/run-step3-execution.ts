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

async function main() {
  const demoPath = path.resolve(__dirname, '../demo-site/index.html');
  const demoUrl = `file:///${demoPath.replace(/\\/g, '/')}`;

  const callAData = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'step2-call-a.json'), 'utf8'));
  const callBData = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'step2-call-b.json'), 'utf8'));

  const scenariosToRun = [
    ...callAData.scenarios.filter((s: any) => s.accepted).map((s: any) => ({ ...s, call: 'Call A' })),
    ...callBData.scenarios.filter((s: any) => s.accepted).map((s: any) => ({ ...s, call: 'Call B' })),
  ];

  console.log(`\n===============================================================`);
  console.log(`TOTAL ACCEPTED SCENARIOS TO EXECUTE: ${scenariosToRun.length}`);
  console.log(`===============================================================\n`);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const executor = new Executor({ timeoutMs: 15_000, retryCount: 1 });
  const evaluator = new TestEvaluator();

  const results: any[] = [];

  for (let i = 0; i < scenariosToRun.length; i++) {
    const item = scenariosToRun[i];
    const testCase: TestCase = item.testCase;

    console.log(`\n---------------------------------------------------------------`);
    console.log(`[${i + 1}/${scenariosToRun.length}] Running ${item.call} Scenario ${item.index}: "${item.name}"`);
    console.log(`Validator: accepted=${item.accepted}, conf=${item.confidence}, tier=${item.verifiedTier}, flags=[${item.flags.join(', ')}]`);

    // Reset page between scenarios
    await page.goto(demoUrl, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      if ((window as any).applyMutation) {
        (window as any).applyMutation('reset');
      }
    });
    await page.waitForTimeout(500);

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

      console.log(`  Executing step ${step.order}: ${action.type} on "${action.target_description}" (value: "${action.value || ''}")`);
      const res = await executor.execute(action, page, testCase.id);
      const passed = res.status === 'passed';

      if (!passed) {
        allStepsPassed = false;
        stepFailureError = res.error_message;
        console.log(`  -> STEP FAILED: ${res.error_message}`);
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

    // Wait for DOM to settle after actions
    await page.waitForTimeout(600);

    // Evaluate assertions through dashboard evaluation path
    const assertionResults: any[] = [];
    if (allStepsPassed && testCase.assertions) {
      for (const assertion of testCase.assertions) {
        const aRes = await evalAssertion(assertion as any, page);
        assertionResults.push(aRes);
        console.log(`  Assertion: ${assertion.type} | passed=${aRes.passed} | actual=${aRes.actual} | error=${aRes.error || 'none'}`);
      }
    }

    const durationMs = Date.now() - startTime;
    const finalUrl = page.url();

    const replayResult: TestReplayResult = {
      testCaseId: testCase.id,
      status: allStepsPassed && assertionResults.every((a) => a.passed) ? 'passed' : 'failed',
      steps: stepResults,
      assertions: assertionResults,
      durationMs,
      error: stepFailureError ?? assertionResults.find((a) => !a.passed)?.error,
    };

    const evalReport = await evaluator.evaluate(replayResult, testCase, page);
    const passed = evalReport.status === 'passed';

    // Collect element evidence for dashboard / error containers
    const errorMsgVisible = await page.locator('#error-message').isVisible().catch(() => false);
    const errorMsgText = (await page.locator('#error-message').textContent().catch(() => ''))?.trim() || '';
    const dashboardPageVisible = await page.locator('#dashboard-page').isVisible().catch(() => false);

    const evidenceParts: string[] = [`URL: ${finalUrl}`];
    if (dashboardPageVisible) {
      evidenceParts.push(`#dashboard-page is visible`);
    } else {
      evidenceParts.push(`#dashboard-page is hidden`);
    }
    if (errorMsgVisible) {
      evidenceParts.push(`#error-message is visible ("${errorMsgText}")`);
    } else {
      evidenceParts.push(`#error-message is hidden`);
    }

    for (const a of assertionResults) {
      if (!a.passed) {
        evidenceParts.push(`FAILED assertion [${a.assertion.type}]: ${a.error}`);
      }
    }

    const row = {
      call: item.call,
      scenarioIndex: item.index,
      scenarioName: item.name,
      category: item.category,
      validatorAccepted: item.accepted,
      validatorConfidence: item.confidence,
      validatorTier: item.verifiedTier,
      validatorFlags: item.flags,
      actualRunStatus: passed ? 'passed' : 'failed',
      actualRunPassed: passed,
      evidence: evidenceParts.join('; '),
      url: finalUrl,
      errorMsgVisible,
      errorMsgText,
      dashboardPageVisible,
      assertionResults,
    };

    results.push(row);
    console.log(`  -> RESULT: ${row.actualRunStatus.toUpperCase()}`);
    console.log(`  -> EVIDENCE: ${row.evidence}`);
  }

  await browser.close();

  fs.writeFileSync(path.resolve(__dirname, 'step3-execution-results.json'), JSON.stringify(results, null, 2), 'utf8');

  console.log('\n===============================================================');
  console.log('STEP 3 EXECUTION SUMMARY TABLE:');
  console.log('===============================================================');
  console.table(
    results.map((r) => ({
      Scenario: `[${r.call}] ${r.scenarioName}`,
      Validator: `acc=${r.validatorAccepted}, conf=${r.validatorConfidence}, tier=${r.validatorTier}`,
      'Actual Run': r.actualRunStatus,
      Evidence: r.evidence,
    }))
  );
}

main().catch((err) => {
  console.error('FATAL in run-step3-execution:', err);
  process.exit(1);
});
