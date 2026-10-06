import * as path from 'path';
import { PageManager } from '../src/executor/page-manager';
import { Executor } from '../src/executor/executor';
import { TestAction } from '../src/models/schemas';

const DEMO_URL = `file:///${path.resolve(process.cwd(), 'demo-site', 'index.html').replace(/\\/g, '/')}`;

async function main() {
  console.log('=== STARTING GAP 1: BEFORE/AFTER BASELINE EXECUTION VERIFICATION ===\n');
  const pageManager = new PageManager({ headless: true });
  const executor = new Executor({ timeoutMs: 5000, retryCount: 1 });
  const page = await pageManager.launch();

  const scenarios = [
    {
      type: 'id',
      target: '#login-btn',
      locator: '#login-btn',
      actionType: 'click' as const,
      description: 'Submit button (ID selector)',
    },
    {
      type: 'class',
      target: '#login-btn',
      locator: '#login-page .btn-primary',
      actionType: 'click' as const,
      description: 'Submit button (Class selector)',
    },
    {
      type: 'aria-label',
      target: '#login-btn',
      locator: 'button[aria-label="Đăng nhập"]',
      actionType: 'click' as const,
      description: 'Submit button (Aria-label selector)',
    },
    {
      type: 'placeholder',
      target: '#email',
      locator: 'input[placeholder="admin@example.com"]',
      actionType: 'fill' as const,
      value: 'admin@example.com',
      description: 'Email field (Placeholder selector)',
    },
    {
      type: 'text',
      target: '#login-btn',
      locator: 'button:has-text("Đăng nhập")',
      actionType: 'click' as const,
      description: 'Submit button (Text selector)',
    },
  ];

  try {
    for (const sc of scenarios) {
      console.log(`--- Testing Scenario Variant: ${sc.type.toUpperCase()} (${sc.description}) ---`);
      
      // 1. Reset demo-site to clean state
      await page.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => (window as any).applyMutation('reset'));

      // 2. BEFORE MUTATION: Execute baseline action -> must PASS
      const beforeAction: TestAction = {
        id: `act-before-${sc.type}`,
        type: sc.actionType,
        target_description: sc.locator,
        value: sc.value,
      };
      const beforeResult = await executor.execute(beforeAction, page);
      console.log(`[BEFORE] Locator: "${sc.locator}"`);
      console.log(`         Execution status = ${beforeResult.status} (expected: passed)`);
      if (beforeResult.status !== 'passed') {
        throw new Error(`[BEFORE FAILED] Base locator "${sc.locator}" failed on unmutated page: ${beforeResult.error_message}`);
      }

      // Reset page before applying mutation
      await page.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => (window as any).applyMutation('reset'));

      // 3. APPLY MUTATION
      await page.evaluate(
        ({ type, target }) => (window as any).applyMutation(type, target),
        { type: sc.type, target: sc.target }
      );

      // 4. AFTER MUTATION: Execute SAME baseline action -> must FAIL
      const afterAction: TestAction = {
        id: `act-after-${sc.type}`,
        type: sc.actionType,
        target_description: sc.locator,
        value: sc.value,
      };
      const afterResult = await executor.execute(afterAction, page);
      console.log(`[AFTER]  Locator: "${sc.locator}"`);
      console.log(`         Execution status = ${afterResult.status} (expected: failed)`);
      if (afterResult.status !== 'failed') {
        throw new Error(`[AFTER FAILED] Locator "${sc.locator}" unexpectedly passed after ${sc.type} mutation!`);
      }
      console.log(`Result: PASS (Before=PASSED, After=FAILED)\n`);
    }

    console.log('>>> ALL 5 SCENARIO VARIANTS VERIFIED: BEFORE=PASSED & AFTER=FAILED <<<');
  } finally {
    await pageManager.close();
  }
}

main().catch((err) => {
  console.error('Smoke test error:', err);
  process.exit(1);
});
