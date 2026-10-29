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
  await page.goto(demoUrl);

  const observer = new DomObserver();
  const compactObs = await observer.observeCompact(page);

  const client = new GeminiClient();
  const generator = new RequirementTestGenerator(client);

  const requirement = 'Kiểm thử đăng nhập: tài khoản đúng, sai username, sai password, bỏ trống ô';
  const testData = 'valid: admin@example.com / password123';
  const expectedOutcomes = '';

  const results: any[] = [];

  for (let i = 1; i <= 3; i++) {
    console.log(`\n================== EXECUTING LIVE CALL ${i}/3 ==================`);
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
        { saveScenarios: true, outputDir: path.resolve(__dirname, '../experiments/generated') }
      );
      const elapsed = Date.now() - startTime;
      console.log(`Call ${i} completed in ${elapsed}ms`);
      results.push({ callIndex: i, runResult, success: true });
    } catch (err: any) {
      console.error(`Call ${i} failed:`, err);
      results.push({ callIndex: i, error: err?.message || String(err), status: err?.status, success: false });
    }
  }

  await browser.close();

  // Print complete details for reporting
  console.log('\n================== SUMMARY OF 3 CALLS ==================');
  for (const r of results) {
    console.log(`\n--- CALL ${r.callIndex} ---`);
    if (r.success) {
      const res = r.runResult;
      console.log('Model:', res.model);
      console.log('Token Usage:', JSON.stringify(res.metrics));
      console.log('Scenarios count:', res.scenarios.length);
      console.log('Categories:', res.scenarios.map((s: any) => s.verdict.name + ' -> ' + s.scenario.testCase.metadata?.tags?.[0]));
      console.log('Verdicts:');
      for (const s of res.scenarios) {
        console.log(`  - [${s.verdict.accepted ? 'ACCEPTED' : 'REJECTED'}] ${s.verdict.name}`);
        console.log(`    runnable: ${s.verdict.runnable}, groundedRatio: ${s.verdict.groundedStepRatio}, oracleConf: ${s.verdict.oracleConfidence}`);
        console.log(`    flags: ${JSON.stringify(s.verdict.validationFlags)}`);
        if (s.verdict.rejectionReason) console.log(`    rejection: ${s.verdict.rejectionReason}`);
      }
      console.log('RAW JSON:');
      console.log(res.rawJson);
    } else {
      console.log('Call failed with error:', r.error, 'status:', r.status);
    }
  }

  // Compare diff across calls
  if (results.every(r => r.success)) {
    console.log('\n================== DIFF ANALYSIS ==================');
    const json1 = results[0].runResult.rawJson;
    const json2 = results[1].runResult.rawJson;
    const json3 = results[2].runResult.rawJson;

    const diff12 = json1 === json2;
    const diff23 = json2 === json3;
    const diff13 = json1 === json3;
    console.log(`Call 1 vs Call 2 raw JSON strictly equal: ${diff12}`);
    console.log(`Call 2 vs Call 3 raw JSON strictly equal: ${diff23}`);
    console.log(`Call 1 vs Call 3 raw JSON strictly equal: ${diff13}`);

    // Parse and compare structured scenario contents
    const p1 = JSON.parse(json1).scenarios;
    const p2 = JSON.parse(json2).scenarios;
    const p3 = JSON.parse(json3).scenarios;

    console.log(`Counts: Call 1: ${p1.length}, Call 2: ${p2.length}, Call 3: ${p3.length}`);
    console.log('Detailed structured comparison:');
    const deepEqual = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
    console.log('Call 1 vs Call 2 deep equal:', deepEqual(p1, p2));
    console.log('Call 2 vs Call 3 deep equal:', deepEqual(p2, p3));
    console.log('Call 1 vs Call 3 deep equal:', deepEqual(p1, p3));
  }
}

main().catch(console.error);
