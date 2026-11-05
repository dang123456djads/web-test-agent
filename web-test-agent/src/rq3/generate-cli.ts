import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { PROJECT_ROOT } from '../experiment/project-paths';
import { PROMPT_VERSION, RequirementTestGenerator } from '../generator/requirement-generator';
import { GeminiClient } from '../llm/gemini-client';
import { TrackingLlmClient } from '../llm/tracking-client';
import { LLMClient, LLMError, LLMRequest, LLMResponse, RateLimitError } from '../llm/types';
import { BudgetedLlmClient, BudgetExceededError } from '../safety/budgeted-llm-client';
import { SafetyGuard } from '../safety/safety-guard';
import { assertAuthorship, expectedOutcomesText, LoadedSpec, loadSpecs, maybeCredentials, SPECS_ROOT } from './specs';
import { ObservedPage, ObserveMode, observeStates } from './observe-states';

// ============================================================
// RQ3 generation driver – web-test-agent / src/rq3/generate-cli.ts
// For every frozen spec × N repeats, calls the EXISTING requirement
// generator (prompt v1.4, current validator) once and stores:
//   experiments/generated-rq3-v1.3/<specVersion>/<specId>/r<repeat>/
//     <scenarioId>.json + <scenarioId>.meta.json   accepted scenarios (generator format)
//     _run.meta.json                               everything about the call
//   experiments/generated-rq3-v1.3/<specVersion>/_runs.jsonl   one line per attempt
// (experiments/generated-rq3/ holds the aborted plan v1.2 smoke attempt and
// is never written again; see plan amendment A12.)
//   data/generation-runs/<ts>_<promptVersion>_<label>.json  durable run record
//
//   npm run rq3:generate -- --dry-run                      plan only, calls nothing
//   npm run rq3:generate -- --repeats 3 --max-calls 20     live (needs GEMINI_API_KEY)
//   npm run rq3:generate -- --resume                       skip completed spec/repeats
//   npm run rq3:generate -- --spec-set vague|both          other spec sets (default: detailed)
//   npm run rq3:generate -- --spec-set detailed,vague,independent   any list of sets; "all" = every folder
//   npm run rq3:generate -- --order set-first              old order (default repeat-first: r1 of every
//                                                          set, then r2, … so an interrupted run stays balanced)
//
// Safeguards: --max-calls is a hard budget on LLM calls (checked before
// every call, enforced again by BudgetedLlmClient); HTTP 429 / quota ends
// the run and the attempt is recorded as "invalid_quota", never as a
// generation failure; an answer cut off at the output token limit
// (finishReason MAX_TOKENS) ends the run as "invalid_truncated", never as a
// generation failure; a unit folder appears only when its call finished.
// ============================================================

/** Generator settings of plan v1.3 (amendment A12), recorded in every run meta */
export const RQ3_GENERATOR_CONFIG_VERSION = 'rq3-gen-v1.3';
/** Output budget of one call, thinking included; 4096 truncated the v1.2 smoke call */
export const RQ3_MAX_OUTPUT_TOKENS = 32768;

export const DEFAULT_OUT_ROOT = path.join(PROJECT_ROOT, 'experiments', 'generated-rq3-v1.3');
export const DEFAULT_RUNS_DIR = path.join(PROJECT_ROOT, 'data', 'generation-runs');
/** GeminiClient retries 429 / 503 twice: one logical call can cost up to 3 HTTP requests */
export const HTTP_ATTEMPTS_PER_CALL = 3;

/** Short names of the spec sets; any other name is a folder under experiments/specs/ */
export const SPEC_SET_ALIASES: Readonly<Record<string, string>> = {
  detailed: 'demo-site',
  vague: 'demo-site-vague',
  independent: 'demo-site-independent',
};

/** Sets whose files must carry authorship fields */
const AUTHORED_SETS = new Set(['independent', 'demo-site-independent']);

export type RunOrder = 'repeat-first' | 'set-first';

export interface SpecSetRef {
  name: string;
  dir: string;
}

