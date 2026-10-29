import { chromium } from 'playwright';
import * as path from 'path';
import { DomObserver } from '../src/observer/dom-observer';
import { RequirementTestGenerator } from '../src/generator/requirement-generator';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  const demoPath = path.resolve(__dirname, '../demo-site/index.html');
  const demoUrl = `file:///${demoPath.replace(/\\/g, '/')}`;
  await page.goto(demoUrl);

  const domObserver = new DomObserver();
  const compactObs = await domObserver.observeCompact(page, 60, 20);

  const requirement = "Kiểm thử chức năng đăng nhập: người dùng nhập email và mật khẩu hợp lệ để vào dashboard; nếu sai thông tin hoặc để trống thì hiển thị thông báo lỗi.";
  const testData = "valid: admin@example.com / password123";

  const systemPrompt = RequirementTestGenerator.getSystemPrompt();
  const userPrompt = RequirementTestGenerator.getUserPrompt(
    compactObs.url,
    compactObs.title,
    requirement,
    testData,
    compactObs.elements,
    compactObs.pageSignals
  );

  console.log("=== NOISE FILTER STATS ===");
  console.log(JSON.stringify(compactObs.noiseFilterStats, null, 2));

  console.log("\n=== SYSTEM PROMPT ===");
  console.log(systemPrompt);

  console.log("\n=== USER PROMPT ===");
  console.log(userPrompt);

  await browser.close();
}

main().catch(console.error);
