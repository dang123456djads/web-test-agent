#!/usr/bin/env node
'use strict';
// Local smoke check of the vendored TodoMVC app (no LLM, no network beyond 127.0.0.1:8282):
//   node apps/smoke-todomvc.js        (from web-test-agent/)
// Starts the server in-process, then with Playwright Chromium: page loads; add two todos; complete one;
// filter Active (1 item); clear completed (1 item left under All). Counts requests to any other origin
// (expected 0). Exit 0 = pass.
const path = require('path');
const { chromium } = require(path.join(__dirname, '..', 'node_modules', 'playwright'));
const { createServer, PORT } = require('./serve-todomvc');

async function main() {
  const server = createServer();
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${PORT}`;
  const external = [];
  const consoleErrors = [];
  const checks = [];
  const check = (name, ok, detail = '') => checks.push({ name, ok: !!ok, detail });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await (await browser.newContext()).newPage();
    page.setDefaultTimeout(5000);
    page.on('request', (req) => {
      const u = req.url();
      if (!u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('about:')) external.push(u);
    });
    // learn.json is deliberately not vendored: base.js would otherwise build the "learn" sidebar and call
    // api.github.com. Its 404 is the one expected error; any other failed response or page error fails the smoke.
    const failed = [];
    page.on('response', (r) => r.status() >= 400 && failed.push(`${r.status()} ${r.url()}`));
    page.on('console', (m) => m.type() === 'error' && !/status of 404/.test(m.text()) && consoleErrors.push(m.text()));
    page.on('pageerror', (e) => consoleErrors.push(String(e)));
    page.on('close', () => {
      const unexpected = failed.filter((f) => f !== `404 ${origin}/learn.json`);
      if (unexpected.length) consoleErrors.push(`unexpected failed responses: ${unexpected.join(', ')}`);
    });

    const resp = await page.goto(`${origin}/`, { waitUntil: 'load' });
    check('page loads (HTTP 200, title)', resp.status() === 200 && /todomvc/i.test(await page.title()), `${resp.status()} "${await page.title()}"`);
    const input = page.locator('.new-todo');
    for (const t of ['buy milk', 'write chapter 3']) {
      await input.fill(t);
      await input.press('Enter');
    }
    check('two todos added', (await page.locator('.todo-list li').count()) === 2);
    await page.locator('.todo-list li').filter({ hasText: 'buy milk' }).locator('.toggle').check();
    check('one completed', (await page.locator('.todo-list li.completed').count()) === 1);
    await page.locator('.filters a[href="#/active"]').click();
    const activeItems = await page.locator('.todo-list li:visible').allInnerTexts();
    check('filter Active shows only the open todo', activeItems.length === 1 && /write chapter 3/.test(activeItems[0]), JSON.stringify(activeItems));
    await page.locator('.clear-completed').click();
    await page.locator('.filters a[href="#/"]').click();
    const allItems = await page.locator('.todo-list li:visible').allInnerTexts();
    check('clear completed leaves one todo', allItems.length === 1 && /write chapter 3/.test(allItems[0]), JSON.stringify(allItems));
    await page.close();
    check('no page errors or failed responses (except the expected learn.json 404)', consoleErrors.length === 0, consoleErrors.join(' | '));
  } finally {
    await browser.close();
    server.close();
  }
  for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'} ${c.name}${c.detail ? ` (${c.detail})` : ''}`);
  console.log(`external requests: ${external.length}${external.length ? ` -> ${external.slice(0, 5).join(', ')}` : ''}`);
  const ok = checks.every((c) => c.ok) && external.length === 0;
  console.log(ok ? 'SMOKE PASS' : 'SMOKE FAIL');
  return ok ? 0 : 1;
}

main().then((code) => process.exit(code), (err) => {
  console.error(`smoke-todomvc: ${err.message}`);
  process.exit(2);
});
