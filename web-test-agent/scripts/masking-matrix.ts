// ============================================================
// Does self-healing hide defects? Runner – scripts/masking-matrix.ts
// Registered in docs/rq3-addendum-v1.11-masking.md. No LLM is called.
//
//   npx ts-node scripts/masking-matrix.ts plan                      # counts only, starts no browser
//   npx ts-node scripts/masking-matrix.ts smoke                     # wiring check: no defect, saves nothing
//   npx ts-node scripts/masking-matrix.ts run <detailed|vague> <i>/<n>
//   npx ts-node scripts/masking-matrix.ts report                    # once every unit is there
//
// Each (repeat, scenario) unit is saved when it ends, so a stopped run continues with the
// same command. A unit during which the computer slept is thrown away and run again.
// ============================================================

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'masking-'));
process.env['DB_PATH'] = path.join(TMP, 'run.db');

import { closeDb } from '../src/db/db';
import { loadDefectScenarios } from '../src/defects/cli';
import { toRunRecord } from '../src/defects/defect-runner';
import { ExperimentRunner } from '../src/experiment/experiment-runner';
import { ExperimentScenario } from '../src/experiment/types';
import { analyzeMasking, checkComplete, CONFIGS, conditionsFor, MaskingRecord, renderMasking, ScenarioRef } from '../src/masking/analyze';
import { applyCondition, Condition, conditionId, touchedControls } from '../src/masking/operators';
import { validityOf } from '../src/rq3/analyze';
import { loadMatrix } from '../src/rq3/analyze-load';

const SETS = {
  detailed: { dir: 'demo-site-v1', title: 'Bộ chi tiết' },
  vague: { dir: 'demo-site-vague-v1', title: 'Bộ mơ hồ' },
} as const;
type SetName = keyof typeof SETS;
const OUT = path.join(ROOT, 'reports/masking-v1.11');
const REPEAT = 2;
const SLEEP_GAP_MS = 60_000;

interface Unit { repeat: number; scenarioId: string; records: MaskingRecord[] }
const key = (u: { repeat: number; scenarioId: string }) => `${u.repeat}|${u.scenarioId}`;
const locatorOf = (s: ExperimentScenario['testCase']['steps'][number]) => s.locator ?? s.action.target_description;
const ref = (s: ExperimentScenario): ScenarioRef => ({ id: s.id, locators: s.testCase.steps.map(locatorOf) });

/** Scenarios that passed every clean run of the official RQ3 matrix (v1.5) */
function validScenarios(set: SetName): ExperimentScenario[] {
  const dir = path.join(ROOT, 'reports/defects-v1.5-claude', set);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  if (files.length !== 1) throw new Error(`${dir}: expected one matrix, found ${files.length}`);
  const matrix = loadMatrix(path.join(dir, files[0]));
  return loadDefectScenarios(path.join(ROOT, 'experiments/generated-rq3-v1.5-claude', SETS[set].dir)).filter((s) => validityOf(matrix.records, s.id).valid);
}

function savedUnits(set: SetName): Map<string, Unit> {
  const dir = path.join(OUT, set, '_parts');
  const units = new Map<string, Unit>();
  if (!fs.existsSync(dir)) return units;
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) {
    for (const line of fs.readFileSync(path.join(dir, file), 'utf-8').split('\n')) {
      let unit: Unit;
      try { unit = JSON.parse(line); } catch { continue; } // empty line, or cut off by a crash
      if (units.has(key(unit))) throw new Error(`${file}: unit ${key(unit)} saved twice`);
      units.set(key(unit), unit);
    }
  }
  return units;
}

async function runUnit(
  runner: ExperimentRunner,
  scenario: ExperimentScenario,
  repeat: number,
  conditions: (Condition | null)[] = [null, ...conditionsFor(ref(scenario))]
): Promise<Unit> {
  const records: MaskingRecord[] = [];
  for (const condition of conditions) {
    for (const configuration of CONFIGS) {
      let healedSteps: MaskingRecord['healedSteps'] = [];
      let touched: string[] = [];
      const [result] = await runner.runScenario(scenario, [configuration], {
        prepare: (page) => applyCondition(page, condition),
        inspect: async (page, replay) => {
          healedSteps = replay.steps.flatMap((done) => {
            const step = scenario.testCase.steps.find((s) => s.order === done.order)!;
            return done.locator && done.locator !== locatorOf(step) ? [{ order: done.order, original: locatorOf(step), healed: done.locator }] : [];
          });
          touched = await touchedControls(page);
        },
      });
      const r = toRunRecord(result, scenario, repeat);
      records.push({ ...r, configuration, defectId: condition ? conditionId(condition) : null, healedSteps, touched });
    }
  }
  return { repeat, scenarioId: scenario.id, records };
}

