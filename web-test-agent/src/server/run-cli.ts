import 'dotenv/config';
import { randomUUID } from 'crypto';
import { checkTargetUrl, loadOriginPolicy } from '../safety/origin-policy';
import { PLAN_MODES, PlanMode } from './command-planner';
import { createRun, getRun } from './runs-store';
import { executeRun } from './runner';
import { reportDirOf } from '../report-v2/writer';

// ============================================================
// Run a dashboard test command from the terminal – src/server/run-cli.ts
//   npm run run:command -- --url <url> --command "<lệnh>" [--mode auto|library|generate] [--keep-site-state]
// --keep-site-state skips the demo-site reset after load, so ?defect=<id> /
// ?mutation=<id> in the URL stay active (the dashboard API always resets).
// Same path as POST /api/runs (origin allowlist, SafetyGuard, budgets,
// read-only network on sites that are not the project's own), recorded in
// the runs table like a dashboard run; prints the report paths. This is
// the "reproduce" command written in every report v2.
// ============================================================

export function parseRunArgs(argv: string[]): { url: string; command: string; mode: PlanMode; keepSiteState: boolean } {
  let url = '';
  let keepSiteState = false;
  let command = '';
  let mode: PlanMode = 'auto';
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${k}`);
      return argv[++i];
    };
    if (k === '--url') url = next();
    else if (k === '--keep-site-state') keepSiteState = true;
    else if (k === '--command') command = next();
    else if (k === '--mode') {
      const m = next();
      if (!(PLAN_MODES as readonly string[]).includes(m)) throw new Error(`--mode must be one of: ${PLAN_MODES.join(', ')}`);
      mode = m as PlanMode;
    } else throw new Error(`Unknown argument: ${k}`);
  }
  if (!url || !command.trim()) throw new Error('Usage: --url <url> --command "<lệnh>" [--mode auto|library|generate] [--keep-site-state]');
  return { url, command, mode, keepSiteState };
}

async function main(): Promise<void> {
  const args = parseRunArgs(process.argv.slice(2));
  const target = checkTargetUrl(args.url, loadOriginPolicy());
  if (!target.allowed) throw new Error(target.message ?? `Origin not allowed: ${args.url}`);
  const runId = randomUUID();
  createRun({ id: runId, url: target.url, objective: args.command, startedAt: Date.now(), mode: args.mode });
  try {
    await executeRun(runId, target.url, args.command, args.mode, { resetSite: !args.keepSiteState });
  } catch {
    // recorded in the runs table; the report paths below say what exists
  }
  const run = getRun(runId);
  console.log(`run ${runId}: ${run?.status ?? 'unknown'}${run?.error ? ` (${run.error})` : ''}`);
  console.log(`detailed report: ${reportDirOf(runId)}`);
  if (run?.reportPath) console.log(`v1 report: ${run.reportPath}`);
  process.exitCode = run?.status === 'completed' ? 0 : 1;
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`run:command failed: ${String((err as Error)?.message ?? err)}`);
    process.exit(2);
  });
}
