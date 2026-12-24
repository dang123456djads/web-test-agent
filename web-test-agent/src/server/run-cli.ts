import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { checkTargetUrl, loadOriginPolicy } from '../safety/origin-policy';
import { PLAN_MODES, PlanMode } from './command-planner';
import { createRun, getRun } from './runs-store';
import { executeRun } from './runner';
import { LLM_CHOICES, LlmChoice, parseLlmChoice } from './dashboard-llm';
import { loadReportV2, reportDirOf } from '../report-v2/writer';

// ============================================================
// Run a dashboard test command from the terminal – src/server/run-cli.ts
//   npm run run:command -- --url <url> --command "<lệnh>" [--mode auto|library|generate] [--llm gemini|claude] [--keep-site-state]
// --keep-site-state skips the demo-site reset after load, so ?defect=<id> /
// ?mutation=<id> in the URL stay active (the dashboard API skips it by itself for such a URL).
//   npm run run:command -- --url <url> --scenarios <folder> [--mode library|generate]
// replays saved scenario files (e.g. experiments/generated-product/<…>/scenarios)
// instead of planning from a command.
//   --db <file>       SQLite file for the runs table (default: env DB_PATH,
//                     else data/agent.db) – tests and checks use a temp DB
//   --reports <dir>   root of the report folders (default: reports/)
// Same path as POST /api/runs (origin allowlist, SafetyGuard, budgets,
// read-only network on sites that are not the project's own), recorded in
// the runs table like a dashboard run; prints the report paths. This is
// the "reproduce" command written in every report v2.
// ============================================================

export interface RunArgs {
  url: string;
  command: string;
  mode: PlanMode;
  /** AI for this run; omitted = Gemini */
  llm?: LlmChoice;
  keepSiteState: boolean;
  scenarios: string | null;
  /** SQLite file for this run (sets DB_PATH before the DB is opened); null = default */
  db: string | null;
  /** Report root folder; null = default reports/ */
  reportsRoot: string | null;
}

export function parseRunArgs(argv: string[]): RunArgs {
  let url = '';
  let db: string | null = null;
  let reportsRoot: string | null = null;
  let keepSiteState = false;
  let scenarios: string | null = null;
  let command = '';
  let mode: PlanMode = 'auto';
  let llm: LlmChoice | null = null;
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${k}`);
      return argv[++i];
    };
    if (k === '--url') url = next();
    else if (k === '--keep-site-state') keepSiteState = true;
    else if (k === '--scenarios') scenarios = next();
    else if (k === '--db') db = next();
    else if (k === '--reports') reportsRoot = next();
    else if (k === '--command') command = next();
    else if (k === '--llm') {
      llm = parseLlmChoice(next()) ?? null;
      if (!llm) throw new Error(`--llm must be one of: ${LLM_CHOICES.join(', ')}`);
    } else if (k === '--mode') {
      const m = next();
      if (!(PLAN_MODES as readonly string[]).includes(m)) throw new Error(`--mode must be one of: ${PLAN_MODES.join(', ')}`);
      mode = m as PlanMode;
    } else throw new Error(`Unknown argument: ${k}`);
  }
  if (scenarios && !command.trim()) command = `Phát lại các ca đã lưu (${path.basename(path.dirname(path.resolve(scenarios)))})`;
  if (scenarios && mode === 'auto') mode = 'library';
  if (!url || !command.trim()) throw new Error('Usage: --url <url> (--command "<lệnh>" | --scenarios <folder>) [--mode auto|library|generate] [--llm gemini|claude] [--keep-site-state] [--db <file>] [--reports <dir>]');
  return { url, command, mode, ...(llm ? { llm } : {}), keepSiteState, scenarios, db, reportsRoot };
}

/** Saved ExperimentScenario files of a folder, as test cases on `url` */
export function loadSavedScenarios(folder: string, url: string) {
  const files = fs.readdirSync(folder).filter((f) => f.endsWith('.json')).sort();
  const items = files.map((f) => JSON.parse(fs.readFileSync(path.join(folder, f), 'utf-8')));
  const scenarios = items.filter((x) => x && x.testCase && Array.isArray(x.testCase.steps));
  if (!scenarios.length) throw new Error(`No scenario files in ${folder}`);
  return { ids: scenarios.map((x) => String(x.id)), testCases: scenarios.map((x) => ({ ...x.testCase, startUrl: url })) };
}

/** The arguments of a replay, without where this particular run stored its DB / reports */
export function reproduceArgs(argv: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--db' || argv[i] === '--reports') i++;
    else out.push(argv[i]);
  }
  return out;
}

async function main(): Promise<void> {
  const args = parseRunArgs(process.argv.slice(2));
  // Before anything opens the database (runs-store opens it lazily)
  if (args.db) process.env['DB_PATH'] = path.resolve(args.db);
  const reportsRoot = args.reportsRoot ? path.resolve(args.reportsRoot) : undefined;
  console.log(`database: ${path.resolve(process.env['DB_PATH'] ?? path.join('data', 'agent.db'))}`);
  const target = checkTargetUrl(args.url, loadOriginPolicy());
  if (!target.allowed) throw new Error(target.message ?? `Origin not allowed: ${args.url}`);
  const runId = randomUUID();
  createRun({ id: runId, url: target.url, objective: args.command, startedAt: Date.now(), mode: args.mode });
  try {
    const saved = args.scenarios ? loadSavedScenarios(args.scenarios, target.url) : null;
    await executeRun(runId, target.url, args.command, args.mode, {
      resetSite: !args.keepSiteState,
      ...(args.llm ? { llm: args.llm } : {}),
      ...(reportsRoot ? { reportsRoot } : {}),
      ...(saved
        ? {
            preplanned: { source: args.mode === 'generate' ? 'generate' : 'heuristic', testCases: saved.testCases, scenarioIds: saved.ids, partial: false, uncoveredTerms: [] },
            reproduce: { command: `npm run run:command -- ${reproduceArgs(process.argv.slice(2)).map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`, note: 'Phát lại đúng các ca đã lưu trong thư mục.' },
          }
        : {}),
    });
  } catch {
    // recorded in the runs table; the report paths below say what exists
  }
  const run = getRun(runId);
  console.log(`run ${runId}: ${run?.status ?? 'unknown'}${run?.error ? ` (${run.error})` : ''}`);
  console.log(`detailed report: ${reportDirOf(runId, reportsRoot)}`);
  const report = loadReportV2(runId, reportsRoot);
  for (const t of report?.tests ?? []) console.log(`${t.verdict}  ${t.name}: ${t.reason}`);
  if (run?.reportPath) console.log(`v1 report: ${run.reportPath}`);
  process.exitCode = run?.status === 'completed' ? 0 : 1;
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`run:command failed: ${String((err as Error)?.message ?? err)}`);
    process.exit(2);
  });
}
