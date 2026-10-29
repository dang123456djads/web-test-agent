import { chromium } from 'playwright';
import * as path from 'path';

async function run() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const demoPath = path.resolve(__dirname, '../demo-site/index.html');
  const demoUrl = `file:///${demoPath.replace(/\\/g, '/')}`;

  console.log('=== STEP 3: DEMO-SITE INVESTIGATION ===');

  // (a) Submitting with both fields empty
  await page.goto(demoUrl);
  await page.click('#login-btn');
  await page.waitForTimeout(100);

  const urlA = page.url();
  const errorMsgVisibleA = await page.isVisible('#error-message');
  const errorMsgTextA = await page.textContent('#error-message');
  const msgVisibleA = await page.isVisible('#message');
  const msgTextA = await page.textContent('#message');
  const dashVisibleA = await page.isVisible('#dashboard-page');

  console.log('(a) BOTH FIELDS EMPTY:');
  console.log('  URL after submit:', urlA);
  console.log('  #error-message visible:', errorMsgVisibleA, 'text:', JSON.stringify(errorMsgTextA?.trim()));
  console.log('  #message visible:', msgVisibleA, 'text:', JSON.stringify(msgTextA?.trim()));
  console.log('  #dashboard-page visible:', dashVisibleA);

  // (b) Wrong password (valid email, wrong password)
  await page.goto(demoUrl);
  await page.fill('#email', 'admin@example.com');
  await page.fill('#password', 'wrongpassword');
  await page.click('#login-btn');
  await page.waitForTimeout(100);

  const urlB = page.url();
  const errorMsgVisibleB = await page.isVisible('#error-message');
  const errorMsgTextB = await page.textContent('#error-message');
  const msgVisibleB = await page.isVisible('#message');
  const msgTextB = await page.textContent('#message');
  const dashVisibleB = await page.isVisible('#dashboard-page');

  console.log('(b) WRONG PASSWORD:');
  console.log('  URL after submit:', urlB);
  console.log('  #error-message visible:', errorMsgVisibleB, 'text:', JSON.stringify(errorMsgTextB?.trim()));
  console.log('  #message visible:', msgVisibleB, 'text:', JSON.stringify(msgTextB?.trim()));
  console.log('  #dashboard-page visible:', dashVisibleB);

  // (c) Wrong email (wrong email, valid or invalid password)
  await page.goto(demoUrl);
  await page.fill('#email', 'wrong@example.com');
  await page.fill('#password', 'password123');
  await page.click('#login-btn');
  await page.waitForTimeout(100);

  const urlC = page.url();
  const errorMsgVisibleC = await page.isVisible('#error-message');
  const errorMsgTextC = await page.textContent('#error-message');
  const msgVisibleC = await page.isVisible('#message');
  const msgTextC = await page.textContent('#message');
  const dashVisibleC = await page.isVisible('#dashboard-page');

  console.log('(c) WRONG EMAIL:');
  console.log('  URL after submit:', urlC);
  console.log('  #error-message visible:', errorMsgVisibleC, 'text:', JSON.stringify(errorMsgTextC?.trim()));
  console.log('  #message visible:', msgVisibleC, 'text:', JSON.stringify(msgTextC?.trim()));
  console.log('  #dashboard-page visible:', dashVisibleC);

  // Also check native attributes on input fields
  const emailRequired = await page.getAttribute('#email', 'required');
  const passRequired = await page.getAttribute('#password', 'required');
  console.log('Native required attributes:');
  console.log('  #email required:', emailRequired);
  console.log('  #password required:', passRequired);

  await browser.close();
}

run().catch(console.error);
