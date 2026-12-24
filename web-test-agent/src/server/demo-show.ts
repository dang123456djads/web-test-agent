import * as fs from 'fs';
import * as path from 'path';
import { PROJECT_ROOT } from '../experiment/project-paths';

// ============================================================
// Data of the live demo – web-test-agent / src/server/demo-show.ts
//   npm run demo        (script to follow: docs/DEMO.md)
// The dashboard starts with a history of its own in tmp/demo-bao-ve/
// (git-ignored), holding one real AI run recorded earlier, so the AI part
// can be shown without a network or an LLM call. data/ is never touched.
// Not the same as `npm run dashboard:demo` (a Claude session answers LLM calls).
// ============================================================

/** Report of a real run: 4 tests written by Claude, run on the demo site */
const RECORDED_RUN = path.join(PROJECT_ROOT, 'docs', 'demo', 'luot-ai-mau');

/** Fresh database and output folder. Call before any module that opens the database is loaded */
export function useDemoFolders(root: string = path.join(PROJECT_ROOT, 'tmp', 'demo-bao-ve')): void {
  const db = path.join(root, 'demo.db');
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(db + suffix, { force: true });
  process.env['DB_PATH'] = db;
  process.env['PRODUCT_GEN_OUT_ROOT'] = path.join(root, 'generated-product');
}

/** Puts the recorded run in the history, with its own date and model, and returns its id */
export async function addRecordedAiRun(reportsRoot: string = path.join(PROJECT_ROOT, 'reports')): Promise<string> {
  const { createRun, setRunPlan, updateRun } = await import('./runs-store');
  const { header, summary } = JSON.parse(fs.readFileSync(path.join(RECORDED_RUN, 'report.json'), 'utf8')) as {
    header: { runId: string; url: string; command: string; startedAt: string; finishedAt: string };
    summary: { total: number; passed: number };
  };
  const target = path.join(reportsRoot, header.runId);
  if (!fs.existsSync(target)) fs.cpSync(RECORDED_RUN, target, { recursive: true });
  createRun({ id: header.runId, url: header.url, objective: header.command, startedAt: Date.parse(header.startedAt), mode: 'generate' });
  setRunPlan(header.runId, { source: 'generate', partial: false, uncoveredTerms: [] });
  updateRun(header.runId, {
    status: summary.passed === summary.total ? 'completed' : 'failed',
    finishedAt: Date.parse(header.finishedAt),
    reportPath: null,
  });
  return header.runId;
}
