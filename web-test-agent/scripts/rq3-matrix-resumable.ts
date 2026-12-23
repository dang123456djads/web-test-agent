// ============================================================
// Resumable runner for the secondary RQ3 matrix (plan §10) – scripts/rq3-matrix-resumable.ts
//
//   npx ts-node scripts/rq3-matrix-resumable.ts run <detailed|vague> <i>/<n>   # worker i of n
//   npx ts-node scripts/rq3-matrix-resumable.ts merge <detailed|vague>         # once every unit is there
//
// Same settings and same functions as
//   npm run defects -- --scenarios <set> --config full-agent --no-llm --repeat 2
// (runDefectMatrix, computeDefectMetrics, writeDefectReport). The only difference: the
// records of each (repeat, scenario) unit are saved as soon as the unit ends, so a
// stopped run continues instead of starting over. ExperimentRunner uses a new browser
// and an empty locator memory per run, so units do not depend on each other; each
// worker has its own temp database. A unit during which the computer slept is thrown
// away and run again, whatever its verdicts were.
//
// Other matrices (defaults are the secondary matrix above): --scenarios-root <dir>
// --config <baseline|full-agent> --repeat <k>; --scenarios-root needs --out.
//
// Test only: --out <dir> --first-defects <k> --first-scenarios <k>
// ============================================================

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

process.env['DB_PATH'] = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rq3-fa-')), 'run.db');

import { selectDefects } from '../src/defects/catalog';
import { loadDefectScenarios } from '../src/defects/cli';
import { computeDefectMetrics, DefectRunRecord } from '../src/defects/defect-metrics';
import { writeDefectReport } from '../src/defects/defect-report';
import { runDefectMatrix } from '../src/defects/defect-runner';

const SETS: Record<string, string> = { detailed: 'demo-site-v1', vague: 'demo-site-vague-v1' };
const SLEEP_GAP_MS = 60_000;

interface Unit { repeat: number; scenarioId: string; records: DefectRunRecord[] }

const argv = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = argv.indexOf(name);
  return i < 0 ? undefined : argv.splice(i, 2)[1];
};
const out = opt('--out');
const firstDefects = opt('--first-defects');
const firstScenarios = opt('--first-scenarios');
const scenariosRoot = opt('--scenarios-root');
const REPEAT = Number(opt('--repeat') ?? 2);
const CONFIG = (opt('--config') ?? 'full-agent') as 'baseline' | 'full-agent';
if (!(Number.isInteger(REPEAT) && REPEAT >= 1) || !['baseline', 'full-agent'].includes(CONFIG)) throw new Error('bad --repeat or --config');
if (scenariosRoot && !out) throw new Error('--scenarios-root needs --out');
const [mode, set, shard] = argv;
if (!['run', 'merge'].includes(mode) || !SETS[set]) throw new Error('usage: run <detailed|vague> <i>/<n> | merge <detailed|vague>');
if ((firstDefects || firstScenarios) && !out) throw new Error('--first-* is for tests and needs --out');

const scenariosPath = `${scenariosRoot ?? 'experiments/generated-rq3-v1.5-claude'}/${SETS[set]}`;
const outputDir = path.join(out ?? 'reports/defects-v1.5-claude', `${set}-${CONFIG}`);
const partsDir = path.join(outputDir, '_parts');
const defects = selectDefects().slice(0, firstDefects ? Number(firstDefects) : undefined);
const scenarios = loadDefectScenarios(scenariosPath).slice(0, firstScenarios ? Number(firstScenarios) : undefined);
const runsPerUnit = defects.length + 1;
const key = (u: { repeat: number; scenarioId: string }) => `${u.repeat}|${u.scenarioId}`;

