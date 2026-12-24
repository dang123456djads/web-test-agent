/**
 * Unit Tests – data of the live demo (src/server/demo-show.ts)
 * Temporary database and reports folder; no browser, no LLM.
 */

import * as fs from 'fs';
import * as path from 'path';
import { addRecordedAiRun, useDemoFolders } from '../../src/server/demo-show';
import { uniqueTempDir } from '../helpers/temp-dir';

describe('live demo data', () => {
  const root = uniqueTempDir('demo-show');
  const saved = { db: process.env['DB_PATH'], out: process.env['PRODUCT_GEN_OUT_ROOT'] };

  afterAll(async () => {
    (await import('../../src/db/db')).closeDb();
    for (const [key, value] of [['DB_PATH', saved.db], ['PRODUCT_GEN_OUT_ROOT', saved.out]] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('starts from an empty history holding only the recorded AI run, with its real date and model', async () => {
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, 'demo.db'), 'old');
    useDemoFolders(root);
    expect(fs.existsSync(path.join(root, 'demo.db'))).toBe(false);

    const reports = path.join(root, 'reports');
    const id = await addRecordedAiRun(reports);
    const { listRuns } = await import('../../src/server/runs-store');
    expect(listRuns()).toEqual([
      expect.objectContaining({ id, mode: 'generate', source: 'generate', status: 'completed', startedAt: Date.parse('2026-12-23T17:22:55.005Z') }),
    ]);

    const report = JSON.parse(fs.readFileSync(path.join(reports, id, 'report.json'), 'utf8'));
    expect(report.llm.servedModels).toEqual(['claude-opus-5-6']);
    expect(report.summary).toMatchObject({ total: 4, passed: 4 });
  });
});
