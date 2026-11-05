import { getDb } from '../db/db';
import { getLogger } from '../logger';

// ============================================================
// Runs Store – web-test-agent / src/server/runs-store.ts
// Persists ad-hoc dashboard test runs to SQLite 'runs' table.
// ============================================================

const log = getLogger('runs-store');

export type RunMode = 'auto' | 'library' | 'generate';
/** 'heuristic' = tests designed by src/product-gen without any LLM */
export type RunSource = 'library' | 'generate' | 'heuristic';

export interface RunRecord {
  id: string;
  url: string;
  objective: string;
  status: 'running' | 'completed' | 'failed';
  startedAt: number;
  finishedAt: number | null;
  reportPath: string | null;
  matchedScenario: string | null;
  error: string | null;
  /** Requested planner mode */
  mode: RunMode;
  /** Path that produced the tests; null until planned (or for runs from before this field) */
  source: RunSource | null;
  /** Library tests ran but some named features were not covered */
  partial: boolean;
  uncoveredTerms: string[];
}

const RUN_COLUMNS = `id, url, objective, status, started_at, finished_at, report_path, matched_scenario, error,
  mode, source, partial, uncovered_terms`;

function toRecord(row: any): RunRecord {
  let uncoveredTerms: string[] = [];
  try {
    uncoveredTerms = row.uncovered_terms ? JSON.parse(row.uncovered_terms) : [];
  } catch {
    uncoveredTerms = [];
  }
  return {
    id: row.id,
    url: row.url,
    objective: row.objective,
    status: row.status,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    reportPath: row.report_path,
    matchedScenario: row.matched_scenario ?? null,
    error: row.error ?? null,
    mode: row.mode ?? 'auto',
    source: row.source ?? null,
    partial: row.partial === 1,
    uncoveredTerms,
  };
}

/** Ensures the runs table exists (idempotent). */
export function ensureRunsTable(): void {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS runs (
      id               TEXT PRIMARY KEY,
      url              TEXT NOT NULL,
      objective        TEXT NOT NULL,
      status           TEXT NOT NULL,
      started_at       INTEGER NOT NULL,
      finished_at      INTEGER,
      report_path      TEXT,
      matched_scenario TEXT,
      error            TEXT,
      created_at       TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_runs_created_at
      ON runs (created_at DESC);
  `);

  // Migration: add matched_scenario and error columns if not already present in existing table
  const tableInfo = db.prepare("PRAGMA table_info(runs)").all() as Array<{ name: string }>;
  if (!tableInfo.some((col) => col.name === 'matched_scenario')) {
    db.exec(`ALTER TABLE runs ADD COLUMN matched_scenario TEXT;`);
  }
  if (!tableInfo.some((col) => col.name === 'error')) {
    db.exec(`ALTER TABLE runs ADD COLUMN error TEXT;`);
  }
  // Migration: planner mode / source / coverage (dashboard-planner-v1)
  const planColumns: Array<[string, string]> = [
    ['mode', `TEXT NOT NULL DEFAULT 'auto'`],
    ['source', 'TEXT'],
    ['partial', 'INTEGER NOT NULL DEFAULT 0'],
    ['uncovered_terms', 'TEXT'],
  ];
  for (const [name, type] of planColumns) {
    if (!tableInfo.some((col) => col.name === name)) {
      db.exec(`ALTER TABLE runs ADD COLUMN ${name} ${type};`);
    }
  }

  log.info({ event: 'runs_table_ready' }, 'runs table ensured in SQLite');
}

/** Inserts a new run record with status 'running'. */
export function createRun(record: {
  id: string;
  url: string;
  objective: string;
  startedAt: number;
  matchedScenario?: string | null;
  mode?: RunMode;
}): void {
  ensureRunsTable();
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO runs (id, url, objective, status, started_at, finished_at, report_path, matched_scenario, mode)
    VALUES (?, ?, ?, 'running', ?, NULL, NULL, ?, ?)
  `);
  stmt.run(record.id, record.url, record.objective, record.startedAt, record.matchedScenario ?? null, record.mode ?? 'auto');
  log.info({ event: 'run_created', runId: record.id }, `Run ${record.id} created in DB`);
}

/** Updates a run record upon completion or failure. */
export function updateRun(
  id: string,
  update: {
    status: 'completed' | 'failed';
    finishedAt: number;
    reportPath: string | null;
    matchedScenario?: string | null;
    error?: string | null;
  }

): void {
  ensureRunsTable();
  const db = getDb();
  const stmt = db.prepare(`
    UPDATE runs
    SET status = ?, finished_at = ?, report_path = ?, matched_scenario = coalesce(?, matched_scenario), error = coalesce(?, error)
    WHERE id = ?
  `);
  stmt.run(update.status, update.finishedAt, update.reportPath, update.matchedScenario ?? null, update.error ?? null, id);
  log.info(
    { event: 'run_updated', runId: id, status: update.status, matchedScenario: update.matchedScenario },
    `Run ${id} updated to ${update.status}`
  );
}

/** Records which path produced the run's tests, once planned. */
export function setRunPlan(
  id: string,
  plan: { source: RunSource; partial: boolean; uncoveredTerms: string[] }
): void {
  ensureRunsTable();
  const db = getDb();
  db.prepare(`UPDATE runs SET source = ?, partial = ?, uncovered_terms = ? WHERE id = ?`).run(
    plan.source,
    plan.partial ? 1 : 0,
    JSON.stringify(plan.uncoveredTerms),
    id
  );
  log.info({ event: 'run_planned', runId: id, ...plan }, `Run ${id} planned from ${plan.source}`);
}

/** Retrieves a single run record by ID. */
export function getRun(id: string): RunRecord | null {
  ensureRunsTable();
  const db = getDb();
  const row = db.prepare(`
    SELECT ${RUN_COLUMNS}
    FROM runs
    WHERE id = ?
  `).get(id) as any;

  return row ? toRecord(row) : null;
}

/** Lists all runs ordered by start time (newest first). */
export function listRuns(): RunRecord[] {
  ensureRunsTable();
  const db = getDb();
  const rows = db.prepare(`
    SELECT ${RUN_COLUMNS}
    FROM runs
    ORDER BY started_at DESC
  `).all() as any[];

  return rows.map(toRecord);
}