export interface GenerateArgs {
  /** Comma-separated spec sets (default "detailed": the RQ3 pilot behaviour); "both" = detailed,vague; "all" = every folder */
  specSet: string;
  /** Folder overrides per set name (--specs: detailed, --vague-specs: vague, --independent-specs: independent) */
  specDirs: Record<string, string>;
  /** Root of the spec set folders (for "all" and plain folder names) */
  specsRoot: string;
  /** repeat-first: repeat 1 of every set, then repeat 2, …; set-first: all repeats of one set, then the next */
  order: RunOrder;
  repeats: number;
  maxCalls: number;
  dryRun: boolean;
  resume: boolean;
  only?: string[];
  outRoot: string;
  runsDir: string;
  planFile?: string;
  observe: ObserveMode;
}

export function parseGenerateArgs(argv: string[]): GenerateArgs {
  const args: GenerateArgs = {
    specSet: 'detailed',
    specDirs: {},
    specsRoot: SPECS_ROOT,
    order: 'repeat-first',
    repeats: 3,
    maxCalls: 20,
    dryRun: false,
    resume: false,
    outRoot: DEFAULT_OUT_ROOT,
    runsDir: DEFAULT_RUNS_DIR,
    observe: 'states',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${a}`);
      return argv[++i];
    };
    const positiveInt = (v: string, name: string) => {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a positive integer, got "${v}"`);
      return n;
    };
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--resume') args.resume = true;
    else if (a === '--repeats') args.repeats = positiveInt(next(), '--repeats');
    else if (a === '--max-calls') args.maxCalls = positiveInt(next(), '--max-calls');
    else if (a === '--specs') args.specDirs.detailed = path.resolve(next());
    else if (a === '--vague-specs') args.specDirs.vague = path.resolve(next());
    else if (a === '--independent-specs') args.specDirs.independent = path.resolve(next());
    else if (a === '--specs-root') args.specsRoot = path.resolve(next());
    else if (a === '--spec-set') {
      const v = next();
      const names = v.split(',').map((x) => x.trim()).filter(Boolean);
      const bad = names.filter((n) => !/^[a-z0-9][a-z0-9-]*$/.test(n));
      if (names.length === 0 || bad.length > 0) {
        throw new Error(`--spec-set takes detailed | vague | independent | both | all or folder names under experiments/specs (comma-separated), got "${v}"`);
      }
      args.specSet = names.join(',');
    } else if (a === '--order') {
      const v = next();
      if (v !== 'repeat-first' && v !== 'set-first') throw new Error(`--order must be repeat-first | set-first, got "${v}"`);
      args.order = v;
    }
    else if (a === '--only') args.only = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--out') args.outRoot = path.resolve(next());
    else if (a === '--runs-dir') args.runsDir = path.resolve(next());
    else if (a === '--plan-file') args.planFile = path.resolve(next());
    else if (a === '--observe') {
      const v = next();
      if (v !== 'states' && v !== 'initial') throw new Error(`--observe must be states | initial, got "${v}"`);
      args.observe = v;
    } else throw new Error(`Unknown argument: ${a}`);
  }
  return args;
}

// ─── Plan ──────────────────────────────────────────────────────

export interface PlanUnit {
  specSet: string;
  specId: string;
  specVersion: string;
  specHash: string;
  repeat: number;
  unitDir: string;
  done: boolean;
}

export interface GenerationPlan {
  /** Set name, or the comma-separated names of a combined plan */
  specSet: string;
  /** Folder of the set (combined plans: the folders joined with ", ") */
  specDir: string;
  specVersion: string;
  specs: Array<{ id: string; file: string; hash: string }>;
  repeats: number;
  units: PlanUnit[];
  todo: PlanUnit[];
  /** One generator call = one LLM request */
  expectedCalls: number;
  /** Including GeminiClient retries on 429 / 503 */
  worstCaseHttpRequests: number;
  maxCalls: number;
  /** Units that fit in --max-calls; the run stops after them */
  runnableUnits: number;
}

const RUN_META = '_run.meta.json';
const RUNS_LOG = '_runs.jsonl';

export function unitDirOf(outRoot: string, specVersion: string, specId: string, repeat: number): string {
  return path.join(outRoot, specVersion, specId, `r${repeat}`);
}

