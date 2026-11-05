/**
 * Unit Tests – dashboard report v2 API (src/server/app.ts)
 * GET /api/runs/:id/report and /api/runs/:id/compare over report files
 * written by the builder; the runner is mocked (no browser, no LLM).
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { buildReportV2, EMPTY_LLM_USAGE } from '../../src/report-v2/builder';
import { DEFAULT_REPORTS_ROOT, writeReportV2 } from '../../src/report-v2/writer';

jest.mock('../../src/server/runner', () => ({ executeRun: jest.fn(async () => 'report.html') }));

const DB_FILE = path.join(os.tmpdir(), `dashboard-report-api-${process.pid}.db`);
const IDS = ['0a000000-0000-4000-8000-0000000000a1', '0a000000-0000-4000-8000-0000000000a2'];

const report = (runId: string, startedAt: string, verdictPass: boolean, durationMs: number) =>
  buildReportV2({
    runId,
    command: 'Counter',
    source: 'library',
    mode: 'library',
    url: 'http://127.0.0.1:1/',
    startedAt,
    finishedAt: startedAt,
    commitHash: null,
    browserVersion: null,
    tests: [
      {
        testCaseId: 'ref-counter-increment',
        name: 'Counter tăng 1 khi bấm +',
        startUrl: 'http://127.0.0.1:1/',
        durationMs,
        steps: [],
        assertions: [{ type: 'element_text', description: 'Counter = 1', target: '#counter-value', expected: '1', actual: verdictPass ? '1' : '2', passed: verdictPass }],
        healing: [],
        finalScreenshot: null,
      },
    ],
    safety: { halted: false, haltReason: null, usage: { actions: 1, llmCalls: 0, elapsedMs: 1 }, limits: { maxActions: 200, maxLlmCalls: 50, maxDurationMs: 1 }, violations: [] },
    readOnlyNetwork: true,
    llm: EMPTY_LLM_USAGE,
  });

describe('dashboard report v2 API', () => {
  let server: Server;
  let base: string;
  let closeDb: () => void;

  beforeAll(async () => {
    process.env['DB_PATH'] = DB_FILE;
    const { app } = require('../../src/server/app');
    const store = require('../../src/server/runs-store');
    closeDb = require('../../src/db/db').closeDb;
    store.createRun({ id: IDS[0], url: 'http://127.0.0.1:1/', objective: 'Counter', startedAt: Date.parse('2026-11-05T09:00:00Z'), mode: 'library' });
    store.createRun({ id: IDS[1], url: 'http://127.0.0.1:1/', objective: 'Counter', startedAt: Date.parse('2026-11-05T10:00:00Z'), mode: 'library' });
    writeReportV2(report(IDS[0], '2026-11-05T09:00:00.000Z', true, 900));
    writeReportV2(report(IDS[1], '2026-11-05T10:00:00.000Z', false, 1000));
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    closeDb();
    delete process.env['DB_PATH'];
    for (const id of IDS) fs.rmSync(path.join(DEFAULT_REPORTS_ROOT, id), { recursive: true, force: true });
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(DB_FILE + suffix, { force: true });
  });

  it('serves the detailed report with download links, and the files themselves', async () => {
    const res = await fetch(`${base}/api/runs/${IDS[1]}/report`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.report.schemaVersion).toBe('report-v2.0');
    expect(body.report.tests[0].verdict).toBe('FAIL');
    expect(body.files).toEqual({
      json: `/reports/${IDS[1]}/report.json`,
      html: `/reports/${IDS[1]}/report.html`,
      junit: `/reports/${IDS[1]}/junit.xml`,
      base: `/reports/${IDS[1]}/`,
    });
    const junit = await fetch(`${base}${body.files.junit}`);
    expect(junit.status).toBe(200);
    expect(await junit.text()).toContain('<testsuites');
  });

  it('compares each test with its previous run', async () => {
    const body = await (await fetch(`${base}/api/runs/${IDS[1]}/compare`)).json();
    expect(body.tests).toEqual([
      expect.objectContaining({ name: 'Counter tăng 1 khi bấm +', verdictChanged: true, durationDeltaMs: 100, previous: expect.objectContaining({ runId: IDS[0], verdict: 'PASS' }) }),
    ]);
  });

  it('404 for runs without a detailed report, and for unsafe ids', async () => {
    expect((await fetch(`${base}/api/runs/0a000000-0000-4000-8000-0000000000ff/report`)).status).toBe(404);
    expect((await fetch(`${base}/api/runs/..%2F..%2Fpackage/report`)).status).toBe(404);
    expect((await fetch(`${base}/api/runs/0a000000-0000-4000-8000-0000000000ff/compare`)).status).toBe(404);
  });
});
