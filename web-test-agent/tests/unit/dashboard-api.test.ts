/**
 * Unit Tests – dashboard run API (src/server/app.ts)
 * The runner is mocked: no browser and no LLM; only request handling and
 * the run record are exercised.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

jest.mock('../../src/server/runner', () => ({
  executeRun: jest.fn(async () => 'report.html'),
}));

const DB_FILE = path.join(os.tmpdir(), `dashboard-api-test-${process.pid}.db`);
const DEMO_URL = 'file:///d:/NCKH_TestWeb/web-test-agent/demo-site/index.html';

function cleanup(): void {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(DB_FILE + suffix);
    } catch {
      // not there
    }
  }
}

describe('dashboard run API', () => {
  let server: Server;
  let base: string;
  let executeRun: jest.Mock;
  let closeDb: () => void;

  const post = (route: string, body: unknown) =>
    fetch(`${base}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  beforeAll(async () => {
    cleanup();
    process.env['DB_PATH'] = DB_FILE;
    const { app } = require('../../src/server/app');
    executeRun = require('../../src/server/runner').executeRun;
    closeDb = require('../../src/db/db').closeDb;
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    closeDb();
    delete process.env['DB_PATH'];
    cleanup();
  });

  beforeEach(() => executeRun.mockClear());

  it('accepts a mode, passes it to the runner and returns it with the run', async () => {
    const res = await post('/api/runs', { url: DEMO_URL, objective: 'đăng xuất', mode: 'library' });
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body).toMatchObject({ status: 'running', mode: 'library' });
    expect(executeRun).toHaveBeenCalledWith(body.runId, DEMO_URL, 'đăng xuất', 'library');

    const run = await (await fetch(`${base}/api/runs/${body.runId}`)).json();
    expect(run).toMatchObject({ runId: body.runId, mode: 'library', source: null, partial: false, uncoveredTerms: [] });
  });

  it('stays backward compatible: no mode means auto', async () => {
    const res = await post('/api/runs', { url: DEMO_URL, objective: 'login' });
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.mode).toBe('auto');
    expect(executeRun).toHaveBeenCalledWith(body.runId, DEMO_URL, 'login', 'auto');
  });

  it('rejects an unknown mode', async () => {
    const res = await post('/api/runs', { url: DEMO_URL, objective: 'login', mode: 'llm-only' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('mode must be one of: auto, library, generate');
    expect(executeRun).not.toHaveBeenCalled();
  });

  it('previews mode and partial coverage without running anything', async () => {
    const res = await post('/api/plan', { url: DEMO_URL, command: 'đăng nhập và giỏ hàng', mode: 'library' });
    expect(res.status).toBe(200);
    const plan = await res.json();
    expect(plan).toMatchObject({ source: 'library', mode: 'library', partial: true, uncoveredTerms: ['cart'] });
    expect(plan.tests).toHaveLength(7);
    expect(executeRun).not.toHaveBeenCalled();
  });
});
