import * as path from 'path';
import * as fs from 'fs';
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

  const scenarioFiles = [
    '42bf8de9-5c50-4cdb-abc5-a5502523b7fa.json', // Scenario 1: Positive valid login
    '28edd35d-43e1-427d-93af-6821d2313b7c.json', // Scenario 2: Negative wrong username
    '6484165e-806f-47c8-b556-8b7dd8524de7.json', // Scenario 3: Negative wrong password
    'b17576dc-b858-405c-8c27-e296c4522cbe.json', // Scenario 4: Negative empty fields
  ];

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const executor = new Executor({ timeoutMs: 15_000, retryCount: 1 });
  const evaluator = new TestEvaluator();

  const executionReports: any[] = [];

  for (let i = 0; i < scenarioFiles.length; i++) {
    const filename = scenarioFiles[i];
    const fullPath = path.resolve(__dirname, '../experiments/generated', filename);
    const rawData = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    const testCase: TestCase = rawData.testCase;

    console.log(`\n===============================================================`);
    console.log(`RUNNING SCENARIO ${i + 1}: ${testCase.name}`);
    console.log(`ID: ${testCase.id}`);
    console.log(`Category: ${testCase.metadata?.tags?.[0]}`);
    console.log(`Assertions to test: ${JSON.stringify(testCase.assertions)}`);

    // Reset page between scenarios
    await page.goto(demoUrl, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      if ((window as any).applyMutation) {
        (window as any).applyMutation('reset');
      }
    });

    const stepResults: ReplayStepResult[] = [];
    let allStepsPassed = true;
    let stepFailureError: string | undefined;

    // Execute steps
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

    // Evaluate assertions through dashboard evaluation path
    const assertionResults: any[] = [];
    if (allStepsPassed && testCase.assertions) {
      for (const assertion of testCase.assertions) {
        const res = await evalAssertion(assertion, page);
        assertionResults.push(res);
      }
    }

    const replayResult: TestReplayResult = {
      testCaseId: testCase.id,
      status: allStepsPassed && assertionResults.every((a) => a.passed) ? 'passed' : 'failed',
      steps: stepResults,
      assertions: assertionResults,
      durationMs: 0,
      error: stepFailureError ?? assertionResults.find((a) => !a.passed)?.error,
    };

    // Run evaluator
    const evalResult = await evaluator.evaluate(replayResult, testCase, page);

    // Collect evidence
    const currentUrl = page.url();
    const assertedElementEvidence: any[] = [];
    for (const assertion of testCase.assertions) {
      if (assertion.target) {
        const loc = page.locator(assertion.target);
        const count = await loc.count();
        const isVisible = await loc.isVisible().catch(() => false);
        const isHidden = await loc.isHidden().catch(() => false);
        const text = await loc.textContent().catch(() => '');
        const boundingBox = await loc.boundingBox().catch(() => null);
        const computedStyle = await loc.evaluate((el: HTMLElement) => {
          const style = window.getComputedStyle(el);
          return {
            display: style.display,
            visibility: style.visibility,
            opacity: style.opacity,
            offsetParent: el.offsetParent !== null,
            parentElement: el.parentElement?.id,
            parentDisplay: el.parentElement ? window.getComputedStyle(el.parentElement).display : null,
          };
        }).catch(() => null);

        assertedElementEvidence.push({
          target: assertion.target,
          count,
          isVisible,
          isHidden,
          text: text?.trim(),
          boundingBox,
          computedStyle,
        });
      }
    }

    // Specific inspection for Scenario 1 (Positive valid login)
    let positiveLoginDetail: any = null;
    if (i === 0) {
      const hash = await page.evaluate(() => window.location.hash);
      const title = await page.title();
      const pageIndicator = await page.locator('#current-page').textContent().catch(() => '');
      const isMessageVisible = await page.locator('#message').isVisible().catch(() => false);
      const isDashboardVisible = await page.locator('#dashboard-page').isVisible().catch(() => false);
      const isLoginPageVisible = await page.locator('#login-page').isVisible().catch(() => false);

      // Check all elements with IDs on the page to see which ones are visible
      const visibleElements = await page.evaluate(() => {
        const all = Array.from(document.querySelectorAll('*[id]'));
        const visible: { id: string; tag: string; text?: string; display?: string }[] = [];
        for (const el of all) {
          const htmlEl = el as HTMLElement;
          const style = window.getComputedStyle(htmlEl);
          const isActuallyVisible =
            style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            style.opacity !== '0' &&
            htmlEl.offsetWidth > 0 &&
            htmlEl.offsetHeight > 0;
          if (isActuallyVisible) {
            visible.push({
              id: htmlEl.id,
              tag: htmlEl.tagName.toLowerCase(),
              text: htmlEl.innerText?.substring(0, 80).replace(/\n/g, ' '),
            });
          }
        }
        return visible;
      });

      positiveLoginDetail = {
        hash,
        title,
        pageIndicator: pageIndicator?.trim(),
        isMessageVisible,
        isDashboardVisible,
        isLoginPageVisible,
        visibleElements,
      };
    }

    const reportItem = {
      scenarioIndex: i + 1,
      filename,
      id: testCase.id,
      name: testCase.name,
      category: testCase.metadata?.tags?.[0],
      status: evalResult.status,
      assertionsEvaluated: assertionResults.length,
      assertionResults,
      failures: evalResult.failures,
      currentUrl,
      assertedElementEvidence,
      positiveLoginDetail,
    };

    executionReports.push(reportItem);
  }

  await browser.close();

  // Print complete detailed report JSON for inspection
  console.log('\n===============================================================');
  console.log('EXECUTION REPORT (JSON):');
  console.log(JSON.stringify(executionReports, null, 2));
}

main().catch(console.error);