/** A unit is done when its folder holds a finished _run.meta.json (completed or a generator error) */
export function isUnitDone(unitDir: string): boolean {
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(unitDir, RUN_META), 'utf-8'));
    return meta.status === 'completed' || meta.status === 'generation_error';
  } catch {
    return false;
  }
}

/** Folder → set name, so "all" reports detailed / vague / independent instead of folder names */
function nameOfFolder(folder: string): string {
  return Object.entries(SPEC_SET_ALIASES).find(([, f]) => f === folder)?.[0] ?? folder;
}

/** The spec sets a --spec-set value selects, in the given order, without duplicates */
export function resolveSpecSets(choice: string, overrides: Record<string, string> = {}, specsRoot: string = SPECS_ROOT): SpecSetRef[] {
  const names: string[] = [];
  for (const token of choice.split(',').map((x) => x.trim()).filter(Boolean)) {
    if (token === 'both') names.push('detailed', 'vague');
    else if (token === 'all') {
      const folders = fs.existsSync(specsRoot)
        ? fs
            .readdirSync(specsRoot, { withFileTypes: true })
            .filter((d) => d.isDirectory() && fs.readdirSync(path.join(specsRoot, d.name)).some((f) => f.endsWith('.json')))
            .map((d) => d.name)
            .sort()
        : [];
      names.push(...folders.map(nameOfFolder));
    } else names.push(token);
  }
  return [...new Set(names)].map((name) => ({ name, dir: overrides[name] ?? path.join(specsRoot, SPEC_SET_ALIASES[name] ?? name) }));
}

/** Load one set; the independent set must exist and carry authorship fields in every file */
export function loadSpecSet(ref: SpecSetRef): LoadedSpec[] {
  const shown = path.relative(PROJECT_ROOT, ref.dir).replace(/\\/g, '/') || ref.dir;
  const authored = AUTHORED_SETS.has(ref.name) || AUTHORED_SETS.has(path.basename(ref.dir));
  if (!fs.existsSync(ref.dir) || !fs.statSync(ref.dir).isDirectory()) {
    throw new Error(
      `Spec set "${ref.name}" not found: ${shown}/ does not exist.` +
        (authored ? ' The independent set is written by a person who has not seen the defect catalog, from experiments/specs/INDEPENDENT-SPEC-TEMPLATE.md.' : '')
    );
  }
  const loaded = loadSpecs(ref.dir);
  if (loaded.length === 0) throw new Error(`Spec set "${ref.name}" has no spec files in ${shown}/`);
  if (authored) for (const s of loaded) assertAuthorship(s.spec, s.file);
  return loaded;
}

export function buildPlan(args: GenerateArgs, loaded: LoadedSpec[], specSet: string = 'detailed', specDir: string = ''): GenerationPlan {
  const specs = args.only ? loaded.filter((s) => args.only!.includes(s.spec.id)) : loaded;
  if (args.only) {
    const unknown = args.only.filter((id) => !loaded.some((s) => s.spec.id === id));
    if (unknown.length > 0) throw new Error(`Unknown spec id(s): ${unknown.join(', ')}`);
  }
  const units: PlanUnit[] = [];
  for (let repeat = 1; repeat <= args.repeats; repeat++) {
    for (const s of specs) {
      const unitDir = unitDirOf(args.outRoot, s.spec.specVersion, s.spec.id, repeat);
      units.push({
        specSet,
        specId: s.spec.id,
        specVersion: s.spec.specVersion,
        specHash: s.hash,
        repeat,
        unitDir,
        done: args.resume && isUnitDone(unitDir),
      });
    }
  }
  const todo = units.filter((u) => !u.done);
  return {
    specSet,
    specDir,
    specVersion: specs[0]?.spec.specVersion ?? 'none',
    specs: specs.map((s) => ({ id: s.spec.id, file: path.relative(PROJECT_ROOT, s.file).replace(/\\/g, '/'), hash: s.hash })),
    repeats: args.repeats,
    units,
    todo,
    expectedCalls: todo.length,
    worstCaseHttpRequests: todo.length * HTTP_ATTEMPTS_PER_CALL,
    maxCalls: args.maxCalls,
    runnableUnits: Math.min(todo.length, args.maxCalls),
  };
}

