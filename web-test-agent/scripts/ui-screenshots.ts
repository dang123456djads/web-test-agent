/* eslint-disable no-console */
// ============================================================
// UI screenshots – web-test-agent / scripts/ui-screenshots.ts
//   npm run web:build && npx ts-node scripts/ui-screenshots.ts report|explore|generate
// (generate never starts "AI sinh nâng cao": that would call the real LLM)
// Starts the dashboard API in-process (temporary SQLite database, so
// data/*.db is never touched) with the built React app at "/", produces
// real runs on the project demo site (library tests only, no LLM), and
// saves real Playwright screenshots to docs/ui/. Prints the page width
// check for the 390 px layout.
// ============================================================

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { pathToFileURL } from 'url';
import { chromium, Page } from 'playwright';

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'ui');
const DIST = path.join(ROOT, 'src', 'server', 'public', 'dist');
const DEMO_URL = pathToFileURL(path.join(ROOT, 'demo-site', 'index.html')).href;

process.env['DB_PATH'] = path.join(os.tmpdir(), `ui-shots-${process.pid}.db`);
// Generated-test records of these UI runs never land in experiments/generated-product
process.env['PRODUCT_GEN_OUT_ROOT'] = path.join(os.tmpdir(), `ui-shots-product-${process.pid}`);

export interface Ctx {
  base: string;
  page: (width: number, theme: 'light' | 'dark') => Promise<Page>;
  shot: (page: Page, name: string, opts?: { fullPage?: boolean; element?: string }) => Promise<void>;
  widthCheck: (page: Page, name: string) => Promise<void>;
}

async function reportShots(ctx: Ctx): Promise<void> {
  const { executeRun } = require('../src/server/runner');
  const { createRun } = require('../src/server/runs-store');
  const { loadLibrary } = require('../src/server/command-planner');

  // 1. Clean run of the counter tests, then the same tests with a seeded defect (?defect=)
  const clean = 'ui-shot-0001-counter-clean';
  const broken = 'ui-shot-0002-counter-defect';
  createRun({ id: clean, url: DEMO_URL, objective: 'Counter tăng', startedAt: Date.now(), mode: 'library' });
  await executeRun(clean, DEMO_URL, 'Counter tăng', 'library').catch(() => {});
  const defectUrl = `${DEMO_URL}?defect=counter_increment_by_two`;
  createRun({ id: broken, url: defectUrl, objective: 'Counter tăng', startedAt: Date.now(), mode: 'library' });
  await executeRun(broken, defectUrl, 'Counter tăng', 'library', { resetSite: false }).catch(() => {});

  // 2. A login test whose email locator no longer exists: healed by grounding (no LLM in library mode)
  const healed = 'ui-shot-0003-login-healed';
  const entry = loadLibrary(ROOT).find((e: any) => e.scenario.id === 'ref-login-valid');
  const scenario = JSON.parse(JSON.stringify(entry.scenario));
  scenario.testCase.steps[0] = {
    ...scenario.testCase.steps[0],
    locator: '#email-old',
    action: { ...scenario.testCase.steps[0].action, target_description: '#email-old' },
    targetDescription: 'Email',
  };
  createRun({ id: healed, url: DEMO_URL, objective: 'Kiểm thử trang Login', startedAt: Date.now(), mode: 'library' });
  await executeRun(healed, DEMO_URL, 'Kiểm thử trang Login', 'library', {
    planDeps: { library: () => [{ ...entry, scenario }], createLlmClient: () => null, observePage: async () => { throw new Error('not used'); } },
  }).catch(() => {});

  // HTML report of the failed run: summary at the top
  let p = await ctx.page(1280, 'light');
  await p.goto(`${ctx.base}/reports/${broken}/report.html`);
  await ctx.shot(p, 'report-summary');
  await p.close();

  // Dashboard: failed run details with evidence
  p = await ctx.page(1280, 'light');
  await p.goto(ctx.base + '/#history');
  await p.locator('tr', { hasText: 'Counter tăng' }).nth(0).getByRole('button', { name: 'Xem chi tiết' }).click();
  await p.locator('.run-details .rd-test--FAIL').first().waitFor();
  await p.locator('.run-details .rd-test--FAIL img').first().waitFor();
  await ctx.shot(p, 'report-failed-evidence', { element: '.current-run-panel' });
  await p.close();

  // Dashboard: healed run
  p = await ctx.page(1280, 'dark');
  await p.goto(ctx.base + '/#history');
  await p.locator('tr', { hasText: 'Kiểm thử trang Login' }).getByRole('button', { name: 'Xem chi tiết' }).click();
  await p.locator('.run-details .rd-test--PASS').first().waitFor();
  await p.locator('.run-details .rd-test--PASS > summary').first().click();
  await p.locator('.rd-heal-tag').first().waitFor();
  await ctx.shot(p, 'report-healed', { element: '.current-run-panel' });
  await p.close();

  // 390 px, both themes
  for (const theme of ['light', 'dark'] as const) {
    p = await ctx.page(390, theme);
    await p.goto(ctx.base + '/#history');
    await p.locator('tr', { hasText: 'Counter tăng' }).nth(0).getByRole('button', { name: 'Xem chi tiết' }).click();
    await p.locator('.run-details .rd-test--FAIL').first().waitFor();
    await ctx.widthCheck(p, `report-390-${theme}`);
    await ctx.shot(p, `report-390-${theme}`, { element: '.current-run-panel' });
    await p.close();
  }
}

