import 'dotenv/config';
import express, { Request, Response } from 'express';
import cors from 'cors';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { getLogger } from '../logger';
import { createRun, getRun, listRuns } from './runs-store';
import { executeRun } from './runner';
import { asksForSiteState } from '../report-v2/builder';
import type { TestLogin } from './page-observation';
import { logStreamManager } from './log-stream';
import { loadLibrary, PLAN_MODES, PlanMode, planFromLibrary } from './command-planner';
import { createDashboardLlmClient, dashboardLlmName, dashboardLlmOptions, LLM_CHOICES, parseLlmChoice } from './dashboard-llm';
import { checkTargetUrl, loadOriginPolicy } from '../safety/origin-policy';
import { DEMO_SITE_URL } from '../experiment/project-paths';
import { loadReportV2 } from '../report-v2/writer';
import { compareWithPrevious } from '../report-v2/compare';
import { registerExploreRoutes } from './explore-api';
import { registerProductGenRoutes } from './product-gen-api';

// ============================================================
// Web Dashboard Server – web-test-agent / src/server/app.ts
// Deliverable 2: Wired POST /api/runs, GET /api/runs, GET /api/runs/:id.
// ============================================================

const log = getLogger('dashboard-server');
const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3001;

/** Planner mode from a request body; undefined = 'auto' (older clients send none) */
function parseMode(value: unknown): PlanMode | null {
  if (value === undefined || value === null || value === '') return 'auto';
  return typeof value === 'string' && (PLAN_MODES as readonly string[]).includes(value) ? (value as PlanMode) : null;
}

/** Optional test account of a run: undefined = none given, null = malformed */
function parseLogin(value: unknown): TestLogin | undefined | null {
  if (value === undefined || value === null) return undefined;
  const { username, password } = value as Partial<TestLogin>;
  const ok = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= 200;
  return ok(username) && ok(password) ? { username: username.trim(), password } : null;
}

const LLM_ERROR = `llm must be one of: ${LLM_CHOICES.join(', ')}`;
const MODE_ERROR = `mode must be one of: ${PLAN_MODES.join(', ')}`;

// Restrict CORS to localhost origins only (Vite dev: 5173, same-origin: 3001)
app.use(cors({
  origin: ['http://localhost:5173', 'http://localhost:3001', 'http://127.0.0.1:5173'],
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type'],
}));

app.use(express.json());

// The built UI at "/" when there is one (npm start builds it), else a page that says how to get it
const publicDir = path.resolve(__dirname, 'public');
app.use(express.static(path.join(publicDir, 'dist')));
app.use(express.static(publicDir));

// Also serve generated reports statically so links work directly
const reportsDir = path.resolve(process.cwd(), 'reports');
app.use('/reports', express.static(reportsDir));

// ------------------------------------------------------------
// 1. POST /api/runs
// Trigger a test run with { url, objective, mode?, llm?, login?, allowExternal? }, return
// runId immediately. URLs outside the origin allowlist get 403.
// ------------------------------------------------------------
app.post('/api/runs', (req: Request, res: Response) => {
  const { url, objective } = req.body ?? {};
  if (!url || !objective) {
    return res.status(400).json({ error: 'url and objective are required' });
  }
  const mode = parseMode(req.body.mode);
  if (!mode) {
    return res.status(400).json({ error: MODE_ERROR });
  }
  if (typeof url !== 'string' || typeof objective !== 'string') {
    return res.status(400).json({ error: 'url and objective must be strings' });
  }
  const llm = parseLlmChoice(req.body.llm);
  if (llm === null) {
    return res.status(400).json({ error: LLM_ERROR });
  }
  const login = parseLogin(req.body.login);
  if (login === null) {
    return res.status(400).json({ error: 'login must have a non-empty username and password' });
  }

  // Policy file is read per request so edits apply without a restart
  const target = checkTargetUrl(url, loadOriginPolicy(), { allowExternal: req.body.allowExternal === true });
  if (!target.allowed) {
    log.warn({ event: 'run_rejected_origin', url, origin: target.origin }, target.message);
    return res.status(403).json({ error: target.message, origin: target.origin });
  }
  if (target.viaOverride) {
    log.warn({ event: 'run_external_override', url, origin: target.origin }, `External origin ${target.origin} allowed by allowExternalOverride`);
  }

  const runId = randomUUID();
  log.info({ event: 'run_triggered', runId, url: target.url, objective, mode }, `Received POST /api/runs for run ${runId}`);

  createRun({
    id: runId,
    url: target.url,
    objective,
    startedAt: Date.now(),
    mode,
  });

  const options = {
    ...(login ? { login } : {}),
    ...(llm ? { llm } : {}),
    // ?defect= / ?mutation= typed in the URL is what the user wants to test
    ...(asksForSiteState(target.url) ? { resetSite: false } : {}),
  };
  // Kick off asynchronous run (fire-and-forget from HTTP response perspective)
  executeRun(runId, target.url, objective, mode, ...(Object.keys(options).length ? [options] : [])).catch((err) => {
    log.error({ event: 'async_run_error', runId, error: String(err) }, 'Background run failed');
  });

  // Respond immediately
  return res.status(202).json({
    runId,
    status: 'running',
    mode,
  });
});

// ------------------------------------------------------------
// 2. GET /api/runs
// Return list of past runs (id, url, objective, status, startedAt, finishedAt).
// ------------------------------------------------------------
app.get('/api/runs', (_req: Request, res: Response) => {
  const runs = listRuns();
  return res.json({ runs });
});

