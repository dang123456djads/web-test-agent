import * as dotenv from 'dotenv';
dotenv.config();

import { chromium } from 'playwright';
import * as path from 'path';
import * as fs from 'fs';
import { DomObserver } from '../src/observer/dom-observer';
import { GeminiClient } from '../src/llm/gemini-client';
import { RequirementTestGenerator } from '../src/generator/requirement-generator';
import { ScenarioValidationVerdict } from '../src/generator/types';

function getVerifiedTier(verdict: ScenarioValidationVerdict): 'verified-high' | 'verified-medium' | 'unverified' {
  if (!verdict.accepted) return 'unverified';
  if (verdict.validationFlags.includes('weak_oracle') || verdict.validationFlags.includes('outcome_unobservable')) {
    return 'unverified';
  }
  if (verdict.oracleConfidence === 'high') return 'verified-high';
  if (verdict.oracleConfidence === 'medium') return 'verified-medium';
  return 'unverified';
}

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

  // ---------------- CALL A ----------------
  console.log('\n======================================================');
  console.log('STARTING CALL A: expectedOutcomes empty');
  console.log('======================================================');

  const callAOutcomes = '';
  const startA = Date.now();
  const resultA = await generator.generateFromRequirement(
    demoUrl,
    compactObs.title,
    requirement,
    compactObs.elements,
    compactObs.pageSignals,
    testData,
    callAOutcomes,
    { saveScenarios: false }
  );
  const latencyA = Date.now() - startA;

  const dataA = {
    callName: 'Call A (empty expectedOutcomes)',
    modelVersion: resultA.model,
    latencyMs: resultA.metrics.latencyMs || latencyA,
    tokenUsage: {
      inputTokens: resultA.metrics.inputTokens,
      outputTokens: resultA.metrics.outputTokens,
      thinkingTokens: resultA.metrics.thinkingTokens,
      totalTokens: resultA.metrics.totalTokens,
    },
    rawJson: resultA.rawJson,
    scenarios: resultA.scenarios.map((s, idx) => ({
      index: idx + 1,
      name: s.verdict.name,
      category: s.scenario.testCase.metadata?.tags?.[0] || 'unknown',
      accepted: s.verdict.accepted,
      runnable: s.verdict.runnable,
      flags: s.verdict.validationFlags,
      confidence: s.verdict.oracleConfidence,
      verifiedTier: getVerifiedTier(s.verdict),
      rejectionReason: s.verdict.rejectionReason,
      testCase: s.scenario.testCase,
      rawScenario: JSON.parse(resultA.rawJson).scenarios[idx],
    })),
  };

  fs.writeFileSync(path.resolve(__dirname, 'step2-call-a.json'), JSON.stringify(dataA, null, 2), 'utf8');

  console.log('\n--- CALL A COMPLETED ---');
  console.log('Model Version:', dataA.modelVersion);
  console.log('Latency (ms):', dataA.latencyMs);
  console.log('Tokens:', JSON.stringify(dataA.tokenUsage));
  for (const s of dataA.scenarios) {
    console.log(`Scenario ${s.index}: "${s.name}" | accepted: ${s.accepted} | runnable: ${s.runnable} | conf: ${s.confidence} | tier: ${s.verifiedTier} | flags: [${s.flags.join(', ')}]`);
  }

  // Brief pause before Call B
  await new Promise((r) => setTimeout(r, 2000));

  // ---------------- CALL B ----------------
  console.log('\n======================================================');
  console.log('STARTING CALL B: expectedOutcomes explicit');
  console.log('======================================================');

  const callBOutcomes = 'Đăng nhập đúng: URL chứa #dashboard và phần tử #dashboard-page hiển thị.';
  const startB = Date.now();
  const resultB = await generator.generateFromRequirement(
    demoUrl,
    compactObs.title,
    requirement,
    compactObs.elements,
    compactObs.pageSignals,
    testData,
    callBOutcomes,
    { saveScenarios: false }
  );
  const latencyB = Date.now() - startB;

  const dataB = {
    callName: 'Call B (with expectedOutcomes)',
    modelVersion: resultB.model,
    latencyMs: resultB.metrics.latencyMs || latencyB,
    tokenUsage: {
      inputTokens: resultB.metrics.inputTokens,
      outputTokens: resultB.metrics.outputTokens,
      thinkingTokens: resultB.metrics.thinkingTokens,
      totalTokens: resultB.metrics.totalTokens,
    },
    rawJson: resultB.rawJson,
    scenarios: resultB.scenarios.map((s, idx) => ({
      index: idx + 1,
      name: s.verdict.name,
      category: s.scenario.testCase.metadata?.tags?.[0] || 'unknown',
      accepted: s.verdict.accepted,
      runnable: s.verdict.runnable,
      flags: s.verdict.validationFlags,
      confidence: s.verdict.oracleConfidence,
      verifiedTier: getVerifiedTier(s.verdict),
      rejectionReason: s.verdict.rejectionReason,
      testCase: s.scenario.testCase,
      rawScenario: JSON.parse(resultB.rawJson).scenarios[idx],
    })),
  };

  fs.writeFileSync(path.resolve(__dirname, 'step2-call-b.json'), JSON.stringify(dataB, null, 2), 'utf8');

  console.log('\n--- CALL B COMPLETED ---');
  console.log('Model Version:', dataB.modelVersion);
  console.log('Latency (ms):', dataB.latencyMs);
  console.log('Tokens:', JSON.stringify(dataB.tokenUsage));
  for (const s of dataB.scenarios) {
    console.log(`Scenario ${s.index}: "${s.name}" | accepted: ${s.accepted} | runnable: ${s.runnable} | conf: ${s.confidence} | tier: ${s.verifiedTier} | flags: [${s.flags.join(', ')}]`);
  }

  console.log('\n======================================================');
  console.log('STEP 2 LIVE CALLS FINISHED SUCCESSFULLY');
  console.log('======================================================\n');
}

main().catch((err) => {
  console.error('FATAL in run-step2-live-calls:', err);
  process.exit(1);
});
