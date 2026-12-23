import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import type { Express, Request, Response } from 'express';
import { getLogger } from '../logger';
import { crawlSiteMap, clampBudgets } from '../explorer/sitemap/crawler';
import type { SiteMap } from '../explorer/sitemap/model';
import { CaseCompletion, completeCase, CompletionError, generateProductTests, ProductCase, ProductGenOptions, ProductGenResult, ProductMode } from '../product-gen/generate';
import { createDashboardLlmClient, LLM_CHOICES, LlmChoice, missingLlmMessage, parseLlmChoice } from './dashboard-llm';
import { PRODUCT_GEN_VERSION } from '../product-gen/context';
import { provenance } from '../product-gen/provenance';
import type { LLMClient } from '../llm/types';
import { checkTargetUrl, loadOriginPolicy } from '../safety/origin-policy';
import { createRun } from './runs-store';
import { executeRun, ExecuteRunOptions } from './runner';
import type { PlanMode } from './command-planner';

// ============================================================
// Generated-tests API – web-test-agent / src/server/product-gen-api.ts
// The two new "Test source" options of the dashboard:
//   "Tự sinh (heuristic, không cần AI)"  -> mode heuristic (no LLM at all)
//   "AI sinh nâng cao"                    -> mode ai (Gemini or Claude, see dashboard-llm.ts)
//   POST /api/product-gen           { url, mode, llm?, budgets?, testData?, expected? } -> 202 { jobId }
//   GET  /api/product-gen/:id       status, cases (steps, oracle confidence, validator verdict)
//   POST /api/product-gen/:id/save  { caseIds } -> selection file next to the run record
//   POST /api/product-gen/:id/run   { caseIds } -> save, then one dashboard run of
//                                   those cases ("Save & Run"), allowed origins only
//   POST /api/product-gen/:id/cases/:caseId/complete  { testData, expected: { success } }
//                                   a positive case completed with the user's own data
//                                   and expected outcome (same fields as POST /api/product-gen),
//                                   validated unchanged; replaces the case in the job
// The URL must pass the origin allowlist for every call; reviewed cases run
// through the normal dashboard runner (SafetyGuard, budgets, read-only
// network off the project's own sites, report v2).
// ============================================================

const log = getLogger('product-gen-api');

export interface GenJob {
  id: string;
  url: string;
  mode: ProductMode;
  /** AI chosen for this job (mode ai); also used when its cases run */
  llm?: LlmChoice;
  status: 'running' | 'completed' | 'failed';
  error: string | null;
  startedAt: number;
  finishedAt: number | null;
  siteMap: Pick<SiteMap, 'version' | 'startUrl' | 'forms' | 'used' | 'stopReason'> | null;
  result: ProductGenResult | null;
  saved: string[];
}

export interface ProductGenDeps {
  crawl: typeof crawlSiteMap;
  generate: typeof generateProductTests;
  createLlm: (choice?: LlmChoice) => LLMClient | null;
  startRun: (runId: string, url: string, objective: string, mode: PlanMode, options: ExecuteRunOptions) => Promise<unknown>;
  outRoot?: string;
}

const DEFAULT_DEPS: ProductGenDeps = {
  crawl: crawlSiteMap,
  generate: generateProductTests,
  createLlm: createDashboardLlmClient,
  startRun: (runId, url, objective, mode, options) => executeRun(runId, url, objective, mode, options),
  // Records go to experiments/generated-product unless PRODUCT_GEN_OUT_ROOT says otherwise (UI scripts use a temp folder)
  ...(process.env['PRODUCT_GEN_OUT_ROOT'] ? { outRoot: process.env['PRODUCT_GEN_OUT_ROOT'] } : {}),
};

const jobs = new Map<string, GenJob>();
/** Full site map per job (states included), needed to validate completed cases; not sent to the client */
const jobMaps = new Map<string, SiteMap>();

/** A case whose steps fill a password field is never written to disk (the record folder is shared) */
function fillsPassword(map: SiteMap, c: ProductCase): boolean {
  const form = map.forms.find((f) => f.formId === c.formId);
  const pw = (form?.fields ?? []).filter((f) => f.type === 'password');
  return (c.testCase?.steps ?? []).some(
    (s) => (s.action.type === 'fill' || s.action.type === 'press') && pw.some((f) => [f.selector, f.id ? `#${f.id}` : '', f.name ? `[name="${f.name}"]` : ''].includes(s.locator ?? s.action.target_description))
  );
}