function createRunner(): ExperimentRunner {
  process.chdir(TMP); // screenshots of failed steps go to the temp folder
  return new ExperimentRunner({ timeoutMs: 3000, retryCount: 1, llmClient: null });
}

/** Clean page and `renamed` only: checks the whole path without showing how healing treats a defect */
async function smoke(): Promise<void> {
  const [scenario] = validScenarios('detailed');
  const started = Date.now();
  const unit = await runUnit(createRunner(), scenario, 1, [null, ...conditionsFor(ref(scenario)).filter((c) => c.operator === 'renamed')]);
  for (const r of unit.records) console.log(JSON.stringify({ condition: r.defectId ?? '(clean)', configuration: r.configuration, verdict: r.verdict, failureKind: r.failureKind, healed: r.healedSteps, touched: r.touched }));
  console.log(`${unit.records.length} runs, ${((Date.now() - started) / unit.records.length / 1000).toFixed(1)} s per run`);
}

async function run(set: SetName, shard: string): Promise<void> {
  const [i, n] = shard.split('/').map(Number);
  if (!(i >= 0 && i < n)) throw new Error(`bad worker number ${shard}`);
  const dir = path.join(OUT, set, '_parts');
  fs.mkdirSync(dir, { recursive: true });
  const scenarios = validScenarios(set);
  const saved = savedUnits(set);
  const mine = Array.from({ length: REPEAT }, (_, k) => k + 1)
    .flatMap((repeat) => scenarios.map((scenario) => ({ repeat, scenario })))
    .filter((_, index) => index % n === i);
  const todo = mine.filter((u) => !saved.has(key({ repeat: u.repeat, scenarioId: u.scenario.id })));
  const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-w${i}of${n}.jsonl`);
  console.log(`${set} worker ${i}/${n}: ${mine.length} units, ${todo.length} to do`);

  let slept = false;
  let last = Date.now();
  setInterval(() => {
    const now = Date.now();
    if (now - last > SLEEP_GAP_MS) slept = true;
    last = now;
  }, 1_000).unref();

  const runner = createRunner();
  for (const { repeat, scenario } of todo) {
    for (;;) {
      slept = false;
      const unit = await runUnit(runner, scenario, repeat);
      await new Promise((r) => setTimeout(r, 1_100)); // lets the sleep check see the last run
      if (slept) {
        console.log(`UNIT_DISCARDED r${repeat} ${scenario.id}: the computer slept`);
        continue;
      }
      fs.appendFileSync(file, JSON.stringify(unit) + '\n');
      console.log(`UNIT_DONE r${repeat} ${scenario.id}`);
      break;
    }
  }
  console.log(`WORKER_DONE ${set} ${i}/${n}`);
}

function report(): void {
  const parts = (Object.keys(SETS) as SetName[]).map((set) => {
    const refs = validScenarios(set).map(ref);
    const records = [...savedUnits(set).values()].flatMap((u) => u.records);
    checkComplete(refs, records, REPEAT);
    return { set, result: analyzeMasking(refs, records) };
  });
  const generatedAt = new Date().toISOString();
  for (const { set, result } of parts) fs.writeFileSync(path.join(OUT, set, 'masking.json'), JSON.stringify({ generatedAt, repeat: REPEAT, ...result }, null, 2) + '\n');
  const md = `# Tự phục hồi có che lỗi không (phụ lục v1.11)\n\nTạo tự động bởi \`scripts/masking-matrix.ts report\`, ${generatedAt}. Không gọi AI.\n\n${parts.map((p) => renderMasking(SETS[p.set].title, p.result)).join('\n')}`;
  fs.writeFileSync(path.join(OUT, 'masking.md'), md);
  console.log(md);
}

function plan(): void {
  for (const set of Object.keys(SETS) as SetName[]) {
    const refs = validScenarios(set).map(ref);
    const conditions = refs.map((s) => conditionsFor(s).length);
    const pairs = conditions.reduce((a, b) => a + b, 0);
    const controls = new Set(refs.flatMap((s) => conditionsFor(s).map((c) => c.control)));
    console.log(`${set}: ${refs.length} scenarios, ${controls.size} controls, ${pairs / 3} pairs per operator, ${(pairs + refs.length) * CONFIGS.length * REPEAT} runs`);
  }
}

async function main(): Promise<void> {
  const [mode, set, shard = '0/1'] = process.argv.slice(2);
  if (mode === 'plan') return plan();
  if (mode === 'report') return report();
  if (mode === 'smoke') return smoke();
  if (mode === 'run' && set in SETS) return run(set as SetName, shard);
  throw new Error('usage: plan | smoke | run <detailed|vague> <i>/<n> | report');
}

main().then(
  () => 0,
  (err) => { console.error(String(err?.stack ?? err)); return 1; }
).then((code) => {
  process.chdir(ROOT);
  closeDb();
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(code);
});
