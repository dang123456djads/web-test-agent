import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import type { Express, Request, Response } from 'express';
import { getLogger } from '../logger';
import { crawlSiteMap, clampBudgets } from '../explorer/sitemap/crawler';
import { computeCoverage, planTargets } from '../explorer/sitemap/planner';
import { ExploreBudgets, SiteMap, TestTarget } from '../explorer/sitemap/model';
import { checkTargetUrl, loadOriginPolicy } from '../safety/origin-policy';
import { logStreamManager } from './log-stream';
import { loadLibrary, PlanMode } from './command-planner';
import { createRun } from './runs-store';
import { executeRun } from './runner';

// ============================================================
// Exploration API – web-test-agent / src/server/explore-api.ts
//   POST /api/explore              { url, budgets? } -> 202 { exploreId } (403 outside the allowlist)
//   GET  /api/explore/:id          status, site map, planned targets, coverage
//   GET  /api/explore/:id/stream   live progress (SSE, same stream manager as runs)
//   POST /api/explore/:id/run      { targetIds, ai? } -> one dashboard run per target
// Selected targets go through the existing command / plan path: the target
// sentence is the test command, mode "library" (no LLM) unless the user
// picked AI, then "auto" (library first, AI only when nothing matches).
// Dangerous targets are refused here, not only unselected in the UI.
// ============================================================

const log = getLogger('explore-api');

export interface Exploration {
  id: string;
  url: string;
  budgets: ExploreBudgets;
  status: 'running' | 'completed' | 'failed';
  startedAt: number;
  finishedAt: number | null;
  error: string | null;
  siteMap: SiteMap | null;
  targets: TestTarget[];
  file: string | null;
}

const explorations = new Map<string, Exploration>();

export function getExploration(id: string): Exploration | undefined {
  return explorations.get(id);
}

/** Deps the routes need; tests replace the crawl and the run starter */
export interface ExploreDeps {
  crawl: typeof crawlSiteMap;
  startRun: (runId: string, url: string, objective: string, mode: PlanMode) => Promise<unknown>;
  outDir: string;
}

const DEFAULT_DEPS: ExploreDeps = {
  crawl: crawlSiteMap,
  startRun: (runId, url, objective, mode) => executeRun(runId, url, objective, mode),
  outDir: path.resolve(process.cwd(), 'reports', 'explore'),
};

function addLog(id: string, level: string, msg: string, extra: object = {}): void {
  logStreamManager.addLog(id, { time: new Date().toISOString(), level, module: 'explorer', event: 'explore_progress', msg, ...extra });
}

function libraryCoverage(map: SiteMap) {
  try {
    return computeCoverage(map, loadLibrary().map((e) => e.scenario.testCase));
  } catch {
    return map.coverage;
  }
}

