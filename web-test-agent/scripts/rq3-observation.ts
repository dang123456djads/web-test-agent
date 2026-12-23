// ============================================================
// Observation experiment, plan addendum v1.8 – scripts/rq3-observation.ts
//
//   npx ts-node scripts/rq3-observation.ts check      # observes the clean page, no LLM, writes nothing
//   npx ts-node scripts/rq3-observation.ts selftest   # the comparison on v1.5 against itself, no LLM, writes nothing
//   npx ts-node scripts/rq3-observation.ts generate   # 42 calls, resumable; needs the committed addendum
//   npx ts-node scripts/rq3-observation.ts compare    # registered comparison, from stored files only
//
// Between generate and compare, for set = detailed, vague and arm = treatment, control:
//   npx ts-node scripts/rq3-matrix-resumable.ts run <set> <i>/<n> --config baseline --repeat 3 \
//     --scenarios-root experiments/generated-rq3-v1.8-observation/<arm> --out reports/defects-v1.8-observation/<arm>
//   (then the same with "merge <set>")
//
// treatment = the standard observation plus content signals (src/rq3/content-observer.ts)
// control   = the standard observation, called in the same session, counter and navigation only
// Prompt, specs, validator, model client and driver are the frozen / v1.5 ones.
// ============================================================

import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'experiments', 'generated-rq3-v1.8-observation');
const HISTORICAL = path.join(ROOT, 'experiments', 'generated-rq3-v1.5-claude');
const MATRICES = path.join(ROOT, 'reports', 'defects-v1.8-observation');
const ADDENDUM = path.join(ROOT, 'docs', 'rq3-addendum-v1.8-observation.md');
/** Observation hash recorded for all 30 units of v1.5 */
const HISTORICAL_HASH = '441fbdb4b2bfb54c45550b840cb22473db8db0ba35054c69890d53eafc2aa6ca';
const CONTROL_SPECS = ['counter', 'navigation'];
const SETS: Record<string, string> = { detailed: 'demo-site-v1', vague: 'demo-site-vague-v1' };

process.env['DB_PATH'] = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rq3-obs-')), 'run.db');

import { computeDefectMetrics } from '../src/defects/defect-metrics';
import { CLAUDE_CLI_EFFORT, CLAUDE_CLI_MODEL, ClaudeCliClient } from '../src/llm/claude-cli-client';
import { ContentDomObserver, isContentSignal } from '../src/rq3/content-observer';
import { DEFAULT_GENERATE_DEPS, GenerateDeps, parseGenerateArgs, runGenerate } from '../src/rq3/generate-cli';
import { Arm, ArmScenario, compareSet, mechanism } from '../src/rq3/observation-compare';
import { observeStates } from '../src/rq3/observe-states';
import { loadSpecs, maybeCredentials } from '../src/rq3/specs';

const sha256 = (s: string) => createHash('sha256').update(s, 'utf-8').digest('hex');
const git = (...a: string[]) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf-8' }).trim();
const readJson = (f: string) => JSON.parse(fs.readFileSync(f, 'utf-8'));

const observeControl: GenerateDeps['observe'] = async (url, credentials, mode) => {
  const o = await observeStates(url, credentials, mode);
  const hash = sha256(JSON.stringify({ e: o.elements, s: o.pageSignals }));
  if (hash !== HISTORICAL_HASH) throw new Error(`the page observation is not the one of v1.5 (${hash})`);
  return o;
};

/** The control observation, unchanged and in the same order, followed by the content signals */
const observeTreatment: GenerateDeps['observe'] = async (url, credentials, mode) => {
  const control = await observeControl(url, credentials, mode);
  const extended = await observeStates(url, credentials, mode, new ContentDomObserver());
  const base = { ...extended, pageSignals: extended.pageSignals.filter((s) => !isContentSignal(s)) };
  if (JSON.stringify(base) !== JSON.stringify(control)) throw new Error('the content observer changed the standard observation');
  return { ...control, pageSignals: [...control.pageSignals, ...extended.pageSignals.filter(isContentSignal)] };
};

async function check(): Promise<void> {
  const { spec } = loadSpecs(path.join(ROOT, 'experiments', 'specs', 'demo-site'))[0];
  const o = await observeTreatment(spec.startUrl, maybeCredentials(spec.testData), 'states');
  console.log(`standard observation = v1.5 (${HISTORICAL_HASH.slice(0, 12)}…): ${o.elements.length} elements, ${o.pageSignals.filter((s) => !isContentSignal(s)).length} signals`);
  console.log(`added: ${JSON.stringify(o.pageSignals.filter(isContentSignal), null, 2)}`);
  console.log(`treatment observation hash ${sha256(JSON.stringify({ e: o.elements, s: o.pageSignals }))}`);
}

function registration() {
  const files = [
    ADDENDUM, __filename, path.join(ROOT, 'scripts', 'rq3-matrix-resumable.ts'), path.join(ROOT, 'src', 'llm', 'claude-cli-client.ts'),
    ...['content-observer.ts', 'observe-states.ts', 'observation-compare.ts'].map((f) => path.join(ROOT, 'src', 'rq3', f)),
    path.join(ROOT, 'src', 'observer', 'dom-observer.ts'),
  ];
  const commit = git('log', '-1', '--format=%H', '--', ADDENDUM);
  if (!commit || git('status', '--porcelain', '--', ...files)) throw new Error('Refusing to generate: commit the v1.8 addendum and its code first.');
  return { addendum: 'docs/rq3-addendum-v1.8-observation.md', addendumSha256: sha256(fs.readFileSync(ADDENDUM, 'utf-8').replace(/\r\n/g, '\n')), addendumCommit: commit, head: git('rev-parse', 'HEAD') };
}

