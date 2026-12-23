/**
 * Unit Tests – dashboard AI vs heuristic generation path (src/server/product-gen-api.ts)
 * Uses injected stubs only (crawl, generate, createLlm, startRun): no real LLM,
 * no browser, no network. Pins down how mode 'ai' vs 'heuristic' determines the
 * run's plan mode, preplanned source, and objective.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { registerProductGenRoutes } from '../../src/server/product-gen-api';
import type { ProductCase, ProductGenOptions, ProductGenResult } from '../../src/product-gen/generate';
import { PRODUCT_GEN_VERSION, PRODUCT_PROMPT_VERSION } from '../../src/product-gen/context';
import { SITE_MAP_VERSION, type SiteMap } from '../../src/explorer/sitemap/model';
import { DEFAULT_BUDGETS } from '../../src/explorer/sitemap/crawler';
import { DEMO_SITE_URL } from '../../src/experiment/project-paths';
import type { LLMClient, LLMResponse } from '../../src/llm/types';
import type { TestCase } from '../../src/generator/types';
import type { PlanMode } from '../../src/server/command-planner';
import type { ExecuteRunOptions } from '../../src/server/runner';
import { uniqueTempDir } from '../helpers/temp-dir';

const DB_FILE = path.join(os.tmpdir(), `product-gen-ai-path-${process.pid}.db`);

const field = (id: string, type: string) => ({
  selector: `#${id}`,
  tag: 'input',
  type,
  name: id,
  id,
  label: id,
  placeholder: null,
  required: false,
  pattern: null,
  minLength: null,
  maxLength: null,
  min: null,
  max: null,
  step: null,
  options: [],
  autocomplete: null,
  checked: null,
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
  states: [
    {
      stateId: 's0',
      url,
      title: 'Demo',
      depth: 0,
      via: { kind: 'start', fromStateId: null, label: null, selector: null },
      headings: [],
      links: [],
      buttons: [],
      formIds: ['f'],
      feedback: [],
      elementCount: 3,
    },
  ],
  forms: [
    {
      formId: 'f',
      stateId: 's0',
      url,
      selector: '#login-page',
      isFormElement: false,
      name: null,
      action: null,
      method: 'none',
      heading: 'Đăng nhập',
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

const stubTestCase: TestCase = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Stub empty login case',
  description: 'Submit login form with empty fields',
  startUrl: DEMO_SITE_URL,
  preconditions: [],
  steps: [
    {
      order: 1,
      action: {
        id: '00000000-0000-4000-8000-000000000002',
        type: 'click',
        target_description: '#login-btn',
      },
      locator: '#login-btn',
    },
  ],
  assertions: [
    {
      type: 'element_visible',
      target: '#login-btn',
      description: 'Login button remains visible',
    },
  ],
  metadata: {
    generatedAt: '2026-01-01T00:00:00.000Z',
    agentGoal: 'stub-goal',
    stepCount: 1,
    durationMs: 0,
    framework: 'playwright',
    tags: [],
  },
};

const acceptedCase: ProductCase = {
  caseId: 'stub-case-1',
  origin: 'deterministic',
  formId: 'f',
  technique: 'empty_required',
  name: 'Stub empty login case',
  rationale: 'Stub rationale for empty form submission',
  raw: {
    name: 'Stub empty login case',
    description: 'Submit login form with empty fields',
    category: 'negative_empty',
    isPositive: false,
    steps: [{ order: 1, action: { type: 'click', target_description: '#login-btn' } }],
    assertions: [{ type: 'element_visible', target: '#login-btn', description: 'Login button remains visible' }],
  },
  verdict: {
    accepted: true,
    runnable: true,
    validationFlags: [],
    oracleConfidence: 'high',
    groundedStepRatio: 1,
    isPositive: false,
  },
  testCase: stubTestCase,
  mergedFrom: [],
};

const makeStubResult = (opts: ProductGenOptions, rootDir: string): ProductGenResult => {
  const outDir = path.join(opts.outRoot ?? rootDir, `stub-${opts.mode}-${Date.now()}`);
  fs.mkdirSync(path.join(outDir, 'scenarios'), { recursive: true });
  return {
    generatorVersion: PRODUCT_GEN_VERSION,
    provenance: { commit: '0000000000000000000000000000000000000000', dirty: false },
    mode: opts.mode,
    siteMapHash: 'stub-sitemap-hash',
    prompt: opts.mode === 'ai' ? { version: PRODUCT_PROMPT_VERSION, sha256: 'stub-prompt-sha256' } : null,
    cases: [acceptedCase],
    skipped: [],
    llm:
      opts.mode === 'ai'
        ? {
            calls: 1,
            repairCalls: 0,
            usage: {
              calls: 1,
              inputTokens: 10,
              outputTokens: 10,
              totalTokens: 20,
              requestedModels: ['stub-model'],
              servedModels: ['stub-model-v1'],
            },
            renamed: 0,
            proposed: 1,
            accepted: 1,
            repaired: 0,
            error: null,
          }
        : null,
    merged: 0,
    outDir,
  };
};

describe('product-gen-api AI vs heuristic path (stub-only)', () => {
  let server: Server;
  let base: string;
  let closeDb: () => void;
  let currentLlm: LLMClient | null = null;
  const outRoot = uniqueTempDir('product-gen-ai-path');

  const crawl = jest.fn(async (url: string) => mapFor(url));
  const generate = jest.fn(async (_map: SiteMap, opts: ProductGenOptions) => makeStubResult(opts, outRoot));
  const createLlm = jest.fn((_choice?: string) => currentLlm);
  const startRun = jest.fn(
    async (_runId: string, _url: string, _objective: string, _mode: PlanMode, _options: ExecuteRunOptions) => 'report.html'
  );

  const post = (route: string, body: unknown) =>
    fetch(`${base}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  const waitForJob = async (id: string) => {
    for (let i = 0; i < 100; i++) {
      const job = await (await fetch(`${base}/api/product-gen/${id}`)).json();
      if (job.status !== 'running') return job;
      await new Promise((r) => setTimeout(r, 15));
    }
    throw new Error('job did not finish');
  };

  beforeAll(async () => {
    process.env['DB_PATH'] = DB_FILE;
    closeDb = require('../../src/db/db').closeDb;
    const app = express();
    app.use(express.json());
    registerProductGenRoutes(app, {
      crawl: crawl as any,
      generate: generate as any,
      createLlm,
      startRun,
      outRoot,
    });
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  beforeEach(() => {
    currentLlm = null;
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await new Promise((r) => server.close(r));
    closeDb();
    delete process.env['DB_PATH'];
    fs.rmSync(outRoot, { recursive: true, force: true });
    for (const s of ['', '-wal', '-shm']) fs.rmSync(DB_FILE + s, { force: true });
  });

  it("POST /api/product-gen with mode 'ai' and createLlm returning null responds 400 with Chưa cấu hình Gemini and never calls startRun", async () => {
    currentLlm = null;
    const res = await post('/api/product-gen', { url: DEMO_SITE_URL, mode: 'ai' });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/Chưa cấu hình Gemini/);
    expect(createLlm).toHaveBeenCalledTimes(1);
    expect(crawl).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
    expect(startRun).not.toHaveBeenCalled();
  });

  it("mode 'ai' with a stub LLM passes that LLM to generate and starts a run with plan mode 'generate', source 'generate', and objective starting with 'AI sinh nâng cao'", async () => {
    const stubLlm: LLMClient = {
      complete: async (): Promise<LLMResponse> => ({
        content: '{"scenarios":[],"renames":[]}',
        model: 'stub-model',
        servedModelVersion: 'stub-model-v1',
        usage: { inputTokens: 5, outputTokens: 5, totalTokens: 10 },
      }),
      getEffectiveModel: () => 'stub-model',
    };
    currentLlm = stubLlm;

    const genRes = await post('/api/product-gen', { url: DEMO_SITE_URL, mode: 'ai' });
    expect(genRes.status).toBe(202);
    const genBody = await genRes.json();
    expect(genBody.mode).toBe('ai');

    const job = await waitForJob(genBody.jobId);
    expect(job.status).toBe('completed');
    expect(generate).toHaveBeenCalledTimes(1);
    const [passedMap, passedOptions] = generate.mock.calls[0];
    expect(passedMap.startUrl).toBe(DEMO_SITE_URL);
    expect(passedOptions.mode).toBe('ai');
    expect(passedOptions.llm).toBe(stubLlm);

    const runRes = await post(`/api/product-gen/${genBody.jobId}/run`, { caseIds: [acceptedCase.caseId] });
    expect(runRes.status).toBe(202);
    const runBody = await runRes.json();
    expect(runBody.mode).toBe('generate');
    expect(runBody.objective.startsWith('AI sinh nâng cao')).toBe(true);
    expect(runBody.cases).toBe(1);

    expect(startRun).toHaveBeenCalledTimes(1);
    const [runId, url, objective, planMode, options] = startRun.mock.calls[0];
    expect(runId).toBe(runBody.runId);
    expect(url).toBe(DEMO_SITE_URL);
    expect(planMode).toBe('generate');
    expect(options.preplanned?.source).toBe('generate');
    expect(objective.startsWith('AI sinh nâng cao')).toBe(true);
    expect(objective).toBe('AI sinh nâng cao: 1 ca kiểm thử');
    expect(options.preplanned?.scenarioIds).toEqual([acceptedCase.caseId]);
  });

  it('the chosen AI writes the cases and stays with them when they run; an unknown one is refused', async () => {
    currentLlm = { complete: jest.fn(), getEffectiveModel: () => 'stub-model' };
    expect((await post('/api/product-gen', { url: DEMO_SITE_URL, mode: 'ai', llm: 'gpt' })).status).toBe(400);
    expect(createLlm).not.toHaveBeenCalled();

    const { jobId } = await (await post('/api/product-gen', { url: DEMO_SITE_URL, mode: 'ai', llm: 'claude' })).json();
    expect(createLlm).toHaveBeenCalledWith('claude');
    await waitForJob(jobId);
    await post(`/api/product-gen/${jobId}/run`, { caseIds: [acceptedCase.caseId] });
    expect(startRun.mock.calls[0][4]).toMatchObject({ llm: 'claude' });
  });

  it("mode 'heuristic' passes null llm to generate and starts a run with plan mode 'library', source 'heuristic', and objective starting with 'Tự sinh (heuristic)'", async () => {
    const genRes = await post('/api/product-gen', { url: DEMO_SITE_URL, mode: 'heuristic' });
    expect(genRes.status).toBe(202);
    const genBody = await genRes.json();
    expect(genBody.mode).toBe('heuristic');
    expect(createLlm).not.toHaveBeenCalled();

    const job = await waitForJob(genBody.jobId);
    expect(job.status).toBe('completed');
    expect(generate).toHaveBeenCalledTimes(1);
    const [, passedOptions] = generate.mock.calls[0];
    expect(passedOptions.mode).toBe('heuristic');
    expect(passedOptions.llm).toBeNull();

    const runRes = await post(`/api/product-gen/${genBody.jobId}/run`, { caseIds: [acceptedCase.caseId] });
    expect(runRes.status).toBe(202);
    const runBody = await runRes.json();
    expect(runBody.mode).toBe('library');
    expect(runBody.objective.startsWith('Tự sinh (heuristic)')).toBe(true);
    expect(runBody.cases).toBe(1);

    expect(startRun).toHaveBeenCalledTimes(1);
    const [runId, url, objective, planMode, options] = startRun.mock.calls[0];
    expect(runId).toBe(runBody.runId);
    expect(url).toBe(DEMO_SITE_URL);
    expect(planMode).toBe('library');
    expect(options.preplanned?.source).toBe('heuristic');
    expect(objective.startsWith('Tự sinh (heuristic)')).toBe(true);
    expect(objective).toBe('Tự sinh (heuristic): 1 ca kiểm thử');
    expect(options.preplanned?.scenarioIds).toEqual([acceptedCase.caseId]);
  });

  it("POST /api/product-gen with mode other than 'heuristic' or 'ai' responds 400", async () => {
    const invalidModeRes = await post('/api/product-gen', { url: DEMO_SITE_URL, mode: 'library' });
    expect(invalidModeRes.status).toBe(400);
    const invalidBody = await invalidModeRes.json();
    expect(invalidBody.error).toBe('mode must be heuristic or ai');

    const missingModeRes = await post('/api/product-gen', { url: DEMO_SITE_URL });
    expect(missingModeRes.status).toBe(400);
    const missingBody = await missingModeRes.json();
    expect(missingBody.error).toBe('mode must be heuristic or ai');

    expect(crawl).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
    expect(startRun).not.toHaveBeenCalled();
  });
});