export function registerExploreRoutes(app: Express, deps: ExploreDeps = DEFAULT_DEPS): void {
  app.post('/api/explore', (req: Request, res: Response) => {
    const { url } = req.body ?? {};
    if (typeof url !== 'string' || !url.trim()) return res.status(400).json({ error: 'url is required' });
    const target = checkTargetUrl(url, loadOriginPolicy());
    if (!target.allowed) return res.status(403).json({ error: target.message, origin: target.origin });
    const budgets = clampBudgets(req.body.budgets ?? {});
    const id = randomUUID();
    const ex: Exploration = { id, url: target.url, budgets, status: 'running', startedAt: Date.now(), finishedAt: null, error: null, siteMap: null, targets: [], file: null };
    explorations.set(id, ex);
    addLog(id, 'info', `Khám phá ${target.url}: tối đa ${budgets.maxPages} trang, độ sâu ${budgets.maxDepth}, ${budgets.maxActions} thao tác, ${budgets.maxSeconds}s, nghỉ ${budgets.delayMs}ms; ${target.ownSite ? 'site của dự án (cho phép gửi form)' : 'mạng chỉ đọc, không gửi form'}`);
    deps
      .crawl(target.url, {
        budgets,
        onProgress: (p) => addLog(id, p.type === 'skip' ? 'warn' : 'info', p.msg, { used: p.used, kind: p.type }),
      })
      .then((map) => {
        map.coverage = libraryCoverage(map);
        ex.siteMap = map;
        ex.targets = planTargets(map);
        ex.status = 'completed';
        ex.finishedAt = Date.now();
        try {
          fs.mkdirSync(deps.outDir, { recursive: true });
          ex.file = path.join(deps.outDir, `${id}.json`);
          fs.writeFileSync(ex.file, JSON.stringify({ siteMap: map, targets: ex.targets }, null, 2) + '\n');
        } catch (err) {
          log.warn({ event: 'explore_write_failed', id, error: String(err) }, 'Could not write site map file');
        }
        addLog(id, 'info', `Đề xuất ${ex.targets.length} mục kiểm thử`);
        logStreamManager.completeRun(id, 'completed', null);
      })
      .catch((err) => {
        ex.status = 'failed';
        ex.finishedAt = Date.now();
        ex.error = String((err as Error)?.message ?? err);
        addLog(id, 'error', `Khám phá thất bại: ${ex.error}`);
        logStreamManager.completeRun(id, 'failed', null);
      });
    return res.status(202).json({ exploreId: id, url: target.url, budgets, ownSite: target.ownSite });
  });

  app.get('/api/explore/:id', (req: Request, res: Response) => {
    const ex = explorations.get(req.params['id'] as string);
    if (!ex) return res.status(404).json({ error: 'Exploration not found' });
    return res.json(ex);
  });

  app.get('/api/explore/:id/stream', (req: Request, res: Response) => {
    const id = req.params['id'] as string;
    const ex = explorations.get(id);
    if (!ex) {
      res.status(404).json({ error: 'Exploration not found' });
      return;
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    logStreamManager.registerClient(id, res, { status: ex.status, reportPath: null });
  });

  app.post('/api/explore/:id/run', (req: Request, res: Response) => {
    const ex = explorations.get(req.params['id'] as string);
    if (!ex || !ex.siteMap) return res.status(404).json({ error: 'Exploration not found or not finished' });
    const ids: unknown = req.body?.targetIds;
    if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: 'targetIds must be a non-empty array' });
    const mode: PlanMode = req.body?.ai === true ? 'auto' : 'library';
    const runs: Array<{ runId: string; targetId: string; objective: string; url: string; mode: PlanMode }> = [];
    const refused: Array<{ targetId: string; reason: string }> = [];
    for (const tid of ids) {
      const t = ex.targets.find((x) => x.id === tid);
      if (!t) {
        refused.push({ targetId: String(tid), reason: 'Không có mục này trong kết quả khám phá.' });
        continue;
      }
      if (t.risks.includes('dangerous')) {
        refused.push({ targetId: t.id, reason: 'Mục nguy hiểm (xoá, tạo tài khoản, gửi dữ liệu…): không chạy tự động.' });
        continue;
      }
      const url = (t.refersTo.url || ex.siteMap.startUrl).split('#')[0];
      const check = checkTargetUrl(url, loadOriginPolicy());
      if (!check.allowed) {
        refused.push({ targetId: t.id, reason: check.message ?? 'Origin không được phép.' });
        continue;
      }
      const runId = randomUUID();
      createRun({ id: runId, url: check.url, objective: t.requirement, startedAt: Date.now(), mode });
      runs.push({ runId, targetId: t.id, objective: t.requirement, url: check.url, mode });
    }
    // One run after the other: each opens its own browser
    void runs.reduce(
      (chain, r) =>
        chain.then(() =>
          deps.startRun(r.runId, r.url, r.objective, r.mode).catch((err) => log.warn({ event: 'explore_run_failed', runId: r.runId, error: String(err) }, 'Run from exploration failed'))
        ),
      Promise.resolve() as Promise<unknown>
    );
    return res.status(202).json({ mode, runs, refused });
  });
}
