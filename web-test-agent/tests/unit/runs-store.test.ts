/**
 * Unit Tests – dashboard run records (src/server/runs-store.ts)
 * mode / source / partial / uncoveredTerms, including the migration of a
 * runs table created before those columns existed.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const DB_FILE = path.join(os.tmpdir(), `runs-store-test-${process.pid}.db`);

function cleanup(): void {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(DB_FILE + suffix);
    } catch {
      // not there
    }
  }
}

describe('runs-store plan fields', () => {
  let store: typeof import('../../src/server/runs-store');
  let db: typeof import('../../src/db/db');

  beforeAll(() => {
    cleanup();
    process.env['DB_PATH'] = DB_FILE;
    jest.isolateModules(() => {
      db = require('../../src/db/db');
      store = require('../../src/server/runs-store');
    });
    // A runs table from before dashboard-planner-v1, with one old run
    db.getDb().exec(`
      CREATE TABLE runs (
        id TEXT PRIMARY KEY, url TEXT NOT NULL, objective TEXT NOT NULL, status TEXT NOT NULL,
        started_at INTEGER NOT NULL, finished_at INTEGER, report_path TEXT, matched_scenario TEXT, error TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO runs (id, url, objective, status, started_at) VALUES ('old-run', 'file:///x', 'login', 'completed', 1);
    `);
  });

  afterAll(() => {
    db.closeDb();
    delete process.env['DB_PATH'];
    cleanup();
  });

  it('migrates an old table: old runs read as mode auto, source unknown, not partial', () => {
    const old = store.getRun('old-run');
    expect(old).toMatchObject({ mode: 'auto', source: null, partial: false, uncoveredTerms: [] });
  });

  it('stores the requested mode, then the planned source and coverage', () => {
    store.createRun({ id: 'run-1', url: 'file:///demo', objective: 'đăng nhập và giỏ hàng', startedAt: 10, mode: 'library' });
    expect(store.getRun('run-1')).toMatchObject({ mode: 'library', source: null, partial: false, uncoveredTerms: [] });

    store.setRunPlan('run-1', { source: 'library', partial: true, uncoveredTerms: ['cart'] });
    store.updateRun('run-1', { status: 'completed', finishedAt: 20, reportPath: 'reports/run-1.html' });

    const run = store.getRun('run-1');
    expect(run).toMatchObject({
      status: 'completed',
      mode: 'library',
      source: 'library',
      partial: true,
      uncoveredTerms: ['cart'],
    });
    expect(store.listRuns().find((r) => r.id === 'run-1')).toEqual(run);
  });

  it('defaults the mode to auto for callers that do not send one', () => {
    store.createRun({ id: 'run-2', url: 'file:///demo', objective: 'login', startedAt: 30 });
    store.setRunPlan('run-2', { source: 'generate', partial: false, uncoveredTerms: [] });
    expect(store.getRun('run-2')).toMatchObject({ mode: 'auto', source: 'generate', partial: false });
  });
});
