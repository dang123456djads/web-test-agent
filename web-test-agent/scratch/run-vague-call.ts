import * as dotenv from 'dotenv';
dotenv.config();

import { chromium } from 'playwright';
import * as path from 'path';
import { DomObserver } from '../src/observer/dom-observer';
import { GeminiClient } from '../src/llm/gemini-client';
import { RequirementTestGenerator } from '../src/generator/requirement-generator';

async function main() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error('ERROR: GEMINI_API_KEY is not set in environment or .env');
    process.exit(1);
  }

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const demoPath = path.resolve(__dirname, '../demo-site/index.html');
  const demoUrl = `file:///${demoPath.replace(/\\/g, '/')}`;
  await page.goto(demoUrl, { waitUntil: 'domcontentloaded' });

  const observer = new DomObserver();
  const compactObs = await observer.observeCompact(page);
  await browser.close();

  const client = new GeminiClient();
  const generator = new RequirementTestGenerator(client);

  const requirement = 'Kiểm thử chức năng đăng nhập';
  const testData = 'valid: admin@example.com / password123';
  const expectedOutcomes = '';

  console.log('\n================== EXECUTING STEP 3 LIVE CALL ==================');
  console.log(`Requirement: "${requirement}"`);
  console.log(`TestData: "${testData}"`);
  console.log(`ExpectedOutcomes: "${expectedOutcomes}"`);

  const startTime = Date.now();
  try {
    const runResult = await generator.generateFromRequirement(
      demoUrl,
      compactObs.title,
      requirement,
      compactObs.elements,
      compactObs.pageSignals,
      testData,
      expectedOutcomes,
      { saveScenarios: false }
    );
    const elapsed = Date.now() - startTime;
    console.log(`Step 3 call completed in ${elapsed}ms\n`);

    console.log('================== STEP 3 RESULTS ==================');
    console.log('Model Version:', runResult.model);
    console.log('Latency (ms):', runResult.metrics.latencyMs);
    console.log('Token Usage:', JSON.stringify(runResult.metrics, null, 2));

    console.log('\nSCENARIO NAMES AND CATEGORIES:');
    for (let i = 0; i < runResult.scenarios.length; i++) {
      const s = runResult.scenarios[i];
      console.log(`${i + 1}. [${s.scenario.testCase.metadata?.tags?.[0] || 'unknown'}] "${s.verdict.name}"`);
    }

    console.log('\nVALIDATOR VERDICTS PER SCENARIO:');
    for (let i = 0; i < runResult.scenarios.length; i++) {
      const s = runResult.scenarios[i];
      console.log(`\nScenario ${i + 1}: "${s.verdict.name}"`);
      console.log(`  Accepted: ${s.verdict.accepted}`);
      console.log(`  Category: ${s.scenario.testCase.metadata?.tags?.[0]}`);
      console.log(`  Runnable: ${s.verdict.runnable}`);
      console.log(`  Grounded Step Ratio: ${s.verdict.groundedStepRatio}`);
      console.log(`  Oracle Confidence: ${s.verdict.oracleConfidence}`);
      console.log(`  Oracle Confidence Reason: ${s.verdict.oracleConfidenceReason}`);
      console.log(`  Validation Flags: ${JSON.stringify(s.verdict.validationFlags)}`);
      if (s.verdict.rejectionReason) {
        console.log(`  Rejection Reason: ${s.verdict.rejectionReason}`);
      }
      console.log(`  Steps Count: ${s.scenario.testCase.steps.length}`);
      for (const st of s.scenario.testCase.steps) {
        console.log(`    - Step ${st.order}: ${st.action.type} on "${st.action.target_description}" (value: "${st.action.value || ''}")`);
      }
      console.log(`  Assertions Count: ${s.scenario.testCase.assertions.length}`);
      for (const a of s.scenario.testCase.assertions) {
        console.log(`    - Assertion: ${a.type} -> target: "${a.target || ''}", expected: "${a.expected || ''}", desc: "${a.description}"`);
      }
    }

    console.log('\n================== RAW JSON VERBATIM ==================');
    console.log(runResult.rawJson);
    console.log('================== END RAW JSON ==================');

  } catch (err: any) {
    console.error('Step 3 live call failed:', err);
    process.exit(1);
  }
}

main().catch(console.error);
