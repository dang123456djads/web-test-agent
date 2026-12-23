/**
 * Unit Tests – generated-tests API (src/server/product-gen-api.ts)
 * Crawl, LLM and run starter are stubbed (no browser, no real LLM); the
 * real product generator designs the cases from a fixed site map.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { registerProductGenRoutes } from '../../src/server/product-gen-api';
import { generateProductTests } from '../../src/product-gen/generate';
import { SITE_MAP_VERSION, SiteMap } from '../../src/explorer/sitemap/model';
import { DEFAULT_BUDGETS } from '../../src/explorer/sitemap/crawler';
import { DEMO_SITE_URL } from '../../src/experiment/project-paths';
import { LLMClient, LLMResponse } from '../../src/llm/types';
import { uniqueTempDir } from '../helpers/temp-dir';

const DB_FILE = path.join(os.tmpdir(), `product-gen-api-${process.pid}.db`);

const field = (id: string, type: string, extra: object = {}) => ({
  selector: `#${id}`, tag: 'input', type, name: id, id, label: id, placeholder: null, required: false, pattern: null,
  minLength: null, maxLength: null, min: null, max: null, step: null, options: [], autocomplete: null, checked: null, ...extra,
});

const mapFor = (url: string): SiteMap => ({
  version: SITE_MAP_VERSION,
  startUrl: url,
  origin: 'file://',
  ownSite: true,
  readOnlyNetwork: false,
  startedAt: '',
  finishedAt: '',
  durationMs: 0,
  budgets: DEFAULT_BUDGETS,
  used: { pages: 1, states: 1, actions: 0, maxDepthReached: 0, seconds: 0 },
  stopReason: 'frontier_exhausted',
  requests: { total: 1, byMethod: {}, blocked: 0, robotsTxt: 'not_applicable' },
  states: [{ stateId: 's0', url, title: 'Demo', depth: 0, via: { kind: 'start', fromStateId: null, label: null, selector: null }, headings: [], links: [], buttons: [], formIds: ['f'], feedback: [], elementCount: 3 }],
  forms: [
    {
      formId: 'f', stateId: 's0', url, selector: '#login-page', isFormElement: false, name: null, action: null, method: 'none', heading: 'Đăng nhập',
      fields: [field('email', 'email'), field('password', 'password')] as any,
      submit: { selector: '#login-btn', tag: 'button', type: null, label: 'Đăng nhập', role: null, submitsForm: true, href: null },
      classification: { kind: 'login', evidence: [] },
    },
  ],
  skipped: [],
  duplicateStates: 0,
  safety: { halted: false, haltReason: null, usage: { actions: 0, llmCalls: 0, elapsedMs: 0 }, limits: { maxActions: 0, maxLlmCalls: 0, maxDurationMs: 0 }, violations: [] },
  coverage: { elementsDiscovered: 0, elementsExercised: 0, ratio: 0, discovered: [], exercised: [], testsCompared: [] },
});

describe('generated-tests API', () => {
  let server: Server;
  let base: string;
  const outRoot = uniqueTempDir('product-gen-api');
  const crawl = jest.fn(async (url: string) => mapFor(url));
  const startRun = jest.fn(async () => 'report.html');
  let llm: LLMClient | null = null;
  let closeDb: () => void;
  const post = (route: string, body: unknown) => fetch(`${base}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const done = async (id: string) => {
    for (let i = 0; i < 100; i++) {
      const j = await (await fetch(`${base}/api/product-gen/${id}`)).json();
      if (j.status !== 'running') return j;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('job did not finish');
  };

  beforeAll(async () => {
    process.env['DB_PATH'] = DB_FILE;
    closeDb = require('../../src/db/db').closeDb;
    const app = express();
    app.use(express.json());
    registerProductGenRoutes(app, { crawl: crawl as any, generate: generateProductTests, createLlm: () => llm, startRun, outRoot });
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((r) => server.close(r));
    closeDb();
    delete process.env['DB_PATH'];
    fs.rmSync(outRoot, { recursive: true, force: true });
    for (const s of ['', '-wal', '-shm']) fs.rmSync(DB_FILE + s, { force: true });
  });

  it('refuses origins outside the allowlist and unknown modes; AI needs an LLM', async () => {
    expect((await post('/api/product-gen', { url: 'https://example.com/', mode: 'heuristic' })).status).toBe(403);
    expect((await post('/api/product-gen', { url: DEMO_SITE_URL, mode: 'magic' })).status).toBe(400);
    const ai = await post('/api/product-gen', { url: DEMO_SITE_URL, mode: 'ai' });
    expect(ai.status).toBe(400);
    expect((await ai.json()).error).toMatch(/Chưa cấu hình Gemini/);
    expect(crawl).not.toHaveBeenCalled();
  });

  it('heuristic: designs reviewable cases (steps, oracle confidence, verdict), saves a selection, and "Save & Run" starts one library-mode run with exactly those cases', async () => {
    const { jobId } = await (await post('/api/product-gen', { url: DEMO_SITE_URL, mode: 'heuristic' })).json();
    const job = await done(jobId);
    expect(job.status).toBe('completed');
    expect(job.result.generatorVersion).toBe('product-v2.0.2');
    expect(job.result.provenance.commit).toMatch(/^[0-9a-f]{40}$/);
    const ok = job.result.cases.filter((c: any) => c.verdict.accepted && c.verdict.runnable);
    expect(ok.length).toBeGreaterThan(0);
    expect(ok[0].raw.steps.length).toBeGreaterThan(0);
    expect(['high', 'medium', 'low']).toContain(ok[0].verdict.oracleConfidence);

    const saved = await (await post(`/api/product-gen/${jobId}/save`, { caseIds: [ok[0].caseId, 'nope'] })).json();
    expect(saved.saved).toEqual([ok[0].caseId]);
    expect(saved.refused).toEqual([{ caseId: 'nope', reason: 'Không có ca này.' }]);

    const run = await post(`/api/product-gen/${jobId}/run`, { caseIds: ok.map((c: any) => c.caseId) });
    expect(run.status).toBe(202);
    const body = await run.json();
    expect(body).toMatchObject({ mode: 'library', cases: ok.length });
    await new Promise((r) => setTimeout(r, 20));
    const [runId, url, objective, mode, options] = startRun.mock.calls[0] as any[];
    expect([runId, url, mode]).toEqual([body.runId, DEMO_SITE_URL, 'library']);
    expect(objective).toBe(`Tự sinh (heuristic): ${ok.length} ca kiểm thử`);
    expect(options.preplanned.testCases.map((t: any) => t.startUrl)).toEqual(ok.map(() => DEMO_SITE_URL));
    expect(options.preplanned.scenarioIds).toEqual(ok.map((c: any) => c.caseId));
    // heuristic runs are never labelled as AI, and replay the saved cases
    expect(options.preplanned.source).toBe('heuristic');
    expect(options.reproduce.command).toMatch(/^npm run run:command -- --url ".*" --scenarios ".*\/scenarios" --mode library$/);
    const folder = job.result.outDir as string;
    expect(fs.readdirSync(folder).filter((f) => f.startsWith('selection-')).length).toBe(2);
    expect((await post(`/api/product-gen/${jobId}/run`, { caseIds: [] })).status).toBe(400);
  });

  it('AI mode with a (stub) LLM: the LLM is called through the budgeted client and its scenarios are validated', async () => {
    const calls: string[] = [];
    llm = {
      complete: async (r) => {
        calls.push(r.userPrompt);
        return { content: JSON.stringify({ scenarios: [], renames: [] }), model: 'stub', servedModelVersion: 'stub-1', usage: { inputTokens: 5, outputTokens: 5, totalTokens: 10 } } as LLMResponse;
      },
      getEffectiveModel: () => 'stub',
    };
    const { jobId } = await (await post('/api/product-gen', { url: DEMO_SITE_URL, mode: 'ai' })).json();
    const job = await done(jobId);
    expect(job.status).toBe('completed');
    expect(calls).toHaveLength(1);
    expect(job.result.llm).toMatchObject({ calls: 1, proposed: 0, error: null });
    expect(job.result.prompt.version).toBe('product-v2.0');
    // an AI job's run is labelled AI ("generate" -> badge "AI-generated"), never heuristic
    const ok = job.result.cases.filter((c: any) => c.verdict.accepted && c.verdict.runnable);
    const run = await post(`/api/product-gen/${jobId}/run`, { caseIds: ok.map((c: any) => c.caseId) });
    expect(run.status).toBe(202);
    await new Promise((r) => setTimeout(r, 20));
    const [, , objective, mode, options] = startRun.mock.calls[startRun.mock.calls.length - 1] as any[];
    expect([objective, mode, options.preplanned.source]).toEqual([`AI sinh nâng cao: ${ok.length} ca kiểm thử`, 'generate', 'generate']);
    llm = null;
  });
});
