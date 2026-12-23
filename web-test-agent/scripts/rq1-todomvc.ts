// ============================================================
// RQ1 on a second app (TodoMVC), plan addendum v1.10 – scripts/rq1-todomvc.ts
//
//   npx ts-node scripts/rq1-todomvc.ts check      # observes the app, no LLM, writes nothing
//   npx ts-node scripts/rq1-todomvc.ts selftest   # whole path with a FAKE provider, temp folders only
//   npx ts-node scripts/rq1-todomvc.ts generate   # 15 units, resumable; needs the committed addendum
//   npx ts-node scripts/rq1-todomvc.ts clean      # accepted scenarios x 3 on the app
//   npx ts-node scripts/rq1-todomvc.ts summary    # registered metrics, from stored files only
//
// Driver, prompt, validator, observation and model client are the ones of addendum v1.5; only the spec
// set and the app change. The app is served by apps/serve-todomvc.js on 127.0.0.1:8282.
// ============================================================

import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'experiments', 'generated-rq1-todomvc-v1.10');
const ADDENDUM = path.join(ROOT, 'docs', 'rq1-addendum-v1.10-todomvc.md');
const SET = 'todomvc-v1';
/** Specs whose operations the frozen generator all supports (rq1-todomvc-freeze-v1.md) */
const SUPPORTED = ['add-complete', 'filter', 'toggle-all-counter'];
/** Hash of the observation registered in the addendum */
const OBSERVATION_HASH = 'c6bffd11d6cb0b027852b121551377c51f297702c9dc18452455a4479f0e483d';

// Before anything opens a database
process.env['DB_PATH'] = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rq1-todo-')), 'run.db');

import { CLAUDE_CLI_EFFORT, CLAUDE_CLI_MODEL, ClaudeCliClient } from '../src/llm/claude-cli-client';
import { LLMClient, LLMResponse } from '../src/llm/types';
import { DEFAULT_GENERATE_DEPS, GenerateDeps, parseGenerateArgs, runGenerate } from '../src/rq3/generate-cli';
import { observeStates } from '../src/rq3/observe-states';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { createServer, PORT } = require('../apps/serve-todomvc.js') as { createServer: () => http.Server; PORT: number };
const URL_ = `http://127.0.0.1:${PORT}/`;

const sha256 = (s: string) => createHash('sha256').update(s, 'utf-8').digest('hex');
const git = (...a: string[]) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf-8' }).trim();
const readJson = (f: string) => JSON.parse(fs.readFileSync(f, 'utf-8'));

/** Starts the app, or reuses an instance on the port that serves the same page */
async function serve(): Promise<void> {
  const server = createServer();
  const busy = await new Promise<boolean>((resolve, reject) => {
    server.once('error', (e: NodeJS.ErrnoException) => (e.code === 'EADDRINUSE' ? resolve(true) : reject(e)));
    server.listen(PORT, '127.0.0.1', () => resolve(false));
  });
  if (!busy) return;
  const served = await (await fetch(URL_)).text();
  if (served !== fs.readFileSync(path.join(ROOT, 'apps', 'todomvc', 'index.html'), 'utf-8')) throw new Error(`port ${PORT} is used by another app`);
}

const observe: GenerateDeps['observe'] = async (url, credentials, mode) => {
  const o = await observeStates(url, credentials, mode);
  const hash = sha256(JSON.stringify({ e: o.elements, s: o.pageSignals }));
  if (hash !== OBSERVATION_HASH) throw new Error(`the page observation is not the registered one (${hash})`);
  return o;
};

async function check(): Promise<void> {
  const o = await observeStates(URL_, null, 'states');
  console.log(JSON.stringify(o, null, 1));
  console.log(`observation hash ${sha256(JSON.stringify({ e: o.elements, s: o.pageSignals }))} (registered ${OBSERVATION_HASH})`);
}

function registration() {
  const files = [ADDENDUM, __filename, path.join(ROOT, 'src', 'llm', 'claude-cli-client.ts'), path.join(ROOT, 'src', 'rq3', 'observe-states.ts'), path.join(ROOT, 'src', 'observer', 'dom-observer.ts')];
  const commit = git('log', '-1', '--format=%H', '--', ADDENDUM);
  if (!commit || git('status', '--porcelain', '--', ...files)) throw new Error('Refusing to generate: commit the v1.10 addendum and its code first.');
  // Exits with an error when a frozen file differs
  for (const tool of ['todomvc-freeze/check-todomvc-frozen.js', 'check-frozen.js']) execFileSync('node', [path.join(ROOT, '..', 'tools', tool)], { cwd: path.join(ROOT, '..') });
  return { addendum: 'docs/rq1-addendum-v1.10-todomvc.md', addendumSha256: sha256(fs.readFileSync(ADDENDUM, 'utf-8').replace(/\r\n/g, '\n')), addendumCommit: commit, head: git('rev-parse', 'HEAD') };
}

