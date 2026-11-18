/**
 * Browser E2E – dashboard testData completion UI (GeneratePanel)
 * Drives the built React dashboard in Chromium against the exported Express app
 * on a random free port with a temporary SQLite DB and temporary product-gen
 * output root. Heuristic mode only (no LLM).
 */

import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import express from 'express';
import { Browser, chromium } from 'playwright';
import type { GenJob } from '../../src/server/product-gen-api';
import { serveFolder, StaticServer } from '../helpers/static-server';
import { uniqueTempDir } from '../helpers/temp-dir';

const ROOT = path.resolve(__dirname, '../..');
const DIST = path.join(ROOT, 'src', 'server', 'public', 'dist');
const dbFile = path.join(os.tmpdir(), `testdata-ui-e2e-${process.pid}-${Date.now()}.db`);
const outRoot = uniqueTempDir('testdata-ui-e2e-records');

process.env['DB_PATH'] = dbFile;
process.env['PRODUCT_GEN_OUT_ROOT'] = outRoot;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/server/app') as typeof import('../../src/server/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { closeDb } = require('../../src/db/db') as typeof import('../../src/db/db');

jest.setTimeout(240_000);

describe('dashboard testData completion UI (GeneratePanel)', () => {
  let site: StaticServer;
  let server: Server;
  let base: string;
  let browser: Browser;

  beforeAll(async () => {
    if (!fs.existsSync(path.join(DIST, 'index.html'))) {
      const build = spawnSync('npm', ['run', 'web:build'], {
        cwd: ROOT,
        stdio: 'inherit',
        shell: process.platform === 'win32',
        timeout: 180_000,
      });
      if (build.status !== 0) {
        throw new Error(`npm run web:build failed with status ${build.status}`);
      }
    }

    site = await serveFolder(path.join(ROOT, 'tests', 'fixtures'));
    app.use(express.static(DIST));
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    browser = await chromium.launch({ headless: true });
  });

  afterAll(async () => {
    if (browser) await browser.close();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (site) await site.close();
    try {
      closeDb();
    } catch {
      /* ignore */
    }
    delete process.env['DB_PATH'];
    delete process.env['PRODUCT_GEN_OUT_ROOT'];
    fs.rmSync(outRoot, { recursive: true, force: true });
    for (const suffix of ['', '-wal', '-shm']) {
      fs.rmSync(dbFile + suffix, { force: true });
    }
  });

  it('completes a positive case when testData and expected outcome are submitted in the UI, updating both UI and API', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    try {
      await page.goto(`${base}/dist/index.html`);
      await page.locator('.signal--online').waitFor({ timeout: 30_000 });
      await page.waitForFunction(() => {
        const input = document.querySelector('#url-input') as HTMLInputElement | null;
        return Boolean(input && input.value.length > 0);
      });

      await page.getByRole('button', { name: 'Tự sinh (heuristic, không cần AI)' }).click();
      await page.locator('#url-input').fill(`${site.base}/booking-app/index.html`);

      const genResPromise = page.waitForResponse(
        (res) => res.url().endsWith('/api/product-gen') && res.request().method() === 'POST'
      );
      await page.getByRole('button', { name: 'SINH TEST', exact: true }).click();
      const genRes = await genResPromise;
      expect(genRes.status()).toBe(202);
      const { jobId } = (await genRes.json()) as { jobId: string };
      expect(typeof jobId).toBe('string');

      await page.locator('.gen-case, .gen-case--off').first().waitFor({ timeout: 120_000 });
      const item = page.locator('li', { has: page.getByText('Điền dữ liệu hợp lệ rồi gửi') }).first();
      await item.waitFor();

      expect(await item.getAttribute('class')).toContain('gen-case--off');
      expect(await item.locator('input[type="checkbox"]').isDisabled()).toBe(true);
      expect(await item.locator('.gen-tag--bad').innerText()).toBe('cần dữ liệu thử');

      const beforeJob = (await (await fetch(`${base}/api/product-gen/${jobId}`)).json()) as GenJob;
      const beforeCase = beforeJob.result!.cases.find((c) => c.technique === 'success-path')!;
      expect(beforeCase).toBeDefined();
      expect(beforeCase.verdict).toMatchObject({ isPositive: true, accepted: true, runnable: false });
      expect(beforeCase.verdict.validationFlags).toContain('needs_test_data');

      await item.getByText('Bổ sung dữ liệu để chạy ca này').click();
      await item.getByLabel('Giá trị cho Nhập "Họ tên"').fill('Nguyễn An');
      await item.getByLabel('Giá trị cho Nhập "Số người"').fill('3');
      await item.getByLabel('Giá trị cho Chọn "Phòng"').fill('b');
      await item.getByLabel('Phần tử (CSS selector, ví dụ #ket-qua)').fill('#booking-result');
      await item.getByLabel('Nội dung mong đợi').fill('Đã đặt Phòng B cho Nguyễn An (3 người)');

      const completeResPromise = page.waitForResponse(
        (res) => res.url().includes(`/api/product-gen/${jobId}/cases/`) && res.url().endsWith('/complete') && res.request().method() === 'POST'
      );
      await item.getByRole('button', { name: 'Áp dụng và kiểm tra lại' }).click();
      const completeRes = await completeResPromise;
      expect(completeRes.status()).toBe(200);

      await item.locator('.gen-ok').waitFor({ timeout: 10_000 });
      expect(await item.locator('.gen-ok').innerText()).toBe(
        'Đã bổ sung dữ liệu và kết quả mong đợi của bạn; validator chấp nhận.'
      );
      expect(await item.getAttribute('class')).toBe('gen-case');
      expect(await item.locator('input[type="checkbox"]').isDisabled()).toBe(false);
      expect(await item.locator('input[type="checkbox"]').isChecked()).toBe(true);
      expect(await item.locator('.gen-conf--high').innerText()).toBe('oracle cao');
      expect(await item.locator('.gen-tag--bad').count()).toBe(0);
      expect(await item.locator('details.gen-complete-wrap').count()).toBe(0);

      const afterJob = (await (await fetch(`${base}/api/product-gen/${jobId}`)).json()) as GenJob;
      const afterCase = afterJob.result!.cases.find((c) => c.technique === 'success-path')!;
      expect(afterCase).toBeDefined();
      expect(afterCase.completedFrom).toBe(beforeCase.caseId);
      expect(afterCase.caseId).not.toBe(beforeCase.caseId);
      expect(afterCase.verdict).toMatchObject({
        isPositive: true,
        accepted: true,
        runnable: true,
        oracleConfidence: 'high',
      });
      expect(afterCase.verdict.validationFlags).not.toContain('needs_test_data');

      const filledSteps = afterCase.raw.steps.filter((s) => s.action.type === 'fill' || s.action.type === 'select');
      expect(filledSteps.map((s) => ({ target: s.action.target_description, value: s.action.value }))).toEqual([
        { target: '#guest', value: 'Nguyễn An' },
        { target: '#people', value: '3' },
        { target: '#room', value: 'b' },
      ]);
      expect(afterCase.raw.assertions).toEqual([
        {
          type: 'element_text',
          target: '#booking-result',
          expected: 'Đã đặt Phòng B cho Nguyễn An (3 người)',
          description: 'Kết quả mong đợi do người dùng nhập',
        },
      ]);
    } finally {
      await context.close();
    }
  });

  it('shows the server validation error in the UI when submitted without testData and keeps the case not runnable', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    try {
      await page.goto(`${base}/dist/index.html`);
      await page.locator('.signal--online').waitFor({ timeout: 30_000 });
      await page.waitForFunction(() => {
        const input = document.querySelector('#url-input') as HTMLInputElement | null;
        return Boolean(input && input.value.length > 0);
      });

      await page.getByRole('button', { name: 'Tự sinh (heuristic, không cần AI)' }).click();
      await page.locator('#url-input').fill(`${site.base}/booking-app/index.html`);

      const genResPromise = page.waitForResponse(
        (res) => res.url().endsWith('/api/product-gen') && res.request().method() === 'POST'
      );
      await page.getByRole('button', { name: 'SINH TEST', exact: true }).click();
      const genRes = await genResPromise;
      expect(genRes.status()).toBe(202);
      const { jobId } = (await genRes.json()) as { jobId: string };

      await page.locator('.gen-case, .gen-case--off').first().waitFor({ timeout: 120_000 });
      const item = page.locator('li', { has: page.getByText('Điền dữ liệu hợp lệ rồi gửi') }).first();
      await item.waitFor();

      await item.getByText('Bổ sung dữ liệu để chạy ca này').click();
      await item.getByLabel('Phần tử (CSS selector, ví dụ #ket-qua)').fill('#booking-result');
      await item.getByLabel('Nội dung mong đợi').fill('Đã đặt Phòng B cho Nguyễn An (3 người)');

      const completeResPromise = page.waitForResponse(
        (res) => res.url().includes(`/api/product-gen/${jobId}/cases/`) && res.url().endsWith('/complete') && res.request().method() === 'POST'
      );
      await item.getByRole('button', { name: 'Áp dụng và kiểm tra lại' }).click();
      const completeRes = await completeResPromise;
      expect(completeRes.status()).toBe(400);

      const alert = item.locator('[role="alert"]');
      await alert.waitFor({ timeout: 10_000 });
      expect(await alert.innerText()).toBe(
        'Thiếu dữ liệu cho: Nhập "Họ tên", Nhập "Số người", Chọn "Phòng". Mỗi ô phải do bạn nhập hoặc bạn bấm "Dùng gợi ý".'
      );
      expect(await item.locator('.gen-ok').count()).toBe(0);
      expect(await item.getAttribute('class')).toContain('gen-case--off');
      expect(await item.locator('input[type="checkbox"]').isDisabled()).toBe(true);
      expect(await item.locator('.gen-tag--bad').innerText()).toBe('cần dữ liệu thử');

      const afterJob = (await (await fetch(`${base}/api/product-gen/${jobId}`)).json()) as GenJob;
      const afterCase = afterJob.result!.cases.find((c) => c.technique === 'success-path')!;
      expect(afterCase).toBeDefined();
      expect(afterCase.completedFrom).toBeUndefined();
      expect(afterCase.verdict.runnable).toBe(false);
      expect(afterCase.verdict.validationFlags).toContain('needs_test_data');
    } finally {
      await context.close();
    }
  });
});