/** Completed case in the run record: its scenario file (replayable with --scenarios) and a completions log */
function recordCompletion(job: GenJob, map: SiteMap, c: ProductCase, input: CaseCompletion): string | null {
  if (!job.result?.outDir) return null;
  const secret = fillsPassword(map, c);
  if (!secret && c.verdict.runnable && c.testCase) {
    fs.mkdirSync(path.join(job.result.outDir, 'scenarios'), { recursive: true });
    fs.writeFileSync(path.join(job.result.outDir, 'scenarios', `${c.caseId}.json`), JSON.stringify({ id: c.caseId, category: 'generated', mutation: null, testCase: c.testCase, generator: { version: PRODUCT_GEN_VERSION, ...provenance(), completedFrom: c.completedFrom } }, null, 2) + '\n');
  }
  const file = path.join(job.result.outDir, 'completions.json');
  const log = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf-8')) : [];
  log.push({
    at: new Date().toISOString(),
    generatorVersion: PRODUCT_GEN_VERSION,
    ...provenance(),
    from: c.completedFrom,
    to: c.caseId,
    runnable: c.verdict.runnable,
    flags: c.verdict.validationFlags,
    // values typed by the user; never stored when the case fills a password
    testData: secret ? Object.fromEntries(Object.keys(input.testData ?? {}).map((k) => [k, '***'])) : input.testData,
    expected: input.expected,
    scenarioSaved: !secret && c.verdict.runnable,
    note: secret ? 'Ca có ô mật khẩu: không lưu dữ liệu và không ghi file scenario.' : null,
  });
  fs.writeFileSync(file, JSON.stringify(log, null, 2) + '\n');
  return file;
}

function pickCases(job: GenJob, ids: unknown): { cases: ProductCase[]; refused: Array<{ caseId: string; reason: string }> } {
  const refused: Array<{ caseId: string; reason: string }> = [];
  const cases: ProductCase[] = [];
  if (!Array.isArray(ids)) return { cases, refused };
  for (const id of ids) {
    const c = job.result?.cases.find((x) => x.caseId === id);
    if (!c) refused.push({ caseId: String(id), reason: 'Không có ca này.' });
    else if (!c.verdict.accepted) refused.push({ caseId: c.caseId, reason: `Validator từ chối: ${c.verdict.rejectionReason ?? 'không rõ'}` });
    else if (!c.verdict.runnable || !c.testCase) refused.push({ caseId: c.caseId, reason: 'Chưa chạy được (cần dữ liệu thử do người dùng cung cấp).' });
    else cases.push(c);
  }
  return { cases, refused };
}

