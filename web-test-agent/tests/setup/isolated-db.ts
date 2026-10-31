/**
 * Test setup (jest setupFilesAfterEnv): every test file gets its own SQLite
 * database under os.tmpdir(), so tests never write data/agent.db and parallel
 * workers or overlapping `npm test` runs cannot share locator memory or runs.
 *
 * A test that sets DB_PATH itself still wins; production code and its
 * default path (data/agent.db) are unchanged.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const DIR = path.join(os.tmpdir(), 'wta-test-db');
fs.mkdirSync(DIR, { recursive: true });

const testFile = path.relative(path.resolve(__dirname, '../..'), expect.getState().testPath ?? 'unknown');
const dbFile = path.join(
  DIR,
  `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${testFile.replace(/[\\/:]/g, '_')}.db`
);
process.env['DB_PATH'] = dbFile;

afterAll(() => {
  // The connection belongs to this test file's module registry; close it so the file can go
  try {
    require('../../src/db/db').closeDb();
  } catch {
    // db module never loaded or already closed
  }
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(dbFile + suffix);
    } catch {
      // never created, or still held by a registry the test reset itself
    }
  }
});