function savedUnits(): Map<string, Unit> {
  const units = new Map<string, Unit>();
  if (!fs.existsSync(partsDir)) return units;
  for (const file of fs.readdirSync(partsDir).filter((f) => f.endsWith('.jsonl'))) {
    for (const line of fs.readFileSync(path.join(partsDir, file), 'utf-8').split('\n')) {
      let unit: Unit;
      try { unit = JSON.parse(line); } catch { continue; } // empty line, or cut off by a crash
      if (unit.records.length !== runsPerUnit) throw new Error(`${file}: unit ${key(unit)} has ${unit.records.length} runs`);
      if (units.has(key(unit))) throw new Error(`${file}: unit ${key(unit)} saved twice`);
      units.set(key(unit), unit);
    }
  }
  return units;
}

async function run(): Promise<void> {
  const [i, n] = (shard ?? '0/1').split('/').map(Number);
  if (!(i >= 0 && i < n)) throw new Error(`bad worker number ${shard}`);
  fs.mkdirSync(partsDir, { recursive: true });
  const all = Array.from({ length: REPEAT }, (_, k) => k + 1).flatMap((repeat) => scenarios.map((scenario) => ({ repeat, scenario })));
  const mine = all.filter((_, index) => index % n === i);
  const saved = savedUnits();
  const todo = mine.filter((u) => !saved.has(key({ repeat: u.repeat, scenarioId: u.scenario.id })));
  const file = path.join(partsDir, `${new Date().toISOString().replace(/[:.]/g, '-')}-w${i}of${n}.jsonl`);
  console.log(`${set} worker ${i}/${n}: ${mine.length} units, ${todo.length} to do`);

  let slept = false;
  let last = Date.now();
  setInterval(() => {
    const now = Date.now();
    if (now - last > SLEEP_GAP_MS) slept = true;
    last = now;
  }, 1_000).unref();

  for (const { repeat, scenario } of todo) {
    for (;;) {
      slept = false;
      const records = await runDefectMatrix([scenario], defects, {
        llmTracker: null,
        configurations: [CONFIG],
        repeat: 1,
        runner: { timeoutMs: 3000, llmClient: null },
      });
      await new Promise((r) => setTimeout(r, 1_100)); // lets the sleep check see the last run
      if (slept) {
        console.log(`UNIT_DISCARDED r${repeat} ${scenario.id}: the computer slept`);
        continue;
      }
      const unit: Unit = { repeat, scenarioId: scenario.id, records: records.map((r) => ({ ...r, repeat })) };
      fs.appendFileSync(file, JSON.stringify(unit) + '\n');
      console.log(`UNIT_DONE r${repeat} ${scenario.id}`);
      break;
    }
  }
  console.log(`WORKER_DONE ${set} ${i}/${n}`);
}

function merge(): void {
  const saved = savedUnits();
  const missing: string[] = [];
  const records: DefectRunRecord[] = [];
  for (let repeat = 1; repeat <= REPEAT; repeat++) {
    for (const scenario of scenarios) {
      const unit = saved.get(key({ repeat, scenarioId: scenario.id }));
      if (unit) records.push(...unit.records);
      else missing.push(key({ repeat, scenarioId: scenario.id }));
    }
  }
  if (missing.length > 0) throw new Error(`${missing.length} unit(s) missing, no report written`);
  const scenarioIds = scenarios.map((s) => s.id);
  const metrics = [computeDefectMetrics(records, defects, scenarioIds, CONFIG)];
  const { jsonPath } = writeDefectReport(
    { generatedAt: new Date().toISOString(), scenariosPath, repeat: REPEAT, llmModel: null, catalog: defects, scenarioIds, records, metrics },
    outputDir
  );
  const m = metrics[0];
  console.log(`${CONFIG} DDR ${m.detectedDefects}/${m.totalDefects} · valid ${m.validScenarios}/${m.totalScenarios} · flaky cells ${m.flakyCells}\n${jsonPath}`);
}

(mode === 'run' ? run() : Promise.resolve().then(merge)).then(
  () => process.exit(0),
  (err) => { console.error(String(err?.stack ?? err)); process.exit(1); }
);