function saveSelection(job: GenJob, cases: ProductCase[]): string | null {
  if (!job.result?.outDir) return null;
  const file = path.join(job.result.outDir, `selection-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify({ jobId: job.id, url: job.url, mode: job.mode, caseIds: cases.map((c) => c.caseId), savedAt: new Date().toISOString() }, null, 2) + '\n');
  job.saved.push(file);
  return file;
}

export function registerProductGenRoutes(app: Express, deps: ProductGenDeps = DEFAULT_DEPS): void {
  app.post('/api/product-gen', (req: Request, res: Response) => {
    const { url, mode } = req.body ?? {};
    if (typeof url !== 'string' || !url.trim()) return res.status(400).json({ error: 'url is required' });
    if (mode !== 'heuristic' && mode !== 'ai') return res.status(400).json({ error: 'mode must be heuristic or ai' });
    const target = checkTargetUrl(url, loadOriginPolicy());
    if (!target.allowed) return res.status(403).json({ error: target.message, origin: target.origin });
    const choice = parseLlmChoice(req.body.llm);
    if (choice === null) return res.status(400).json({ error: `llm must be one of: ${LLM_CHOICES.join(', ')}` });
    let llm: LLMClient | null = null;
    if (mode === 'ai') {
      llm = deps.createLlm(choice);
      if (!llm) return res.status(400).json({ error: `${missingLlmMessage(choice)}: đổi AI khác, hoặc dùng "Sinh bằng luật".` });
    }
    const id = randomUUID();
    const job: GenJob = { id, url: target.url, mode, ...(mode === 'ai' && choice ? { llm: choice } : {}), status: 'running', error: null, startedAt: Date.now(), finishedAt: null, siteMap: null, result: null, saved: [] };
    jobs.set(id, job);
    const budgets = clampBudgets({ maxPages: 5, maxDepth: 2, maxActions: 20, maxSeconds: 60, delayMs: 300, ...(req.body.budgets ?? {}) });
    const options: ProductGenOptions = {
      mode,
      llm,
      testData: req.body.testData && typeof req.body.testData === 'object' ? req.body.testData : undefined,
      expected: req.body.expected && typeof req.body.expected === 'object' ? req.body.expected : undefined,
      ...(deps.outRoot ? { outRoot: deps.outRoot } : {}),
    };
    deps
      .crawl(target.url, { budgets })
      .then(async (map) => {
        job.siteMap = { version: map.version, startUrl: map.startUrl, forms: map.forms, used: map.used, stopReason: map.stopReason };
        jobMaps.set(id, map);
        job.result = await deps.generate(map, options);
        job.status = 'completed';
      })
      .catch((err) => {
        job.status = 'failed';
        job.error = String((err as Error)?.message ?? err);
        log.warn({ event: 'product_gen_failed', id, error: job.error }, 'Test generation failed');
      })
      .finally(() => {
        job.finishedAt = Date.now();
      });
    return res.status(202).json({ jobId: id, url: target.url, mode, ownSite: target.ownSite });
  });

  app.get('/api/product-gen/:id', (req: Request, res: Response) => {
    const job = jobs.get(req.params['id'] as string);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    return res.json(job);
  });

  app.post('/api/product-gen/:id/cases/:caseId/complete', (req: Request, res: Response) => {
    const job = jobs.get(req.params['id'] as string);
    const map = jobMaps.get(req.params['id'] as string);
    if (!job || job.status !== 'completed' || !job.result || !map) return res.status(404).json({ error: 'Job not found or not finished' });
    const idx = job.result.cases.findIndex((c) => c.caseId === req.params['caseId']);
    if (idx < 0) return res.status(404).json({ error: 'Không có ca này.' });
    const input: CaseCompletion = { testData: req.body?.testData ?? {}, expected: req.body?.expected ?? {} };
    let completed: ProductCase;
    try {
      completed = completeCase(map, job.result.cases[idx], input);
    } catch (err) {
      if (err instanceof CompletionError) return res.status(400).json({ error: err.message });
      throw err;
    }
    job.result.cases[idx] = completed;
    const file = recordCompletion(job, map, completed, input);
    return res.json({ case: completed, record: file ? path.relative(process.cwd(), file).replace(/\\/g, '/') : null });
  });

  app.post('/api/product-gen/:id/save', (req: Request, res: Response) => {
    const job = jobs.get(req.params['id'] as string);
    if (!job || job.status !== 'completed') return res.status(404).json({ error: 'Job not found or not finished' });
    const { cases, refused } = pickCases(job, req.body?.caseIds);
    if (!cases.length) return res.status(400).json({ error: 'Không có ca hợp lệ nào được chọn.', refused });
    const file = saveSelection(job, cases);
    return res.json({ saved: cases.map((c) => c.caseId), refused, file: file ? path.relative(process.cwd(), file).replace(/\\/g, '/') : null, folder: job.result?.outDir ? path.relative(process.cwd(), job.result.outDir).replace(/\\/g, '/') : null });
  });

  app.post('/api/product-gen/:id/run', (req: Request, res: Response) => {
    const job = jobs.get(req.params['id'] as string);
    if (!job || job.status !== 'completed') return res.status(404).json({ error: 'Job not found or not finished' });
    // "Save & Run" only for allowed origins (checked again: the policy file may have changed)
    const target = checkTargetUrl(job.url, loadOriginPolicy());
    if (!target.allowed) return res.status(403).json({ error: target.message, origin: target.origin });
    const { cases, refused } = pickCases(job, req.body?.caseIds);
    if (!cases.length) return res.status(400).json({ error: 'Không có ca chạy được nào được chọn.', refused });
    saveSelection(job, cases);
    const runId = randomUUID();
    const objective = `${job.mode === 'ai' ? 'AI sinh nâng cao' : 'Tự sinh (heuristic)'}: ${cases.length} ca kiểm thử`;
    // heuristic tests run without any LLM (grounding fallback included)
    const mode: PlanMode = job.mode === 'ai' ? 'generate' : 'library';
    createRun({ id: runId, url: target.url, objective, startedAt: Date.now(), mode });
    deps
      .startRun(runId, target.url, objective, mode, {
        preplanned: {
          source: job.mode === 'ai' ? 'generate' : 'heuristic',
          testCases: cases.map((c) => ({ ...c.testCase!, startUrl: target.url })),
          scenarioIds: cases.map((c) => c.caseId),
          partial: false,
          uncoveredTerms: [],
        },
        ...(job.llm ? { llm: job.llm } : {}),
        reproduce: job.result?.outDir
          ? {
              command: `npm run run:command -- --url "${target.url}" --scenarios "${path.relative(process.cwd(), path.join(job.result.outDir, 'scenarios')).replace(/\\/g, '/')}" --mode ${mode}${job.llm ? ` --llm ${job.llm}` : ''}`,
              note: 'Phát lại đúng các ca đã sinh và đã lưu (không sinh lại). Thư mục chứa mọi ca chạy được của lần sinh này.',
            }
          : undefined,
      })
      .catch((err) => log.warn({ event: 'product_gen_run_failed', runId, error: String(err) }, 'Run of generated tests failed'));
    return res.status(202).json({ runId, objective, mode, cases: cases.length, refused });
  });
}
