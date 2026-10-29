import { chromium } from 'playwright';
import * as path from 'path';
import { DomObserver } from '../src/observer/dom-observer';

async function test() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const observer = new DomObserver({ maxElements: 60 });

  // 1. Demo site
  const demoPath = path.resolve(__dirname, '../demo-site/index.html');
  const demoUrl = `file:///${demoPath.replace(/\\/g, '/')}`;
  await page.goto(demoUrl);
  const demoElements = await observer.observeInteractiveElements(page);
  console.log('=== DEMO SITE RAW ELEMENTS ===', demoElements.length);
  console.log(JSON.stringify(demoElements, null, 2));

  // 2. Practice Test Automation
  try {
    console.log('Navigating to practice test automation...');
    await page.goto('https://practicetestautomation.com/practice-test-login/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    const ptaElements = await observer.observeInteractiveElements(page);
    console.log('=== PTA RAW ELEMENTS ===', ptaElements.length);
    console.log(JSON.stringify(ptaElements, null, 2));
  } catch (e) {
    console.error('PTA observation failed:', e);
  }

  await browser.close();
}

test().catch(console.error);
