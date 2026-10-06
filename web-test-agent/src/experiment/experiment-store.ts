import { getDb } from '../db/db';
import { getLogger } from '../logger';
import { ExperimentResult } from './types';

// ============================================================
// Experiment Store – web-test-agent / src/experiment/experiment-store.ts
// Persists ExperimentResult to a new experiment_results table in
// the existing M0 SQLite database. Creates the table via migration
// on first call — no changes to existing tables.
// ============================================================

const log = getLogger('experiment-store');

/** Ensures the experiment_results table exists (idempotent). */
export function ensureExperimentTable(): void {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS experiment_results (
      id                      TEXT PRIMARY KEY,
      scenario_id             TEXT NOT NULL,
      configuration           TEXT NOT NULL,
      started_at              INTEGER NOT NULL,
      duration_ms             INTEGER NOT NULL,
      exec_status             TEXT NOT NULL,
      failure_classifications TEXT NOT NULL,  -- JSON array
      steps_completed         INTEGER NOT NULL,
      total_steps             INTEGER NOT NULL,
      verdict                 TEXT NOT NULL,
      confidence              REAL NOT NULL,
      evidence_count          INTEGER NOT NULL,
      healing_attempted       INTEGER,         -- 0/1 or NULL
      healing_status          TEXT,
      healing_strategy        TEXT,
      healing_original_locator TEXT,
      healing_healed_locator  TEXT,
      healing_duration_ms     REAL,
      mutation_applied        INTEGER NOT NULL, -- 0/1
      mutation_type           TEXT,
      created_at              TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_exp_scenario
      ON experiment_results (scenario_id);

    CREATE INDEX IF NOT EXISTS idx_exp_configuration
      ON experiment_results (configuration);

    CREATE INDEX IF NOT EXISTS idx_exp_mutation_type
      ON experiment_results (mutation_type);
  `);

  log.info({ event: 'experiment_table_ready' }, 'experiment_results table ensured');
}

/** Persist one ExperimentResult row. */
export function saveResult(result: ExperimentResult): void {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO experiment_results (
      id, scenario_id, configuration, started_at, duration_ms,
      exec_status, failure_classifications,
      steps_completed, total_steps,
      verdict, confidence, evidence_count,
      healing_attempted, healing_status, healing_strategy,
      healing_original_locator, healing_healed_locator, healing_duration_ms,
      mutation_applied, mutation_type
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?,
      ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?
    )
  `);

  stmt.run(
    result.experimentId,
    result.scenarioId,
    result.configuration,
    result.startedAt,
    result.durationMs,
    result.execution.status,
    JSON.stringify(result.execution.failureClassifications),
    result.execution.stepsCompleted,
    result.execution.totalSteps,
    result.evaluation.verdict,
    result.evaluation.confidence,
    result.evaluation.evidenceCount,
    result.healing !== null ? 1 : null,
    result.healing?.status ?? null,
    result.healing?.strategy ?? null,
    result.healing?.originalLocator ?? null,
    result.healing?.healedLocator ?? null,
    result.healing?.durationMs ?? null,
    result.mutation.applied ? 1 : 0,
    result.mutation.type ?? null
  );
}

/** Persist a batch of results. */
export function saveResults(results: ExperimentResult[]): number {
  ensureExperimentTable();
  const saveAll = getDb().transaction((rows: ExperimentResult[]) => {
    for (const r of rows) saveResult(r);
  });
  saveAll(results);
  log.info({ event: 'results_persisted', count: results.length }, `Persisted ${results.length} experiment results`);
  return results.length;
}

/** Return total row count in experiment_results. */
export function countResults(): number {
  const db = getDb();
  const row = db.prepare('SELECT COUNT(*) as cnt FROM experiment_results').get() as { cnt: number };
  return row.cnt;
}

/** Return row counts grouped by configuration. */
export function countByConfiguration(): Record<string, number> {
  const db = getDb();
  const rows = db
    .prepare('SELECT configuration, COUNT(*) as cnt FROM experiment_results GROUP BY configuration')
    .all() as Array<{ configuration: string; cnt: number }>;
  const out: Record<string, number> = {};
  for (const r of rows) out[r.configuration] = r.cnt;
  return out;
}

/** Load all persisted results (for metrics re-computation). */
export function loadAllResults(): ExperimentResult[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM experiment_results ORDER BY started_at ASC').all() as any[];
  return rows.map(rowToResult);
}

function rowToResult(row: any): ExperimentResult {
  return {
    experimentId: row.id,
    scenarioId: row.scenario_id,
    configuration: row.configuration,
    startedAt: row.started_at,
    durationMs: row.duration_ms,
    execution: {
      status: row.exec_status,
      failureClassifications: JSON.parse(row.failure_classifications ?? '[]'),
      stepsCompleted: row.steps_completed,
      totalSteps: row.total_steps,
    },
    evaluation: {
      verdict: row.verdict,
      confidence: row.confidence,
      evidenceCount: row.evidence_count,
    },
    healing:
      row.healing_attempted !== null
        ? {
            attempted: true,
            status: row.healing_status,
            strategy: row.healing_strategy ?? null,
            originalLocator: row.healing_original_locator ?? '',
            healedLocator: row.healing_healed_locator ?? null,
            durationMs: row.healing_duration_ms ?? null,
          }
        : null,
    mutation: {
      applied: row.mutation_applied === 1,
      type: row.mutation_type ?? null,
    },
  };
}