/**
 * All sets as one plan; the budget applies to the whole run. repeat-first runs repeat 1 of
 * every spec of every set, then repeat 2, …; set-first runs one set after the other.
 * Within a set the order is always repeat, then spec.
 */
export function combinePlans(plans: GenerationPlan[], maxCalls: number, order: RunOrder = 'repeat-first', label?: string): GenerationPlan {
  if (plans.length === 1) return plans[0];
  const ordered = (units: PlanUnit[][]) =>
    order === 'set-first'
      ? units.flat()
      : units
          .flatMap((us, setIndex) => us.map((u, i) => ({ u, setIndex, i })))
          .sort((a, b) => a.u.repeat - b.u.repeat || a.setIndex - b.setIndex || a.i - b.i)
          .map((x) => x.u);
  const todo = ordered(plans.map((p) => p.todo));
  return {
    specSet: label ?? plans.map((p) => p.specSet).join(','),
    specDir: plans.map((p) => p.specDir).join(', '),
    specVersion: plans.map((p) => p.specVersion).join(' + '),
    specs: plans.flatMap((p) => p.specs),
    repeats: plans[0]?.repeats ?? 0,
    units: ordered(plans.map((p) => p.units)),
    todo,
    expectedCalls: todo.length,
    worstCaseHttpRequests: todo.length * HTTP_ATTEMPTS_PER_CALL,
    maxCalls,
    runnableUnits: Math.min(todo.length, maxCalls),
  };
}

function describeSet(plan: GenerationPlan, args: GenerateArgs): string[] {
  const lines: string[] = [];
  lines.push(`  [${plan.specSet}] spec version ${plan.specVersion} (${path.relative(PROJECT_ROOT, plan.specDir).replace(/\\/g, '/')})`);
  for (const s of plan.specs) lines.push(`    ${s.id.padEnd(15)} ${s.file}  sha256 ${s.hash.slice(0, 16)}…`);
  lines.push(`    Units          : ${plan.units.length} (spec × ${plan.repeats} repeat(s))`);
  if (args.resume) lines.push(`    Resume         : ${plan.units.length - plan.todo.length} already completed, ${plan.todo.length} to do`);
  lines.push(`    To do          : ${plan.todo.map((u) => `${u.specId}/r${u.repeat}`).join(', ') || 'nothing'}`);
  lines.push(`    LLM calls      : ${plan.expectedCalls} expected (1 per unit)`);
  lines.push(`    Worst case     : ${plan.worstCaseHttpRequests} HTTP requests (each call retried up to ${HTTP_ATTEMPTS_PER_CALL - 1}× on 429/503)`);
  lines.push(`    Output         : ${path.relative(PROJECT_ROOT, path.join(args.outRoot, plan.specVersion)).replace(/\\/g, '/')}/<specId>/r<repeat>/`);
  return lines;
}

export function describePlan(plans: GenerationPlan[], args: GenerateArgs, authorship: Record<string, string> = {}): string {
  const total = combinePlans(plans, args.maxCalls, args.order, args.specSet);
  const lines: string[] = [];
  lines.push(`RQ3 generation plan (${args.dryRun ? 'DRY RUN: nothing is called or written' : 'live'})`);
  lines.push(`  Spec set(s)    : ${args.specSet}`);
  lines.push(`  Generator      : prompt ${PROMPT_VERSION}, current validator, observation "${args.observe}"`);
  for (const p of plans) {
    lines.push(...describeSet(p, args));
    if (authorship[p.specSet]) lines.push(`    Authorship     : ${authorship[p.specSet]}`);
  }
  if (plans.length > 1) {
    const first = total.todo.slice(0, 6).map((u) => `${u.specSet}/${u.specId}/r${u.repeat}`);
    lines.push(`  Order          : ${args.order}  ->  ${first.join(', ')}${total.todo.length > 6 ? ', …' : ''}`);
  }
  lines.push(`  Total          : ${total.units.length} unit(s), ${total.expectedCalls} LLM call(s) expected, ${total.worstCaseHttpRequests} HTTP requests worst case`);
  lines.push(
    `  Budget         : --max-calls ${total.maxCalls}` +
      (total.expectedCalls > total.maxCalls ? `  ->  WOULD STOP after ${total.runnableUnits} unit(s); continue later with --resume` : '  ->  fits')
  );
  lines.push(`  Run records    : ${path.relative(PROJECT_ROOT, args.runsDir).replace(/\\/g, '/')}/<ts>_${PROMPT_VERSION}_rq3_<set>_<specVersion>_<spec>_r<n>_<stamp>.json`);
  return lines.join('\n');
}

