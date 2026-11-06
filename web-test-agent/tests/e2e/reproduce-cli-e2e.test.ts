/**
 * E2E – the "reproduce" command written in report v2 really reproduces (no LLM)
 * Spawns the real CLI (npm run run:command = ts-node src/server/run-cli.ts)
 * with --db / --reports in a temp folder; DB_PATH is removed from the child's
 * environment, so only --db keeps it away from data/agent.db (checked).
 *   1. a run that fails on a seeded defect (existing ?defect= mechanism, the
 *      catalog is not read) -> its own reproduce command -> same FAIL + reason
 *   2. --scenarios replays saved cases as heuristic-generated, mode library
 */

import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { loadReportV2 } from '../../src/report-v2/writer';
import { uniqueTempDir } from '../helpers/temp-dir';

const ROOT = path.resolve(__dirname, '../..');
const DEMO_URL = pathToFileURL(path.join(ROOT, 'demo-site/index.html')).href;
const AGENT_DB = path.join(ROOT, 'data', 'agent.db');

/** Split a reproduce command line ("npm run run:command -- a \"b c\"") into its CLI arguments */
function cliArgs(command: string): string[] {
  const rest = command.replace(/^npm run run:command --\s*/, '');
  return Array.from(rest.matchAll(/"([^"]*)"|(\S+)/g)).map((m) => m[1] ?? m[2]);
}

describe('reproduce command (real CLI, temp DB)', () => {
  const tmp = uniqueTempDir('reproduce-cli');
  const db = path.join(tmp, 'runs.db');
  const reports = path.join(tmp, 'reports');
  const stamp = () => (fs.existsSync(AGENT_DB) ? `${fs.statSync(AGENT_DB).size}:${fs.statSync(AGENT_DB).mtimeMs}` : 'absent');

  const cli = (args: string[]) => {
    const env = { ...process.env };
    delete env['DB_PATH'];
    const r = spawnSync(process.execPath, ['-r', 'ts-node/register/transpile-only', 'src/server/run-cli.ts', ...args, '--db', db, '--reports', reports], {
      cwd: ROOT,
      env,
      encoding: 'utf-8',
      timeout: 240_000,
    });
    const out = r.stdout.split('\n').filter((l) => !l.startsWith('{"level'));
    const runId = /^run ([0-9a-f-]{36}):/m.exec(r.stdout)?.[1];
    return { status: r.status, out, runId, stderr: r.stderr };
  };

  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it('a failed run replayed from its own reproduce command gives the same FAIL verdict and reason, and never touches data/agent.db', () => {
    const before = stamp();
    const first = cli(['--url', `${DEMO_URL}?defect=counter_increment_by_two`, '--command', 'Counter tăng', '--mode', 'library', '--keep-site-state']);
    expect(first.runId).toBeDefined();
    expect(first.out).toContain(`database: ${db}`);
    const r1 = loadReportV2(first.runId!, reports)!;
    const fail1 = r1.tests.find((t) => t.verdict === 'FAIL')!;
    expect(fail1.reason).toBe('Assertion "Counter bằng 1" không đạt: mong đợi "1", thực tế "2".');
    // the reproduce command never carries where this run stored its DB / reports
    expect(r1.reproduce.command).not.toMatch(/--db|--reports/);

    const second = cli(cliArgs(r1.reproduce.command));
    const r2 = loadReportV2(second.runId!, reports)!;
    expect(second.runId).not.toBe(first.runId);
    expect(r2.tests.map((t) => [t.name, t.verdict, t.reason])).toEqual(r1.tests.map((t) => [t.name, t.verdict, t.reason]));
    expect(second.out).toContain(`FAIL  ${fail1.name}: ${fail1.reason}`);
    expect(second.status).toBe(1); // a failed run exits non-zero
    expect(r2.reproduce.command).toBe(r1.reproduce.command);

    // both runs are in the temp DB, none in data/agent.db; legacy v1 files under --reports too
    const Database = require('better-sqlite3');
    const conn = new Database(db, { readonly: true });
    expect(conn.prepare('SELECT id, status FROM runs ORDER BY started_at').all()).toEqual([
      { id: first.runId, status: 'failed' },
      { id: second.runId, status: 'failed' },
    ]);
    conn.close();
    expect(fs.existsSync(path.join(reports, `run-${second.runId}.html`))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'reports', `run-${second.runId}.html`))).toBe(false);
    expect(stamp()).toBe(before);
  }, 300_000);

  it('--scenarios replays saved heuristic cases (library mode, heuristic-generated, same command to reproduce)', () => {
    const saved = path.join(tmp, 'saved', 'scenarios');
    fs.mkdirSync(saved, { recursive: true });
    // the 4 cases saved by the product generator's heuristic mode (committed record), copied so the record stays untouched
    const record = path.join(ROOT, 'experiments/generated-product/file_demo-site/2026-11-05T16-31-17-129Z_heuristic/scenarios');
    for (const f of fs.readdirSync(record)) fs.copyFileSync(path.join(record, f), path.join(saved, f));
    const run = cli(['--url', DEMO_URL, '--scenarios', saved]);
    const r = loadReportV2(run.runId!, reports)!;
    expect(r.header).toMatchObject({ source: 'heuristic-generated', mode: 'library' });
    expect(r.tests.map((t) => t.verdict)).toEqual(['PASS', 'PASS', 'PASS', 'PASS']);
    expect(r.reproduce.command).toBe(`npm run run:command -- --url ${DEMO_URL} --scenarios ${/\s/.test(saved) ? `"${saved}"` : saved}`);
    expect(run.status).toBe(0);
  }, 300_000);
});