async function generateInto(out: string, createLlmClient: () => LLMClient, extra: string[] = []): Promise<void> {
  const args = parseGenerateArgs(['--spec-set', 'todomvc', '--repeats', '3', '--max-calls', '15', '--resume', '--out', out, '--runs-dir', path.join(out, '_generation-runs'), ...extra]);
  const summary = await runGenerate(args, {
    ...DEFAULT_GENERATE_DEPS,
    createLlmClient,
    observe,
    // The driver only checks that a key is set; this client reads none
    env: { GEMINI_API_KEY: 'not-used-by-the-claude-cli-client' },
  });
  console.log(`stoppedBy=${summary.stoppedBy} attempted=${summary.attempted.length}`);
}

async function generate(): Promise<void> {
  const reg = registration();
  fs.mkdirSync(OUT, { recursive: true });
  const cliVersion = execFileSync('claude', ['--version'], { encoding: 'utf-8' }).trim();
  fs.appendFileSync(path.join(OUT, '_sessions.jsonl'), JSON.stringify({ startedAt: new Date().toISOString(), ...reg, model: CLAUDE_CLI_MODEL, effort: CLAUDE_CLI_EFFORT, cliVersion }) + '\n');
  await generateInto(OUT, () => new ClaudeCliClient());
}

async function clean(out = OUT): Promise<void> {
  const { ScenarioLoader } = await import('../src/experiment/scenario-loader');
  const { runDefectMatrix } = await import('../src/defects/defect-runner');
  if (out === OUT && units(out).length !== 15) throw new Error(`${units(out).length} of 15 units generated; finish generate first`);
  const accepted = units(out).reduce((n, u) => n + u.verdicts.filter((v) => v.accepted).length, 0);
  const scenarios = accepted === 0 ? [] : ScenarioLoader.loadFromPath(path.join(out, SET), { recursive: true });
  if (scenarios.length !== accepted) throw new Error(`${accepted} accepted scenarios, ${scenarios.length} loaded`);
  // Empty defect list: the unmodified app only
  const records = await runDefectMatrix(scenarios, [], { configurations: ['baseline'], repeat: 3, runner: { timeoutMs: 3000, llmClient: null } });
  const rows = scenarios.map((s) => {
    const runs = records.filter((r) => r.scenarioId === s.id);
    return { scenarioId: s.id, name: s.testCase.name, verdicts: runs.map((r) => r.verdict), failureKinds: runs.map((r) => r.failureKind), valid: runs.length === 3 && runs.every((r) => r.verdict === 'PASS') };
  });
  const file = path.join(out, `_clean-run-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify({ repeats: 3, rows }, null, 2));
  console.log(`written ${file}`);
}

interface Unit { specId: string; repeat: string; verdicts: Array<{ scenarioId: string; accepted: boolean; validationFlags: string[] }> }
function units(out: string): Unit[] {
  const base = path.join(out, SET);
  return fs.readdirSync(base).filter((d) => !d.startsWith('_')).flatMap((specId) =>
    fs.readdirSync(path.join(base, specId)).filter((d) => /^r\d+$/.test(d)).map((repeat) => ({ specId, repeat, verdicts: readJson(path.join(base, specId, repeat, '_run.meta.json')).verdicts ?? [] })));
}

/** Metrics of addendum v1.5 section 4, plus why scenarios were rejected or invalid */
function summary(out = OUT): void {
  const all = units(out);
  // The first complete clean run is the official one
  const cleanFile = fs.readdirSync(out).filter((f) => f.startsWith('_clean-run-')).sort()[0];
  if (!cleanFile) throw new Error('no clean run yet');
  const rows = new Map<string, { valid: boolean; failureKinds: Array<string | null> }>(readJson(path.join(out, cleanFile)).rows.map((r: { scenarioId: string }) => [r.scenarioId, r]));
  const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : '-');
  const line = (name: string, us: Unit[]) => {
    const v = us.flatMap((u) => u.verdicts);
    const acc = v.filter((x) => x.accepted);
    for (const a of acc) if (!rows.has(a.scenarioId)) throw new Error(`${a.scenarioId} is missing from the clean run`);
    const ok = acc.filter((x) => rows.get(x.scenarioId)!.valid);
    const checked = ok.filter((x) => !x.validationFlags.some((f) => f === 'outcome_unobservable' || f === 'weak_oracle'));
    console.log(`${name.padEnd(24)} units ${us.length}  generated ${v.length}  accepted ${acc.length} (${pct(acc.length, v.length)})  valid ${ok.length} (${pct(ok.length, acc.length)}; of generated ${pct(ok.length, v.length)})  valid+observable ${checked.length} (${pct(checked.length, acc.length)}; of generated ${pct(checked.length, v.length)})`);
  };
  console.log(`folder: ${out}\nclean run: ${cleanFile}`);
  for (const s of [...new Set(all.map((u) => u.specId))]) line(s, all.filter((u) => u.specId === s));
  for (const [name, us] of [['ALL 5 SPECS', all], ['3 SUPPORTED SPECS', all.filter((u) => SUPPORTED.includes(u.specId))]] as const) {
    line(name, us);
    for (const r of ['r1', 'r2', 'r3']) line(`  generation ${r}`, us.filter((u) => u.repeat === r));
  }
  const flags: Record<string, number> = {};
  for (const v of all.flatMap((u) => u.verdicts).filter((x) => !x.accepted)) for (const f of new Set(v.validationFlags.map((x) => x.replace(/_\d+$/, '')))) flags[f] = (flags[f] ?? 0) + 1;
  console.log('flags of rejected scenarios:', JSON.stringify(flags));
  const kinds: Record<string, number> = {};
  for (const r of rows.values()) if (!r.valid) { const k = [...new Set(r.failureKinds.map((x) => x ?? 'pass'))].join('/'); kinds[k] = (kinds[k] ?? 0) + 1; }
  console.log('invalid accepted scenarios by failing part:', JSON.stringify(kinds));
  // Selectors the model used without having observed them (it may know this public app)
  const seen = (t: string) => !t || t === 'h1' || t.includes('What needs to be done?') || /^(textbox|input|input\[type="?text"?\])$/.test(t);
  let unseen = 0;
  for (const u of all) for (const v of u.verdicts) {
    if (!v.accepted || !rows.get(v.scenarioId)?.valid) continue;
    const { testCase } = readJson(path.join(out, SET, u.specId, u.repeat, `${v.scenarioId}.json`));
    if (testCase.assertions.some((x: { type: string; target?: string }) => x.type.startsWith('element_') && !seen((x.target ?? '').trim()))) unseen++;
  }
  console.log('valid scenarios that check a selector outside the observation:', unseen);
}

/** FAKE provider: hand-written answers that only test the path; never a result */
class FakeLlm implements LLMClient {
  getEffectiveModel = () => 'fake-model';
  async complete(): Promise<LLMResponse> {
    const box = 'input[placeholder="What needs to be done?"]';
    const add = (target: string, value: string) => [
      { order: 1, action: { type: 'fill', target_description: target, value }, targetDescription: target },
      { order: 2, action: { type: 'press', target_description: target, value: 'Enter' }, targetDescription: target },
    ];
    const click = (target: string) => ({ order: 3, action: { type: 'click', target_description: target }, targetDescription: target });
    const sc = (name: string, steps: unknown[], assertions: unknown[], category = 'positive') => ({ name, description: 'FAKE', category, isPositive: category === 'positive', preconditions: [], steps, assertions, oracle_confidence: 'high', validationFlags: [] });
    const count = { type: 'element_text', target: '.todo-count', expected: '1 item left' };
    const scenarios = [
      sc('A placeholder selector, count', add(box, 'Mua sữa'), [count]),
      sc('B accessible name, count', add('What needs to be done?', 'Mua sữa'), [count]),
      sc('C no_error only', add(box, 'Viết báo cáo'), [{ type: 'no_error' }]),
      sc('D clicks the unseen .toggle', [...add(box, 'Mua sữa'), click('.toggle')], [{ type: 'element_text', target: '.todo-count', expected: '0 items left' }]),
      sc('E clicks the unseen Active link', [...add(box, 'Mua sữa'), click('Active')], [{ type: 'url_contains', expected: '#/active' }]),
      sc('F spaces only', add(box, '   '), [{ type: 'element_visible', target: 'h1' }], 'boundary'),
      sc('G text of the list', add(box, 'Mua sữa'), [{ type: 'element_text', target: '.todo-list', expected: 'Mua sữa' }]),
    ];
    return { content: JSON.stringify({ scenarios }), model: 'fake-model', requestedModel: 'fake-model', servedModelVersion: 'fake-model', usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } } as LLMResponse;
  }
}

async function selftest(): Promise<void> {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'rq1-todo-FAKE-'));
  await generateInto(out, () => new FakeLlm(), ['--only', 'add-complete', '--repeats', '1']);
  await clean(out);
  const file = fs.readdirSync(out).find((f) => f.startsWith('_clean-run-'))!;
  const rows = readJson(path.join(out, file)).rows as Array<{ scenarioId: string; valid: boolean; verdicts: string[]; failureKinds: string[] }>;
  for (const v of readJson(path.join(out, SET, 'add-complete', 'r1', '_run.meta.json')).verdicts) {
    const r = rows.find((x) => x.scenarioId === v.scenarioId);
    console.log(`FAKE ${v.name} | accepted ${v.accepted} runnable ${v.runnable} | ${r ? `${r.verdicts} ${r.failureKinds}` : 'not run'} | ${v.validationFlags.join(', ')}`);
  }
  summary(out);
  fs.rmSync(out, { recursive: true, force: true });
}

const commands: Record<string, () => Promise<void> | void> = { check, selftest, generate, clean: () => clean(), summary: () => summary() };
const run = commands[process.argv[2] ?? ''];
if (!run) {
  console.error('usage: rq1-todomvc.ts check | selftest | generate | clean | summary');
  process.exit(2);
}
serve().then(run).then(() => process.exit(0), (err) => { console.error(String(err?.message ?? err)); process.exit(1); });