async function exploreShots(ctx: Ctx): Promise<void> {
  // The fixture site over a local HTTP server (allowed origin, not the project's own site)
  const http = require('http');
  const site = path.join(ROOT, 'tests', 'fixtures', 'explore-site');
  const srv = http.createServer((req: any, res: any) => {
    const p = new URL(req.url, 'http://x').pathname;
    const file = path.join(site, p === '/' ? 'index.html' : decodeURIComponent(p));
    if (!file.startsWith(site) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': file.endsWith('.txt') ? 'text/plain' : 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(file));
  });
  srv.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const fixtureUrl = `http://127.0.0.1:${srv.address().port}/index.html`;
  try {
    const startExplore = async (page: Page, url: string, budgets: Record<string, number>) => {
      await page.goto(ctx.base + '/#history');
      await page.getByRole('tab', { name: 'Khám phá' }).click();
      await page.locator('#ex-url').fill(url);
      for (const [k, v] of Object.entries(budgets)) await page.locator(`#ex-${k}`).fill(String(v));
      await page.getByRole('button', { name: 'Bắt đầu khám phá' }).click();
      await page.locator('.explore-result').waitFor({ timeout: 120_000 });
    };
    let p = await ctx.page(1280, 'light');
    await startExplore(p, fixtureUrl, { maxPages: 10, maxDepth: 2, maxActions: 30, maxSeconds: 90, delayMs: 0 });
    await ctx.shot(p, 'explore-progress', { element: '#panel-explore .panel:nth-of-type(2)' });
    await ctx.shot(p, 'explore-result', { element: '.explore-result' });
    await p.close();

    // Demo site: plan targets, run the selected ones through the library path
    p = await ctx.page(1280, 'dark');
    await startExplore(p, DEMO_URL, { maxPages: 3, maxDepth: 2, maxActions: 20, maxSeconds: 60, delayMs: 0 });
    await p.getByRole('button', { name: /Sinh và chạy test cho mục đã chọn/ }).click();
    await p.locator('.ex-started').waitFor();
    await ctx.shot(p, 'explore-run-started', { element: '.explore-result' });
    // the runs it started, on the Lịch sử tab
    await p.waitForTimeout(500);
    await p.getByRole('tab', { name: 'Lịch sử' }).click();
    for (let i = 0; i < 120; i++) {
      const running = await p.evaluate(() => fetch('/api/runs').then((r) => r.json()).then((d) => d.runs.filter((x: any) => x.status === 'running').length));
      if (!running) break;
      await p.waitForTimeout(1000);
    }
    await p.reload();
    await ctx.shot(p, 'explore-runs-in-history', { element: '.past-runs-panel' });
    await p.close();

    for (const theme of ['light', 'dark'] as const) {
      p = await ctx.page(390, theme);
      await startExplore(p, fixtureUrl, { maxPages: 10, maxDepth: 2, maxActions: 30, maxSeconds: 90, delayMs: 0 });
      await ctx.widthCheck(p, `explore-390-${theme}`);
      await ctx.shot(p, `explore-390-${theme}`, { element: '#panel-explore' });
      await p.close();
    }
  } finally {
    await new Promise((r) => srv.close(r));
  }
}

async function generateShots(ctx: Ctx): Promise<void> {
  // Fixture booking form (rich constraints) over local HTTP; the demo site for Save & Run
  const http = require('http');
  const site = path.join(ROOT, 'tests', 'fixtures', 'explore-site');
  const srv = http.createServer((req: any, res: any) => {
    const p = new URL(req.url, 'http://x').pathname;
    const file = path.join(site, p === '/' ? 'index.html' : decodeURIComponent(p));
    if (!file.startsWith(site) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': file.endsWith('.txt') ? 'text/plain' : 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(file));
  });
  srv.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const booking = `http://127.0.0.1:${srv.address().port}/booking.html`;
  const generate = async (page: Page, url: string) => {
    await page.goto(ctx.base + '/#run');
    await page.locator('#url-input').fill(url);
    await page.getByRole('button', { name: 'Sinh bằng luật' }).click();
    await page.getByRole('button', { name: 'Sinh test', exact: true }).click();
    await page.locator('.gen-case').first().waitFor({ timeout: 120_000 });
  };
  try {
    let p = await ctx.page(1280, 'light');
    await generate(p, booking);
    await p.locator('.gen-case details').nth(1).locator('summary').click();
    await ctx.shot(p, 'generate-heuristic-review', { element: '.new-run-panel' });
    await p.close();

    // AI option selected (not started: that would call the real LLM)
    p = await ctx.page(1280, 'dark');
    await p.goto(ctx.base + '/#run');
    await p.getByRole('button', { name: 'AI sinh nâng cao' }).click();
    await ctx.shot(p, 'generate-ai-option', { element: '.new-run-panel' });
    await p.close();

    // Save & Run on the demo site, then the run details
    p = await ctx.page(1280, 'light');
    await generate(p, DEMO_URL);
    await p.getByRole('button', { name: /^Lưu \(/ }).click();
    await p.locator('.gen-ok').waitFor();
    await p.getByRole('button', { name: /Lưu & chạy/ }).click();
    await p.locator('.run-details').waitFor({ timeout: 180_000 });
    await ctx.shot(p, 'generate-save-and-run', { element: '.run-page' });
    await p.close();

    for (const theme of ['light', 'dark'] as const) {
      p = await ctx.page(390, theme);
      await generate(p, booking);
      await ctx.widthCheck(p, `generate-390-${theme}`);
      await ctx.shot(p, `generate-390-${theme}`, { element: '.new-run-panel' });
      await p.close();
    }
  } finally {
    await new Promise((r) => srv.close(r));
  }
}

const PHASES: Record<string, (ctx: Ctx) => Promise<void>> = { report: reportShots, explore: exploreShots, generate: generateShots };

export function registerPhase(name: string, fn: (ctx: Ctx) => Promise<void>): void {
  PHASES[name] = fn;
}

async function main(): Promise<void> {
  const which = process.argv.slice(2);
  if (!which.length || which.some((w) => !PHASES[w] && !fs.existsSync(path.join(__dirname, `ui-shots-${w}.ts`)))) {
    throw new Error(`Usage: ui-screenshots.ts ${Object.keys(PHASES).join('|')}`);
  }
  for (const w of which) if (!PHASES[w]) require(`./ui-shots-${w}`);
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('Build the web app first: npm run web:build');
  fs.mkdirSync(OUT, { recursive: true });

  const express = require('express');
  const { app } = require('../src/server/app');
  const host = express();
  host.use(express.static(DIST));
  host.use(app);
  const server: Server = host.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const browser = await chromium.launch();
  const ctx: Ctx = {
    base,
    page: async (width, theme) => {
      const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: theme, deviceScaleFactor: 1 });
      await context.addInitScript((t) => {
        try {
          localStorage.setItem('wta-theme', t);
        } catch {
          /* ignore */
        }
      }, theme);
      return context.newPage();
    },
    shot: async (page, name, opts = {}) => {
      const file = path.join(OUT, `${name}.png`);
      if (opts.element) await page.locator(opts.element).first().screenshot({ path: file });
      else await page.screenshot({ path: file, fullPage: opts.fullPage ?? false });
      console.log(`saved docs/ui/${name}.png (${fs.statSync(file).size} bytes)`);
    },
    widthCheck: async (page, name) => {
      const w = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      console.log(`${name}: scrollWidth ${w.scroll}, clientWidth ${w.client} -> ${w.scroll <= w.client ? 'no horizontal page scroll' : 'HORIZONTAL OVERFLOW'}`);
    },
  };
  try {
    for (const w of which) await PHASES[w](ctx);
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
    try {
      require('../src/db/db').closeDb();
    } catch {
      /* ignore */
    }
    for (const s of ['', '-wal', '-shm']) fs.rmSync(process.env['DB_PATH'] + s, { force: true });
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
