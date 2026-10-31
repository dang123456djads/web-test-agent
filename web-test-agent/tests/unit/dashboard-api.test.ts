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
import { pathToFileURL } from 'url';

jest.mock('../../src/server/runner', () => ({
  executeRun: jest.fn(async () => 'report.html'),
}));

const DB_FILE = path.join(os.tmpdir(), `dashboard-api-test-${process.pid}.db`);
/** This checkout's demo site (the origin policy only allows the project's own folder) */
const OWN_DEMO_URL = pathToFileURL(path.resolve(__dirname, '../../demo-site/index.html')).href;
/** The library's scenarios point at the main checkout's demo site */
const LIBRARY_DEMO_URL = 'file:///d:/NCKH_TestWeb/web-test-agent/demo-site/index.html';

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
    const res = await post('/api/runs', { url: OWN_DEMO_URL, objective: 'đăng xuất', mode: 'library' });
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body).toMatchObject({ status: 'running', mode: 'library' });
    expect(executeRun).toHaveBeenCalledWith(body.runId, OWN_DEMO_URL, 'đăng xuất', 'library');

    const run = await (await fetch(`${base}/api/runs/${body.runId}`)).json();
    expect(run).toMatchObject({ runId: body.runId, mode: 'library', source: null, partial: false, uncoveredTerms: [] });
  });

  it('stays backward compatible: no mode means auto', async () => {
    const res = await post('/api/runs', { url: OWN_DEMO_URL, objective: 'login' });
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.mode).toBe('auto');
    expect(executeRun).toHaveBeenCalledWith(body.runId, OWN_DEMO_URL, 'login', 'auto');
  });

  it('rejects an unknown mode', async () => {
    const res = await post('/api/runs', { url: OWN_DEMO_URL, objective: 'login', mode: 'llm-only' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('mode must be one of: auto, library, generate');
    expect(executeRun).not.toHaveBeenCalled();
  });

  it('previews mode and partial coverage without running anything', async () => {
    const res = await post('/api/plan', { url: LIBRARY_DEMO_URL, command: 'đăng nhập và giỏ hàng', mode: 'library' });
    expect(res.status).toBe(200);
    const plan = await res.json();
    expect(plan).toMatchObject({ source: 'library', mode: 'library', partial: true, uncoveredTerms: ['cart'] });
    expect(plan.tests).toHaveLength(7);
    expect(executeRun).not.toHaveBeenCalled();
  });

  describe('origin allowlist', () => {
    const NOT_ALLOWED =
      'URL rejected: origin https://example.com is not on the dashboard allowlist (docs/origin-allowlist.json). ' +
      'Add it to allowedOrigins there, or to the DASHBOARD_EXTRA_ORIGINS environment variable, to test it.';

    it('rejects an origin outside the allowlist with 403 and starts nothing', async () => {
      const res = await post('/api/runs', { url: 'https://example.com/login', objective: 'login' });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: NOT_ALLOWED, origin: 'https://example.com' });
      expect(executeRun).not.toHaveBeenCalled();
      const runs = (await (await fetch(`${base}/api/runs`)).json()).runs;
      expect(runs.some((r: { url: string }) => r.url.includes('example.com'))).toBe(false);
    });

    it('still rejects with allowExternal: true while the policy file keeps the override off', async () => {
      const res = await post('/api/runs', { url: 'example.com', objective: 'login', allowExternal: true });
      expect(res.status).toBe(403);
      expect((await res.json()).error).toBe(
        `${NOT_ALLOWED} allowExternal was requested, but allowExternalOverride is false in docs/origin-allowlist.json.`
      );
      expect(executeRun).not.toHaveBeenCalled();
    });

    it('rejects local files outside the demo site', async () => {
      const outside = pathToFileURL(path.resolve(__dirname, '../../package.json')).href;
      const res = await post('/api/runs', { url: outside, objective: 'login' });
      expect(res.status).toBe(403);
      expect((await res.json()).error).toMatch(/outside the allowed folders \(demo-site\)/);
    });

    it('accepts allowlisted origins and stores the normalized URL', async () => {
      for (const url of ['https://practicetestautomation.com/practice-test-login/', 'http://localhost:5173/', 'practicetestautomation.com/x']) {
        const res = await post('/api/runs', { url, objective: 'login', mode: 'library' });
        expect(res.status).toBe(202);
      }
      expect(executeRun.mock.calls.map((c) => c[1])).toEqual([
        'https://practicetestautomation.com/practice-test-login/',
        'http://localhost:5173/',
        'https://practicetestautomation.com/x',
      ]);
    });

    it('reports the origin decision in the plan preview', async () => {
      const plan = await (await post('/api/plan', { url: 'https://example.com/', command: 'login' })).json();
      expect(plan).toMatchObject({ originAllowed: false, originMessage: NOT_ALLOWED });
    });
  });
});
