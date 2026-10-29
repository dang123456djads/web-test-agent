import * as dotenv from 'dotenv';
dotenv.config();

import { chromium } from 'playwright';
import * as path from 'path';
import { DomObserver } from '../src/observer/dom-observer';
import { GeminiClient } from '../src/llm/gemini-client';
import { RequirementTestGenerator } from '../src/generator/requirement-generator';

export async function runDeliverable2() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  const demoPath = path.resolve(__dirname, '../demo-site/index.html');
  const demoUrl = `file:///${demoPath.replace(/\\/g, '/')}`;
  await page.goto(demoUrl);

  const domObserver = new DomObserver();
  const compactObs = await domObserver.observeCompact(page, 60, 20);

  const requirement = "Kiểm thử chức năng đăng nhập: người dùng nhập email và mật khẩu hợp lệ để vào dashboard; nếu sai thông tin hoặc để trống thì hiển thị thông báo lỗi.";
  const testData = "valid: admin@example.com / password123";

  const geminiClient = new GeminiClient();
  const generator = new RequirementTestGenerator(geminiClient);

  console.log("=== NOISE FILTER STATS ===");
  console.log(JSON.stringify(compactObs.noiseFilterStats, null, 2));

  console.log("\nStarting Gemini call for Deliverable 2...");
  const result = await generator.generateFromRequirement(
    compactObs.url,
    compactObs.title,
    requirement,
    compactObs.elements,
    compactObs.pageSignals,
    testData,
    { saveScenarios: true }
  );

  await browser.close();
  return result;
}

if (require.main === module) {
  runDeliverable2()
    .then((result) => {
      console.log("\n=== RAW JSON FROM GEMINI ===");
      console.log(result.rawJson);

      console.log("\n=== EXECUTION METRICS ===");
      console.log(JSON.stringify(result.metrics, null, 2));

      console.log("\n=== VALIDATOR VERDICTS ===");
      for (const s of result.scenarios) {
        console.log(`\nScenario: "${s.verdict.name}" (ID: ${s.verdict.scenarioId})`);
        console.log(`  - Accepted: ${s.verdict.accepted}`);
        console.log(`  - Runnable: ${s.verdict.runnable}`);
        console.log(`  - IsPositive: ${s.verdict.isPositive}`);
        console.log(`  - Zod Valid: ${s.verdict.zodValid}`);
        console.log(`  - Grounded Step Ratio: ${s.verdict.groundedStepRatio} (${s.verdict.grounded ? 'Fully Grounded' : 'Ungrounded steps'})`);
        console.log(`  - Oracle Confidence: ${s.verdict.oracleConfidence}`);
        console.log(`  - Validation Flags: ${JSON.stringify(s.verdict.validationFlags)}`);
        if (s.verdict.rejectionReason) {
          console.log(`  - Rejection Reason: ${s.verdict.rejectionReason}`);
        }
      }
    })
    .catch((err) => {
      console.error("Deliverable 2 run failed:", err);
      process.exit(1);
    });
}
