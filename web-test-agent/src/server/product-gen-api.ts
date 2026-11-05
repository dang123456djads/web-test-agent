import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import type { Express, Request, Response } from 'express';
import { getLogger } from '../logger';
import { crawlSiteMap, clampBudgets } from '../explorer/sitemap/crawler';
import type { SiteMap } from '../explorer/sitemap/model';
import { generateProductTests, ProductCase, ProductGenOptions, ProductGenResult, ProductMode } from '../product-gen/generate';
import { createDefaultLlmClient } from '../llm/default-client';
import type { LLMClient } from '../llm/types';
import { checkTargetUrl, loadOriginPolicy } from '../safety/origin-policy';
import { createRun } from './runs-store';
import { executeRun, ExecuteRunOptions } from './runner';
import type { PlanMode } from './command-planner';

// ============================================================
// Generated-tests API – web-test-agent / src/server/product-gen-api.ts
// The two new "Test source" options of the dashboard:
//   "Tự sinh (heuristic, không cần AI)"  -> mode heuristic (no LLM at all)
//   "AI sinh nâng cao"                    -> mode ai (needs GEMINI_API_KEY)
//   POST /api/product-gen           { url, mode, budgets?, testData?, expected? } -> 202 { jobId }
//   GET  /api/product-gen/:id       status, cases (steps, oracle confidence, validator verdict)
//   POST /api/product-gen/:id/save  { caseIds } -> selection file next to the run record
//   POST /api/product-gen/:id/run   { caseIds } -> save, then one dashboard run of
//                                   those cases ("Save & Run"), allowed origins only
// The URL must pass the origin allowlist for every call; reviewed cases run
// through the normal dashboard runner (SafetyGuard, budgets, read-only
// network off the project's own sites, report v2).
// ============================================================

const log = getLogger('product-gen-api');

export interface GenJob {
  id: string;
  url: string;
  mode: ProductMode;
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
  createLlm: () => LLMClient | null;
  startRun: (runId: string, url: string, objective: string, mode: PlanMode, options: ExecuteRunOptions) => Promise<unknown>;
  outRoot?: string;
}

const DEFAULT_DEPS: ProductGenDeps = {
  crawl: crawlSiteMap,
  generate: generateProductTests,
  createLlm: createDefaultLlmClient,
  startRun: (runId, url, objective, mode, options) => executeRun(runId, url, objective, mode, options),
};

const jobs = new Map<string, GenJob>();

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
    let llm: LLMClient | null = null;
    if (mode === 'ai') {
      llm = deps.createLlm();
      if (!llm) return res.status(400).json({ error: 'Chưa cấu hình LLM (GEMINI_API_KEY): dùng "Tự sinh (heuristic, không cần AI)".' });
    }
    const id = randomUUID();
    const job: GenJob = { id, url: target.url, mode, status: 'running', error: null, startedAt: Date.now(), finishedAt: null, siteMap: null, result: null, saved: [] };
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
        reproduce: job.result?.outDir
          ? {
              command: `npm run run:command -- --url "${target.url}" --scenarios "${path.relative(process.cwd(), path.join(job.result.outDir, 'scenarios')).replace(/\\/g, '/')}" --mode ${mode}`,
              note: 'Phát lại đúng các ca đã sinh và đã lưu (không sinh lại). Thư mục chứa mọi ca chạy được của lần sinh này.',
            }
          : undefined,
      })
      .catch((err) => log.warn({ event: 'product_gen_run_failed', runId, error: String(err) }, 'Run of generated tests failed'));
    return res.status(202).json({ runId, objective, mode, cases: cases.length, refused });
  });
}