// ─── Run ───────────────────────────────────────────────────────

/** Remembers the last response so the served model version and usage are recorded */
class ResponseRecorder implements LLMClient {
  last: LLMResponse | null = null;
  constructor(private readonly inner: LLMClient) {}
  async complete(request: LLMRequest): Promise<LLMResponse> {
    this.last = null;
    this.last = await this.inner.complete(request);
    return this.last;
  }
  getEffectiveModel(): string {
    return this.inner.getEffectiveModel?.() ?? 'unknown-model';
  }
}

export interface GenerateDeps {
  /** The raw LLM; wrapped here in the project's tracking + budget layers */
  createLlmClient: () => LLMClient;
  observe: (url: string, credentials: { email: string; password: string } | null, mode: ObserveMode) => Promise<ObservedPage>;
  env: Record<string, string | undefined>;
  log: (line: string) => void;
}

export const DEFAULT_GENERATE_DEPS: GenerateDeps = {
  createLlmClient: () => new GeminiClient(),
  observe: observeStates,
  env: process.env,
  log: (line) => console.log(line),
};

export type UnitStatus = 'completed' | 'generation_error' | 'invalid_quota' | 'invalid_api' | 'invalid_truncated';

/** The model stopped at the output token limit, so the answer is incomplete */
export function isTruncatedResponse(response: LLMResponse | null | undefined): boolean {
  return /^max_tokens$/i.test(String(response?.stopReason ?? ''));
}

class TruncatedResponseError extends Error {
  constructor(response: LLMResponse) {
    super(
      `response cut off at the output token limit (finishReason ${response.stopReason}; output ${response.usage?.outputTokens ?? '?'} tokens, ` +
        `thinking ${response.usage?.thinkingTokens ?? '?'}, limit ${RQ3_MAX_OUTPUT_TOKENS})`
    );
  }
}

export interface GenerateSummary {
  /** All selected sets together */
  plan: GenerationPlan;
  /** One plan per spec set */
  plans: GenerationPlan[];
  attempted: Array<{ specSet: string; specId: string; repeat: number; status: UnitStatus; detail?: string }>;
  stoppedBy: 'finished' | 'budget' | 'quota' | 'api_error' | 'truncated' | 'dry_run';
  llmCalls: number;
}

function isQuotaError(err: unknown): boolean {
  if (err instanceof RateLimitError) return true;
  if (err instanceof LLMError && err.status === 429) return true;
  const msg = String((err as any)?.message ?? err).toLowerCase();
  return msg.includes('429') || msg.includes('quota') || msg.includes('rate limit');
}

function sha256(s: string): string {
  return createHash('sha256').update(s, 'utf-8').digest('hex');
}

/** Add the RQ3 identity (set, version, spec, repeat) to a JSON file written by the generator */
function tagJsonFile(file: string, rq3: object): void {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf-8'));
    fs.writeFileSync(file, JSON.stringify({ ...data, rq3 }, null, 2), 'utf-8');
  } catch {
    // not a generator file we can read: leave it as it is
  }
}

function findRunRecord(runsDir: string, label: string): string | null {
  try {
    const f = fs.readdirSync(runsDir).find((n) => n.endsWith(`_${label}.json`));
    return f ? path.join(runsDir, f) : null;
  } catch {
    return null;
  }
}