async function generate(): Promise<void> {
  const reg = registration();
  fs.mkdirSync(OUT, { recursive: true });
  const cliVersion = execFileSync('claude', ['--version'], { encoding: 'utf-8' }).trim();
  fs.appendFileSync(path.join(OUT, '_sessions.jsonl'), JSON.stringify({ startedAt: new Date().toISOString(), ...reg, model: CLAUDE_CLI_MODEL, effort: CLAUDE_CLI_EFFORT, cliVersion }) + '\n');
  // Repeat by repeat, so both arms are called close in time
  for (const repeat of [1, 2, 3]) {
    for (const arm of ['treatment', 'control'] as const) {
      const out = path.join(OUT, arm);
      const args = parseGenerateArgs([
        '--spec-set', 'detailed,vague', '--repeats', String(repeat), '--max-calls', '10', '--resume',
        '--out', out, '--runs-dir', path.join(out, '_generation-runs'),
        ...(arm === 'control' ? ['--only', CONTROL_SPECS.join(',')] : []),
      ]);
      const summary = await runGenerate(args, {
        ...DEFAULT_GENERATE_DEPS,
        createLlmClient: () => new ClaudeCliClient(),
        observe: arm === 'treatment' ? observeTreatment : observeControl,
        // The driver only checks that a key is set; this client reads none
        env: { GEMINI_API_KEY: 'not-used-by-the-claude-cli-client' },
      });
      console.log(`${arm} r${repeat}: stoppedBy=${summary.stoppedBy} attempted=${summary.attempted.length}`);
      if (summary.stoppedBy !== 'finished') throw new Error('stopped early; run the same command again to continue');
    }
  }
}

function loadArm(scenarioDir: string, matrixDir: string, contentSelectors: Set<string>): Arm {
  const files = fs.readdirSync(matrixDir).filter((f) => /^defect-matrix-.*\.json$/.test(f));
  if (files.length !== 1) throw new Error(`${matrixDir}: exactly one defect-matrix JSON expected, found ${files.length}`);
  const m = readJson(path.join(matrixDir, files[0]));
  const metrics = computeDefectMetrics(m.records, m.catalog, m.scenarioIds, 'baseline');
  const scenarios: ArmScenario[] = [];
  for (const specId of fs.readdirSync(scenarioDir).filter((d) => fs.statSync(path.join(scenarioDir, d)).isDirectory())) {
    for (const r of fs.readdirSync(path.join(scenarioDir, specId))) {
      const unit = path.join(scenarioDir, specId, r);
      for (const v of readJson(path.join(unit, '_run.meta.json')).verdicts ?? []) {
        if (!v.accepted) continue;
        const { testCase } = readJson(path.join(unit, `${v.scenarioId}.json`));
        scenarios.push({
          id: v.scenarioId, specId, repeat: Number(r.slice(1)),
          checksContent: testCase.assertions.some((a: { target?: string }) => contentSelectors.has((a.target ?? '').trim())),
          outcomeUnobservable: v.validationFlags.includes('outcome_unobservable'),
        });
      }
    }
  }
  const known = new Set(m.scenarioIds);
  if (scenarios.length !== known.size || scenarios.some((s) => !known.has(s.id))) throw new Error(`${matrixDir}: the matrix and the accepted scenarios differ`);
  return { cells: metrics.matrix, scenarios, validIds: metrics.scenarios.filter((s) => s.valid).map((s) => s.scenarioId) };
}

/** `selftest` compares v1.5 with itself: DDR 17/25 and 15/25, nothing gained or lost, not_supported */
async function compare(selfTest = false): Promise<void> {
  const { spec } = loadSpecs(path.join(ROOT, 'experiments', 'specs', 'demo-site'))[0];
  const o = await observeTreatment(spec.startUrl, maybeCredentials(spec.testData), 'states');
  const selectors = new Set(o.pageSignals.filter(isContentSignal).map((s) => s.selector));
  const result: Record<string, unknown> = { generatedAt: new Date().toISOString(), contentSelectors: [...selectors] };
  for (const [set, version] of Object.entries(SETS)) {
    const historical = loadArm(path.join(HISTORICAL, version), path.join(ROOT, 'reports', 'defects-v1.5-claude', set), selectors);
    const arm = (name: string) => (selfTest ? historical : loadArm(path.join(OUT, name, version), path.join(MATRICES, name, `${set}-baseline`), selectors));
    const treatment = arm('treatment');
    const concurrent = arm('control');
    const all = [...new Set(treatment.scenarios.map((s) => s.specId))];
    result[set] = {
      ...compareSet(treatment, historical, concurrent),
      mechanismCounterNavigation: { treatment: mechanism(treatment, CONTROL_SPECS), concurrent: mechanism(concurrent, CONTROL_SPECS), historical: mechanism(historical, CONTROL_SPECS) },
      allSpecs: { treatment: mechanism(treatment, all), historical: mechanism(historical, all) },
    };
  }
  if (selfTest) return console.log(JSON.stringify(result, null, 1));
  const file = path.join(MATRICES, `observation-comparison-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2) + `\nwritten ${file}`);
}

const commands: Record<string, () => Promise<void>> = { check, generate, compare: () => compare(), selftest: () => compare(true) };
const run = commands[process.argv[2] ?? ''];
if (!run) {
  console.error('usage: rq3-observation.ts check | selftest | generate | compare');
  process.exit(2);
}
run().then(() => process.exit(0), (err) => { console.error(String(err?.message ?? err)); process.exit(1); });
