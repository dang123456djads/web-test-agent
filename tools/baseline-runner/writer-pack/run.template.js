'use strict';
// Runs every test in specs/ three times, each time in a new browser.  npm test [-- --headed] [-- --only <id>]
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const app = require('./app');

const REPEAT = 3;
const TIMEOUT_MS = 3000;
const RUN_TIMEOUT_MS = 60_000;

/*SHARED*/

async function runOne(spec, startUrl, headless) {
  const browser = await chromium.launch({ headless });
  let timer;
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    await page.goto(startUrl, { waitUntil: 'domcontentloaded' });
    page.setDefaultTimeout(TIMEOUT_MS);
    page.setDefaultNavigationTimeout(TIMEOUT_MS);
    const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`the test did not finish within ${RUN_TIMEOUT_MS} ms`)), RUN_TIMEOUT_MS); });
    await Promise.race([Promise.resolve().then(() => spec.run(page, makeHelpers({ timeoutMs: TIMEOUT_MS, startUrl }))), limit]);
    return null;
  } catch (err) {
    return String(err.message ?? err).split('\n')[0].slice(0, 300);
  } finally {
    clearTimeout(timer);
    await browser.close().catch(() => {});
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : null;
  const specs = loadSpecs(path.join(__dirname, 'specs')).filter((s) => !only || s.id === only);
  if (!specs.length) throw new Error(`no test with id ${only}`);
  const server = await app.start(0);
  const startUrl = `http://127.0.0.1:${server.address().port}/`;
  let failed = 0;
  for (let repeat = 1; repeat <= REPEAT; repeat++) {
    for (const spec of specs) {
      const error = await runOne(spec, startUrl, !argv.includes('--headed'));
      if (error) failed++;
      console.log(`${repeat}/${REPEAT} ${spec.id.padEnd(32)} ${error ? `FAIL: ${error}` : 'PASS'}`);
    }
  }
  const wanted = ['demo-site', 'demo-site-vague'].flatMap((set) => fs.readdirSync(path.join(__dirname, 'specs-input', set)).map((f) => `${set}/${f.replace(/\.json$/, '')}`));
  const count = (id) => specs.filter((s) => s.specId === id).length;
  console.log(failed ? `\n${failed} run(s) FAILED` : '\nAll runs PASSED');
  if (!only) {
    for (const id of wanted) if (count(id) !== 1) console.log(`  ${id}: ${count(id)} file(s), 1 expected`);
    for (const s of specs) if (!wanted.includes(s.specId)) console.log(`  ${s.file}: unknown specId ${s.specId}`);
  }
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error(err.message); process.exit(2); });
