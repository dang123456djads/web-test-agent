/**
 * E2E – a positive booking case becomes runnable only after the user supplies
 * data AND an expected outcome (no LLM)
 * Real crawl of a local booking fixture (127.0.0.1, allowed origin), real
 * heuristic design, the existing validator unchanged (RQ1 rule: a positive
 * case needs user test data), the same HTTP calls the review screen makes,
 * then a real run of the completed case. Records and reports go to temp dirs.
 */

import * as fs from 'fs';
import * as path from 'path';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { registerProductGenRoutes } from '../../src/server/product-gen-api';
import { crawlSiteMap } from '../../src/explorer/sitemap/crawler';
import { generateProductTests } from '../../src/product-gen/generate';
import { executeRun } from '../../src/server/runner';
import { getRun } from '../../src/server/runs-store';
import { loadReportV2 } from '../../src/report-v2/writer';
import { uniqueTempDir } from '../helpers/temp-dir';
import { serveFolder, StaticServer } from '../helpers/static-server';

const ROOT = path.resolve(__dirname, '../..');

describe('positive booking case on the review screen', () => {
  let site: StaticServer;
  let server: Server;
  let api: string;
  const outRoot = uniqueTempDir('positive-case-records');
  const reportsRoot = uniqueTempDir('positive-case-reports');
  const runs: Array<Promise<unknown>> = [];
  const post = (route: string, body: unknown) => fetch(`${api}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  beforeAll(async () => {
    site = await serveFolder(path.join(ROOT, 'tests/fixtures'));
    const app = express();
    app.use(express.json());
    registerProductGenRoutes(app, {
      crawl: (url, opts) => crawlSiteMap(url, { ...opts, budgets: { maxPages: 1, maxDepth: 0, maxActions: 10, maxSeconds: 60, delayMs: 0 } }),
      generate: generateProductTests,
      createLlm: () => null,
      startRun: (runId, url, objective, mode, options) => {
        const p = executeRun(runId, url, objective, mode, { ...options, reportsRoot });
        runs.push(p);
        return p;
      },
      outRoot,
    });
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await Promise.allSettled(runs);
    await new Promise((r) => server.close(r));
    await site.close();
    fs.rmSync(outRoot, { recursive: true, force: true });
    fs.rmSync(reportsRoot, { recursive: true, force: true });
  });

  it('needs both the data and the expected outcome from the user, then runs and passes', async () => {
    const { jobId } = await (await post('/api/product-gen', { url: `${site.base}/booking-app/index.html`, mode: 'heuristic' })).json();
    let job: any;
    for (let i = 0; i < 300; i++) {
      job = await (await fetch(`${api}/api/product-gen/${jobId}`)).json();
      if (job.status !== 'running') break;
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(job.status).toBe('completed');

    // 1. The success path is designed with constraint-derived values, but is NOT runnable: no user data, no user oracle
    const positive = job.result.cases.find((c: any) => c.technique === 'success-path');
    expect(positive).toBeDefined();
    expect(positive.verdict).toMatchObject({ isPositive: true, accepted: true, runnable: false });
    expect(positive.verdict.validationFlags).toEqual(expect.arrayContaining(['needs_test_data']));
    expect(positive.raw.assertions).toEqual([{ type: 'no_error', description: 'Không có thông báo lỗi hiển thị' }]);
    const fills = positive.raw.steps.filter((s: any) => s.action.type === 'fill' || s.action.type === 'select');
    expect(fills.map((s: any) => s.action.target_description)).toEqual(['#guest', '#people', '#room']);
    const suggestions = Object.fromEntries(fills.map((s: any) => [s.action.target_description, s.action.value]));
    expect((await post(`/api/product-gen/${jobId}/run`, { caseIds: [positive.caseId] })).status).toBe(400);

    const expected = { success: [{ type: 'element_text', target: '#booking-result', expected: 'Đã đặt Phòng B cho Nguyễn An (3 người)' }] };
    const data = { '#guest': 'Nguyễn An', '#people': '3', '#room': 'b' };

    // 2. Data without an expected outcome: refused (the system never sets the oracle itself)
    const noOracle = await post(`/api/product-gen/${jobId}/cases/${positive.caseId}/complete`, { testData: data });
    expect(noOracle.status).toBe(400);
    expect((await noOracle.json()).error).toMatch(/^Cần ít nhất một kết quả mong đợi do bạn nhập/);

    // 3. An expected outcome without the data: refused, naming the missing fields (suggestions are not accepted for the user)
    const noData = await post(`/api/product-gen/${jobId}/cases/${positive.caseId}/complete`, { testData: { '#guest': 'Nguyễn An' }, expected });
    expect(noData.status).toBe(400);
    expect((await noData.json()).error).toBe('Thiếu dữ liệu cho: Nhập "Số người", Chọn "Phòng". Mỗi ô phải do bạn nhập hoặc bạn bấm "Dùng gợi ý".');

    // 4. Data + expected outcome from the user: the unchanged validator now accepts it as runnable
    const ok = await post(`/api/product-gen/${jobId}/cases/${positive.caseId}/complete`, { testData: data, expected });
    expect(ok.status).toBe(200);
    const { case: done, record } = await ok.json();
    expect(done.completedFrom).toBe(positive.caseId);
    expect(done.caseId).not.toBe(positive.caseId);
    expect(done.verdict).toMatchObject({ isPositive: true, accepted: true, runnable: true, oracleConfidence: 'high' });
    expect(done.verdict.validationFlags).not.toContain('needs_test_data');
    expect(done.verdict.validationFlags).not.toContain('outcome_unobservable');
    expect(done.raw.steps.filter((s: any) => s.action.value !== undefined).map((s: any) => s.action.value)).toEqual(['Nguyễn An', '3', 'b']);
    expect(done.raw.assertions).toEqual([{ ...expected.success[0], description: 'Kết quả mong đợi do người dùng nhập' }]);
    // the suggestions were never what the user typed here, and the job now holds the completed case instead
    expect(suggestions['#guest']).not.toBe('Nguyễn An');
    const after = await (await fetch(`${api}/api/product-gen/${jobId}`)).json();
    expect(after.result.cases.some((c: any) => c.caseId === positive.caseId)).toBe(false);

    // 5. Recorded next to the run record: replayable scenario + completion log
    const folder = after.result.outDir as string;
    expect(fs.existsSync(path.join(folder, 'scenarios', `${done.caseId}.json`))).toBe(true);
    const log = JSON.parse(fs.readFileSync(path.join(folder, 'completions.json'), 'utf-8'));
    expect(log[0]).toMatchObject({ from: positive.caseId, to: done.caseId, runnable: true, testData: data, scenarioSaved: true });
    expect(path.resolve(record)).toBe(path.join(folder, 'completions.json'));

    // 6. Save & Run: a real run of the completed case passes on the fixture
    const run = await post(`/api/product-gen/${jobId}/run`, { caseIds: [done.caseId] });
    expect(run.status).toBe(202);
    const { runId } = await run.json();
    await Promise.allSettled(runs);
    expect(getRun(runId)?.status).toBe('completed');
    const report = loadReportV2(runId, reportsRoot)!;
    expect(report.header.source).toBe('heuristic-generated');
    expect(report.tests.map((t) => t.verdict)).toEqual(['PASS']);
    expect(report.tests[0].assertions[0]).toMatchObject({ type: 'element_text', expected: expected.success[0].expected, passed: true });
  }, 240_000);
});
