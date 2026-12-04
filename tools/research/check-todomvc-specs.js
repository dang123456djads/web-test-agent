#!/usr/bin/env node
'use strict';
// Clean-app oracle check of the TodoMVC spec drafts (web-test-agent/experiments/specs/todomvc). Local only, no LLM.
//   node tools/research/check-todomvc-specs.js             # this checker (from the repo root)
//   node tools/research/check-todomvc-specs.js --official  # run the frozen src/rq3/check-specs.ts on the same folder
// Both modes start web-test-agent/apps/serve-todomvc.js in-process on http://127.0.0.1:8282 first.
// The check semantics copy src/rq3/check-specs.ts (fresh browser context per verification case, 100 ms after each
// action, text checks on the first match with whitespace collapsed) and add what the frozen checker does not
// support: the actions { "dblclick": sel }, { "hover": sel }, { "reload": true }, { "back": true } (browser Back),
// and a per-case "startUrl" (same origin only) to open the page directly at a filter address.
// Exit code 1 when any check fails.
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const WTA = path.join(__dirname, '..', '..', 'web-test-agent');
const DIR = path.join(WTA, 'experiments', 'specs', 'todomvc');
const { chromium } = require(path.join(WTA, 'node_modules', 'playwright'));
const { createServer, PORT } = require(path.join(WTA, 'apps', 'serve-todomvc'));
const ORIGIN = `http://127.0.0.1:${PORT}`;

async function act(page, a) {
  if ('fill' in a) await page.fill(a.fill, a.value, { timeout: 3000 });
  else if ('select' in a) await page.selectOption(a.select, a.value, { timeout: 3000 });
  else if ('press' in a) await page.press(a.press, a.key ?? 'Enter', { timeout: 3000 });
  else if ('dblclick' in a) await page.dblclick(a.dblclick, { timeout: 3000 });
  else if ('hover' in a) await page.hover(a.hover, { timeout: 3000 });
  else if ('reload' in a) await page.reload({ waitUntil: 'load' });
  else if ('back' in a) await page.goBack({ waitUntil: 'load' });
  else if ('click' in a) await page.click(a.click, { timeout: 3000 });
  else throw new Error(`unknown action ${JSON.stringify(a)}`);
  await page.waitForTimeout(100);
}

async function evaluate(page, c) {
  const hash = await page.evaluate(() => location.hash);
  switch (c.type) {
    case 'hash':
      return { label: `hash = ${c.expected}`, pass: hash === c.expected, observed: JSON.stringify(hash) };
    case 'hash_not':
      return { label: `hash ≠ ${c.expected}`, pass: hash !== c.expected, observed: JSON.stringify(hash) };
    case 'visible':
    case 'hidden': {
      const visible = await page.locator(c.target).first().isVisible();
      return { label: `${c.target} ${c.type}`, pass: c.type === 'visible' ? visible : !visible, observed: visible ? 'visible' : 'hidden' };
    }
    case 'value': {
      const v = await page.inputValue(c.target, { timeout: 2000 }).catch((e) => `ERROR ${String(e).split('\n')[0]}`);
      return { label: `${c.target} value = ${JSON.stringify(c.expected)}`, pass: v === c.expected, observed: JSON.stringify(v) };
    }
    case 'text':
    case 'text_contains': {
      const loc = page.locator(c.target).first();
      const visible = await loc.isVisible();
      const text = visible ? (await loc.innerText({ timeout: 2000 })).replace(/\s+/g, ' ').trim() : '';
      const pass = visible && (c.type === 'text' ? text === c.expected : text.includes(c.expected));
      return { label: `${c.target} ${c.type === 'text' ? '=' : '∋'} ${JSON.stringify(c.expected)}`, pass, observed: visible ? JSON.stringify(text) : '(not visible)' };
    }
    case 'style': {
      // Computed CSS value of the first match, e.g. text-decoration-line = line-through (what the user sees).
      const loc = page.locator(c.target).first();
      const v = await loc.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), c.property, { timeout: 2000 })
        .catch((e) => `ERROR ${String(e).split('\n')[0]}`);
      return { label: `${c.target} ${c.property} = ${JSON.stringify(c.expected)}`, pass: v === c.expected, observed: JSON.stringify(v) };
    }
    default:
      throw new Error(`unknown check ${JSON.stringify(c)}`);
  }
}

async function ownCheck() {
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
  const browser = await chromium.launch({ headless: true });
  let outcomes = 0, outcomesOk = 0, checks = 0, checksOk = 0, external = 0;
  try {
    for (const f of files) {
      const spec = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf-8'));
      const covered = new Set(spec.verification.map((v) => v.outcome));
      spec.expectedOutcomes.forEach((o, i) => { if (!covered.has(i)) console.log(`UNCOVERED ${spec.id} #${i + 1}: ${o}`); });
      for (const v of spec.verification) {
        const context = await browser.newContext();
        const page = await context.newPage();
        page.on('request', (r) => { if (!r.url().startsWith(ORIGIN) && !r.url().startsWith('data:')) external++; });
        const rs = [];
        try {
          // A case may open the page directly at another local address (routing spec); never off-origin.
          const start = v.startUrl ?? spec.startUrl;
          if (!start.startsWith(`${ORIGIN}/`)) throw new Error(`startUrl off origin: ${start}`);
          await page.goto(start, { waitUntil: 'load' });
          for (const a of v.actions) await act(page, a);
          for (const c of v.checks) rs.push(await evaluate(page, c));
        } catch (err) {
          rs.push({ label: 'actions', pass: false, observed: `ERROR ${String(err).split('\n')[0]}` });
        } finally {
          await context.close();
        }
        const ok = rs.every((r) => r.pass);
        outcomes++; if (ok) outcomesOk++;
        checks += rs.length; checksOk += rs.filter((r) => r.pass).length;
        console.log(`\n${ok ? 'PASS' : 'FAIL'} ${spec.id} #${v.outcome + 1}: ${spec.expectedOutcomes[v.outcome]}`);
        for (const r of rs) console.log(`  ${r.pass ? 'PASS' : 'FAIL'}  ${r.label}  observed=${r.observed}`);
      }
    }
  } finally {
    await browser.close();
  }
  console.log(`\noutcomes ${outcomesOk}/${outcomes} PASS · checks ${checksOk}/${checks} PASS · external requests ${external}`);
  return outcomesOk === outcomes;
}

// Async spawn: a synchronous one would block this process's event loop and with it the in-process server
function officialCheck() {
  return new Promise((resolve) => {
    const child = spawn('npm', ['run', 'specs:check', '--', '--dir', 'experiments/specs/todomvc'], { cwd: WTA, stdio: 'inherit', shell: true });
    child.on('close', (code) => resolve(code === 0));
  });
}

(async () => {
  const server = createServer();
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  let ok = false;
  try {
    ok = process.argv.includes('--official') ? await officialCheck() : await ownCheck();
  } finally {
    server.close();
  }
  process.exit(ok ? 0 : 1);
})().catch((err) => {
  console.error('check-todomvc-specs failed:', err);
  process.exit(2);
});