// ------------------------------------------------------------
// 3. GET /api/runs/:id
// Return full run details and report links.
// ------------------------------------------------------------
app.get('/api/runs/:id', (req: Request, res: Response) => {
  const id = req.params['id'] as string;
  const run = getRun(id);
  if (!run) {
    return res.status(404).json({ error: `Run with id ${id} not found` });
  }

  return res.json({
    runId: run.id,
    id: run.id,
    url: run.url,
    objective: run.objective,
    status: run.status,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    reportPath: run.reportPath,
    matchedScenario: run.matchedScenario,
    error: run.error,
    mode: run.mode,
    source: run.source,
    partial: run.partial,
    uncoveredTerms: run.uncoveredTerms,
  });
});

// ------------------------------------------------------------
// 3a. GET /api/runs/:id/report  – detailed report v2 (404 for runs without one)
//     GET /api/runs/:id/compare – each test vs. its previous run (verdict, time, healing)
// Files: /reports/<runId>/report.json | report.html | junit.xml
// ------------------------------------------------------------
app.get('/api/runs/:id/report', (req: Request, res: Response) => {
  const id = req.params['id'] as string;
  const report = loadReportV2(id);
  if (!report) {
    return res.status(404).json({ error: `No detailed report for run ${id}` });
  }
  return res.json({
    report,
    files: {
      json: `/reports/${id}/${report.files.json}`,
      html: `/reports/${id}/${report.files.html}`,
      junit: `/reports/${id}/${report.files.junit}`,
      base: `/reports/${id}/`,
    },
  });
});

app.get('/api/runs/:id/compare', (req: Request, res: Response) => {
  const id = req.params['id'] as string;
  const current = loadReportV2(id);
  if (!current) {
    return res.status(404).json({ error: `No detailed report for run ${id}` });
  }
  const others = listRuns()
    .filter((r) => r.id !== id)
    .map((r) => loadReportV2(r.id))
    .filter((r): r is NonNullable<typeof r> => r !== null);
  return res.json({ runId: id, tests: compareWithPrevious(current, others) });
});

// ------------------------------------------------------------
// 3b. GET /api/scenarios
// Return the hand-written test library that test commands are matched against.
// ------------------------------------------------------------
app.get('/api/scenarios', (_req: Request, res: Response) => {
  try {
    return res.json({
      demoSiteUrl: DEMO_SITE_URL,
      scenarios: loadLibrary().map((e) => ({
        id: e.scenario.id,
        name: e.scenario.testCase.name,
        description: e.scenario.testCase.description,
        startUrl: e.scenario.testCase.startUrl,
        topics: e.topics,
      })),
    });
  } catch (err) {
    log.warn({ event: 'get_scenarios_failed', error: String(err) }, 'Failed to load scenarios list');
    return res.json({ demoSiteUrl: DEMO_SITE_URL, scenarios: [] });
  }
});

// ------------------------------------------------------------
// 3b2. GET /api/llm – which AIs can answer on this machine (no AI is called)
// ------------------------------------------------------------
app.get('/api/llm', (_req: Request, res: Response) => res.json(dashboardLlmOptions()));

// ------------------------------------------------------------
// 3c. POST /api/plan
// Preview which tests a command would run on a URL. No browser, no LLM call.
// ------------------------------------------------------------
app.post('/api/plan', (req: Request, res: Response) => {
  const { url, command } = req.body ?? {};
  if (typeof url !== 'string' || typeof command !== 'string' || !command.trim()) {
    return res.status(400).json({ error: 'url and command are required' });
  }
  const mode = parseMode(req.body.mode);
  if (!mode) {
    return res.status(400).json({ error: MODE_ERROR });
  }
  const llm = parseLlmChoice(req.body.llm);
  if (llm === null) {
    return res.status(400).json({ error: LLM_ERROR });
  }
  const plan = planFromLibrary(command, url, loadLibrary(), { mode });
  const target = checkTargetUrl(url, loadOriginPolicy());
  return res.json({
    originAllowed: target.allowed,
    originMessage: target.message ?? null,
    source: plan.source,
    mode: plan.mode,
    reason: plan.reason,
    partial: plan.partial,
    uncoveredTerms: plan.uncoveredTerms,
    topics: plan.command.topics,
    variants: plan.command.variants,
    llmAvailable: createDashboardLlmClient(llm) !== null,
    llmName: dashboardLlmName(llm),
    tests: plan.scenarios.map((s) => ({ id: s.id, name: s.testCase.name })),
  });
});

// ------------------------------------------------------------
// 4. GET /api/runs/:id/stream
// Server-Sent Events endpoint streaming real-time log lines (Deliverable 3).
// ------------------------------------------------------------
app.get('/api/runs/:id/stream', (req: Request, res: Response) => {
  const id = req.params['id'] as string;
  const run = getRun(id);
  if (!run) {
    res.status(404).json({ error: `Run ${id} not found` });
    return;
  }

  log.info({ event: 'sse_client_connected', runId: id }, `SSE stream client connected for run ${id}`);

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  logStreamManager.registerClient(id, res, run);
});

// ------------------------------------------------------------
// 5. Exploration: /api/explore (site-map crawl, planned targets) – see explore-api.ts
// ------------------------------------------------------------
registerExploreRoutes(app);
// Generated tests ("Tự sinh" / "AI sinh nâng cao"): /api/product-gen – see product-gen-api.ts
registerProductGenRoutes(app);

export { app };

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`\n============================================================`);
    console.log(`🚀 Web Test Agent Dashboard running at: http://localhost:${PORT}`);
    console.log(`============================================================\n`);
  });
}