export async function runGenerate(args: GenerateArgs, deps: GenerateDeps = DEFAULT_GENERATE_DEPS): Promise<GenerateSummary> {
  const sets = resolveSpecSets(args.specSet, args.specDirs, args.specsRoot).map((ref) => ({ ...ref, loaded: loadSpecSet(ref) }));
  const plans = sets.map((s) => buildPlan(args, s.loaded, s.name, s.dir));
  const plan = combinePlans(plans, args.maxCalls, args.order, args.specSet);
  const authorshipLines: Record<string, string> = {};
  for (const s of sets) {
    const authors = [...new Set(s.loaded.map((l) => l.spec.authorship).filter(Boolean).map((a) => `${a!.author}, ${a!.date}, has seen the defect catalog: ${a!.hasSeenDefectCatalog ? 'YES' : 'no'}`))];
    if (authors.length > 0) authorshipLines[s.name] = authors.join(' | ');
  }
  deps.log(describePlan(plans, args, authorshipLines));

  if (args.dryRun) {
    if (args.planFile) {
      fs.mkdirSync(path.dirname(args.planFile), { recursive: true });
      fs.writeFileSync(args.planFile, JSON.stringify({ ...plan, plans, generatedAt: new Date().toISOString() }, null, 2));
      deps.log(`Plan written to ${args.planFile}`);
    }
    return { plan, plans, attempted: [], stoppedBy: 'dry_run', llmCalls: 0 };
  }

  const key = deps.env['GEMINI_API_KEY'];
  if (!key || key.trim() === '') {
    throw new Error('GEMINI_API_KEY is empty: refusing to run RQ3 generation. Set it, or use --dry-run to see the plan.');
  }

  const guard = new SafetyGuard({ maxLlmCalls: args.maxCalls, maxDurationMs: 12 * 60 * 60_000 });
  const recorder = new ResponseRecorder(deps.createLlmClient());
  const tracker = new TrackingLlmClient(recorder);
  const llm = new BudgetedLlmClient(tracker, guard);
  const requestedModel = llm.getEffectiveModel();
  const systemPromptHash = sha256(RequirementTestGenerator.getSystemPrompt());

  // One run log per spec version, next to its unit folders
  const logLine = (entry: { specVersion: string } & Record<string, unknown>) => {
    const logDir = path.join(args.outRoot, entry.specVersion);
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, RUNS_LOG), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
  };

  // The page is the same for every spec, so it is observed once per start URL
  const observations = new Map<string, ObservedPage>();
  const attempted: GenerateSummary['attempted'] = [];
  let stoppedBy: GenerateSummary['stoppedBy'] = 'finished';

  for (const unit of plan.todo) {
    const used = guard.report().usage.llmCalls;
    if (used + 1 > args.maxCalls) {
      stoppedBy = 'budget';
      deps.log(`STOP: --max-calls ${args.maxCalls} reached after ${used} call(s); ${plan.todo.length - attempted.length} unit(s) left, continue with --resume`);
      break;
    }
    const { spec, file: specFile } = sets.find((s) => s.name === unit.specSet)!.loaded.find((s) => s.spec.id === unit.specId)!;
    const credentials = maybeCredentials(spec.testData);
    const obsKey = `${spec.startUrl}|${credentials?.email ?? ''}|${args.observe}`;
    if (!observations.has(obsKey)) observations.set(obsKey, await deps.observe(spec.startUrl, credentials, args.observe));
    const observed = observations.get(obsKey)!;

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const label = `rq3_${unit.specSet}_${unit.specVersion}_${unit.specId}_r${unit.repeat}_${stamp}`;
    const partial = `${unit.unitDir}.partial`;
    fs.rmSync(partial, { recursive: true, force: true });
    tracker.take();
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    deps.log(`→ [${unit.specSet}] ${unit.specId}/r${unit.repeat} (call ${used + 1}/${args.maxCalls})`);

    const base = {
      specSet: unit.specSet,
      specVersion: unit.specVersion,
      specId: unit.specId,
      repeat: unit.repeat,
      specFile: path.relative(PROJECT_ROOT, specFile).replace(/\\/g, '/'),
      specHash: unit.specHash,
      authorship: spec.authorship ?? null,
      promptVersion: PROMPT_VERSION,
      systemPromptHash,
      requestedModel,
      generatorConfig: { version: RQ3_GENERATOR_CONFIG_VERSION, maxOutputTokens: RQ3_MAX_OUTPUT_TOKENS },
      observation: {
        mode: args.observe,
        states: observed.states,
        elementCount: observed.elements.length,
        signalCount: observed.pageSignals.length,
        hash: sha256(JSON.stringify({ e: observed.elements, s: observed.pageSignals })),
      },
      label,
      startedAt,
    };

    try {
      const result = await new RequirementTestGenerator(llm).generateFromRequirement(
        spec.startUrl,
        observed.title,
        spec.requirement,
        observed.elements,
        observed.pageSignals,
        spec.testData,
        expectedOutcomesText(spec),
        { outputDir: partial, saveScenarios: true, label, runsDir: args.runsDir, maxTokens: RQ3_MAX_OUTPUT_TOKENS }
      );
      const response = recorder.last;
      // An answer cut off at the token limit is never a result, even if it happened to parse
      if (response && isTruncatedResponse(response)) throw new TruncatedResponseError(response);
      const meta = {
        ...base,
        status: 'completed' as UnitStatus,
        generatedAt: new Date().toISOString(),
        servedModelVersion: response?.servedModelVersion ?? null,
        responseModel: response?.model ?? null,
        tokenUsage: {
          inputTokens: result.metrics.inputTokens,
          outputTokens: result.metrics.outputTokens,
          thinkingTokens: result.metrics.thinkingTokens,
          totalTokens: result.metrics.totalTokens,
        },
        latencyMs: result.metrics.latencyMs,
        wallMs: Date.now() - t0,
        llmCalls: tracker.take().calls,
        metrics: result.metrics,
        verdicts: result.scenarios.map((s) => ({
          scenarioId: s.verdict.scenarioId,
          name: s.scenario.testCase?.name ?? null,
          accepted: s.verdict.accepted,
          runnable: s.verdict.runnable,
          zodValid: s.verdict.zodValid,
          oracleConfidence: s.verdict.oracleConfidence,
          groundedStepRatio: s.verdict.groundedStepRatio,
          validationFlags: s.verdict.validationFlags,
        })),
        runRecordFile: findRunRecord(args.runsDir, label),
        runRecordError: result.runRecordError ?? null,
      };
      // Every file of the unit names its spec set and version: sidecars and the durable run record
      const identity = {
        specSet: unit.specSet,
        specVersion: unit.specVersion,
        specId: unit.specId,
        repeat: unit.repeat,
        specHash: unit.specHash,
        authorship: spec.authorship ?? null,
      };
      fs.mkdirSync(partial, { recursive: true });
      for (const f of fs.readdirSync(partial)) if (f.endsWith('.meta.json')) tagJsonFile(path.join(partial, f), identity);
      if (meta.runRecordFile) tagJsonFile(meta.runRecordFile, identity);
      fs.writeFileSync(path.join(partial, RUN_META), JSON.stringify(meta, null, 2));
      fs.rmSync(unit.unitDir, { recursive: true, force: true }); // only an unfinished earlier attempt can be here
      fs.mkdirSync(path.dirname(unit.unitDir), { recursive: true });
      fs.renameSync(partial, unit.unitDir);
      attempted.push({ specSet: unit.specSet, specId: unit.specId, repeat: unit.repeat, status: 'completed' });
      logLine({ ...base, status: 'completed', accepted: meta.verdicts.filter((v) => v.accepted).length, generated: meta.verdicts.length });
      deps.log(`  completed: ${meta.verdicts.length} generated, ${meta.verdicts.filter((v) => v.accepted).length} accepted`);
    } catch (err) {
      fs.rmSync(partial, { recursive: true, force: true });
      const message = String((err as any)?.message ?? err);
      const stats = tracker.take();
      if (err instanceof BudgetExceededError) {
        stoppedBy = 'budget';
        logLine({ ...base, status: 'not_run', reason: 'budget', error: message });
        deps.log(`STOP: ${message}`);
        break;
      }
      if (stats.rateLimited || isQuotaError(err)) {
        // Throttled: the attempt says nothing about the generator, so it is not a result
        stoppedBy = 'quota';
        attempted.push({ specSet: unit.specSet, specId: unit.specId, repeat: unit.repeat, status: 'invalid_quota', detail: message });
        logLine({ ...base, status: 'invalid_quota', error: message, runRecordFile: findRunRecord(args.runsDir, label) });
        deps.log(`STOP: HTTP 429 / quota on [${unit.specSet}] ${unit.specId}/r${unit.repeat}; recorded as invalid_quota (not a generation failure). Continue later with --resume.`);
        break;
      }
      if (err instanceof TruncatedResponseError || isTruncatedResponse(recorder.last)) {
        // The token limit cut the answer: says nothing about the generator, so it is not a result
        stoppedBy = 'truncated';
        const detail = err instanceof TruncatedResponseError ? message : `${new TruncatedResponseError(recorder.last as LLMResponse).message}; ${message}`;
        const truncatedRecord = findRunRecord(args.runsDir, label);
        if (truncatedRecord) {
          tagJsonFile(truncatedRecord, {
            specSet: unit.specSet,
            specVersion: unit.specVersion,
            specId: unit.specId,
            repeat: unit.repeat,
            specHash: unit.specHash,
            authorship: spec.authorship ?? null,
            invalid: 'invalid_truncated',
          });
        }
        attempted.push({ specSet: unit.specSet, specId: unit.specId, repeat: unit.repeat, status: 'invalid_truncated', detail });
        logLine({ ...base, status: 'invalid_truncated', error: detail, runRecordFile: truncatedRecord });
        deps.log(
          `STOP: answer cut off at the output token limit on [${unit.specSet}] ${unit.specId}/r${unit.repeat}; recorded as invalid_truncated ` +
            `(not a generation failure). A --resume at the same limit will likely be cut off again; raising the limit is a new plan version.`
        );
        break;
      }
      if (err instanceof LLMError) {
        stoppedBy = 'api_error';
        attempted.push({ specSet: unit.specSet, specId: unit.specId, repeat: unit.repeat, status: 'invalid_api', detail: message });
        logLine({ ...base, status: 'invalid_api', error: message, runRecordFile: findRunRecord(args.runsDir, label) });
        deps.log(`STOP: LLM API error on ${unit.specId}/r${unit.repeat}: ${message}`);
        break;
      }
      // The generator ran but its output was unusable (e.g. invalid JSON): a real result
      const errorRecord = findRunRecord(args.runsDir, label);
      if (errorRecord) {
        tagJsonFile(errorRecord, {
          specSet: unit.specSet,
          specVersion: unit.specVersion,
          specId: unit.specId,
          repeat: unit.repeat,
          specHash: unit.specHash,
          authorship: spec.authorship ?? null,
        });
      }
      const meta = {
        ...base,
        status: 'generation_error' as UnitStatus,
        generatedAt: new Date().toISOString(),
        servedModelVersion: recorder.last?.servedModelVersion ?? null,
        responseModel: recorder.last?.model ?? null,
        error: message,
        wallMs: Date.now() - t0,
        llmCalls: stats.calls,
        runRecordFile: findRunRecord(args.runsDir, label),
      };
      fs.mkdirSync(unit.unitDir, { recursive: true });
      fs.writeFileSync(path.join(unit.unitDir, RUN_META), JSON.stringify(meta, null, 2));
      attempted.push({ specSet: unit.specSet, specId: unit.specId, repeat: unit.repeat, status: 'generation_error', detail: message });
      logLine({ ...base, status: 'generation_error', error: message });
      deps.log(`  generation_error: ${message}`);
    }
  }

  const llmCalls = guard.report().usage.llmCalls;
  deps.log(`Done: ${attempted.filter((a) => a.status === 'completed').length} completed, ${llmCalls} LLM call(s), stopped by ${stoppedBy}`);
  return { plan, plans, attempted, stoppedBy, llmCalls };
}

if (require.main === module) {
  let args: GenerateArgs;
  try {
    args = parseGenerateArgs(process.argv.slice(2));
  } catch (err) {
    console.error(String((err as any)?.message ?? err));
    process.exit(2);
  }
  // .env is read only for a live run; a dry run never needs the key
  if (!args.dryRun) require('dotenv').config();
  runGenerate(args)
    .then((s) => process.exit(s.stoppedBy === 'finished' || s.stoppedBy === 'dry_run' ? 0 : 3))
    .catch((err) => {
      console.error(`rq3:generate failed: ${String((err as any)?.message ?? err)}`);
      process.exit(1);
    });
}
