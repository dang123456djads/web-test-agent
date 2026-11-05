/**
 * Unit Tests – exploration API (src/server/explore-api.ts)
 * Crawl and run starter are stubbed: no browser, no LLM. Checks origin
 * enforcement, budgets, result shape, and that selected targets go to the
 * run path with mode "library" (or "auto" when AI was picked) while
 * dangerous targets are refused.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { registerExploreRoutes } from '../../src/server/explore-api';
import { SiteMap, SITE_MAP_VERSION } from '../../src/explorer/sitemap/model';
import { DEFAULT_BUDGETS } from '../../src/explorer/sitemap/crawler';
import { DEMO_SITE_URL } from '../../src/experiment/project-paths';
import { uniqueTempDir } from '../helpers/temp-dir';

const DB_FILE = path.join(os.tmpdir(), `explore-api-${process.pid}.db`);

const fakeMap = (url: string, budgets: any): SiteMap => ({
  version: SITE_MAP_VERSION,
  startUrl: url,
  origin: 'file://',
  ownSite: true,
  readOnlyNetwork: false,
  startedAt: '2026-11-05T00:00:00.000Z',
  finishedAt: '2026-11-05T00:00:01.000Z',
  durationMs: 1000,
  budgets,
  used: { pages: 1, states: 1, actions: 0, maxDepthReached: 0, seconds: 1 },
  stopReason: 'frontier_exhausted',
  requests: { total: 2, byMethod: { GET: 2 }, blocked: 0, robotsTxt: 'not_applicable' },
  states: [
    {
      stateId: 's0',
      url,
      title: 'Demo',
      depth: 0,
      via: { kind: 'start', fromStateId: null, label: null, selector: null },
      headings: [{ level: 1, text: 'Demo' }],
      links: [],
      buttons: [],
      formIds: ['f1'],
      feedback: [],
      elementCount: 3,
    },
  ],
  forms: [
    {
      formId: 'f1',
      stateId: 's0',
      url,
      selector: '#login-page',
      isFormElement: false,
      name: null,
      action: null,
      method: 'none',
      heading: 'Đăng nhập',
      fields: [
        { selector: '#email', tag: 'input', type: 'email', name: 'email', id: 'email', label: 'Email', placeholder: null, required: false, pattern: null, minLength: null, maxLength: null, min: null, max: null, step: null, options: [], autocomplete: null, checked: null },
        { selector: '#password', tag: 'input', type: 'password', name: 'password', id: 'password', label: 'Password', placeholder: null, required: false, pattern: null, minLength: null, maxLength: null, min: null, max: null, step: null, options: [], autocomplete: null, checked: null },
      ],
      submit: { selector: '#login-btn', tag: 'button', type: null, label: 'Đăng nhập', role: null, submitsForm: true, href: null },
      classification: { kind: 'login', evidence: ['1 ô mật khẩu'] },
    },
  ],
  skipped: [{ kind: 'control', target: 'Xoá tài khoản', reason: 'dangerous_control', detail: 'destructive', stateId: 's0' }],
  duplicateStates: 0,
  safety: { halted: false, haltReason: null, usage: { actions: 0, llmCalls: 0, elapsedMs: 1 }, limits: { maxActions: 40, maxLlmCalls: 0, maxDurationMs: 60000 }, violations: [] },
  coverage: { elementsDiscovered: 0, elementsExercised: 0, ratio: 0, discovered: [], exercised: [], testsCompared: [] },
});

describe('exploration API', () => {
  let server: Server;
  let base: string;
  const outDir = uniqueTempDir('explore-api');
  const crawl = jest.fn(async (url: string, opts: any) => {
    opts.onProgress?.({ type: 'page', msg: 'Trang (độ sâu 0): Demo', used: { pages: 1, states: 1, actions: 0, seconds: 0.1 } });
    return fakeMap(url, opts.budgets);
  });
  const startRun = jest.fn(async () => 'report.html');
  let closeDb: () => void;

  const post = (route: string, body: unknown) => fetch(`${base}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const waitDone = async (id: string) => {
    for (let i = 0; i < 50; i++) {
      const ex = await (await fetch(`${base}/api/explore/${id}`)).json();
      if (ex.status !== 'running') return ex;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('exploration did not finish');
  };

  beforeAll(async () => {
    process.env['DB_PATH'] = DB_FILE;
    closeDb = require('../../src/db/db').closeDb;
    const app = express();
    app.use(express.json());
    registerExploreRoutes(app, { crawl: crawl as any, startRun, outDir });
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((r) => server.close(r));
    closeDb();
    delete process.env['DB_PATH'];
    fs.rmSync(outDir, { recursive: true, force: true });
    for (const s of ['', '-wal', '-shm']) fs.rmSync(DB_FILE + s, { force: true });
  });

  it('refuses origins outside the allowlist (403) and never crawls them', async () => {
    const res = await post('/api/explore', { url: 'https://example.com/' });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/not on the dashboard allowlist/);
    expect(crawl).not.toHaveBeenCalled();
  });

  it('starts a crawl with clamped budgets, streams progress, returns site map, targets and coverage', async () => {
    const res = await post('/api/explore', { url: DEMO_SITE_URL, budgets: { maxPages: 999, maxDepth: 1, maxActions: 5, maxSeconds: 20, delayMs: 0 } });
    expect(res.status).toBe(202);
    const { exploreId, budgets } = await res.json();
    expect(budgets).toEqual({ ...DEFAULT_BUDGETS, maxPages: 50, maxDepth: 1, maxActions: 5, maxSeconds: 20, delayMs: 0 });
    const ex = await waitDone(exploreId);
    expect(ex.status).toBe('completed');
    expect(ex.siteMap.forms[0].classification.kind).toBe('login');
    expect(ex.targets.length).toBeGreaterThan(3);
    // coverage against the hand-written library: its login tests touch #email / #password on this page
    expect(ex.siteMap.coverage.elementsExercised).toBeGreaterThanOrEqual(2);
    expect(fs.existsSync(path.join(outDir, `${exploreId}.json`))).toBe(true);
    const sse = await (await fetch(`${base}/api/explore/${exploreId}/stream`)).text();
    expect(sse).toContain('Trang (độ sâu 0): Demo');
    expect(sse).toContain('"event":"run_complete"');
  });

  it('routes selected targets to the run path: library by default, auto when AI was picked; dangerous refused', async () => {
    const { exploreId } = await (await post('/api/explore', { url: DEMO_SITE_URL })).json();
    const ex = await waitDone(exploreId);
    const empty = ex.targets.find((t: any) => t.requirement.startsWith('Đăng nhập khi bỏ trống'));
    const danger = ex.targets.find((t: any) => t.risks.includes('dangerous'));
    startRun.mockClear();
    const res = await post(`/api/explore/${exploreId}/run`, { targetIds: [empty.id, danger.id, 'nope'] });
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.mode).toBe('library');
    expect(body.runs).toEqual([expect.objectContaining({ targetId: empty.id, objective: empty.requirement, mode: 'library', url: DEMO_SITE_URL })]);
    expect(body.refused.map((r: any) => r.targetId)).toEqual([danger.id, 'nope']);
    await new Promise((r) => setTimeout(r, 30));
    expect(startRun).toHaveBeenCalledWith(body.runs[0].runId, DEMO_SITE_URL, empty.requirement, 'library');

    const ai = await (await post(`/api/explore/${exploreId}/run`, { targetIds: [empty.id], ai: true })).json();
    expect(ai.mode).toBe('auto');
    expect((await post(`/api/explore/${exploreId}/run`, { targetIds: [] })).status).toBe(400);
  });
});
