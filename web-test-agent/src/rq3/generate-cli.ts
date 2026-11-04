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
import { DEFAULT_SPEC_DIR, expectedOutcomesText, LoadedSpec, loadSpecs, validCredentials } from './specs';
import { ObservedPage, ObserveMode, observeStates } from './observe-states';

// ============================================================
// RQ3 generation driver – web-test-agent / src/rq3/generate-cli.ts
// For every frozen spec × N repeats, calls the EXISTING requirement
// generator (prompt v1.4, current validator) once and stores:
//   experiments/generated-rq3/<specVersion>/<specId>/r<repeat>/
//     <scenarioId>.json + <scenarioId>.meta.json   accepted scenarios (generator format)
//     _run.meta.json                               everything about the call
//   experiments/generated-rq3/<specVersion>/_runs.jsonl   one line per attempt
//   data/generation-runs/<ts>_<promptVersion>_<label>.json  durable run record
//
//   npm run rq3:generate -- --dry-run                      plan only, calls nothing
//   npm run rq3:generate -- --repeats 3 --max-calls 20     live (needs GEMINI_API_KEY)
//   npm run rq3:generate -- --resume                       skip completed spec/repeats
//
// Safeguards: --max-calls is a hard budget on LLM calls (checked before
// every call, enforced again by BudgetedLlmClient); HTTP 429 / quota ends
// the run and the attempt is recorded as "invalid_quota", never as a
// generation failure; a unit folder appears only when its call finished.
// ============================================================

export const DEFAULT_OUT_ROOT = path.join(PROJECT_ROOT, 'experiments', 'generated-rq3');
export const DEFAULT_RUNS_DIR = path.join(PROJECT_ROOT, 'data', 'generation-runs');
/** GeminiClient retries 429 / 503 twice: one logical call can cost up to 3 HTTP requests */
export const HTTP_ATTEMPTS_PER_CALL = 3;

export interface GenerateArgs {
  specsDir: string;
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
    specsDir: DEFAULT_SPEC_DIR,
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
    else if (a === '--specs') args.specsDir = path.resolve(next());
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
  specId: string;
  specVersion: string;
  specHash: string;
  repeat: number;
  unitDir: string;
  done: boolean;
}

export interface GenerationPlan {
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

export function buildPlan(args: GenerateArgs, loaded: LoadedSpec[]): GenerationPlan {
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

export function describePlan(plan: GenerationPlan, args: GenerateArgs): string {
  const lines: string[] = [];
  lines.push(`RQ3 generation plan (${args.dryRun ? 'DRY RUN: nothing is called or written' : 'live'})`);
  lines.push(`  Spec version   : ${plan.specVersion} (${path.relative(PROJECT_ROOT, args.specsDir).replace(/\\/g, '/')})`);
  for (const s of plan.specs) lines.push(`    ${s.id.padEnd(15)} ${s.file}  sha256 ${s.hash.slice(0, 16)}…`);
  lines.push(`  Generator      : prompt ${PROMPT_VERSION}, current validator, observation "${args.observe}"`);
  lines.push(`  Repeats        : ${plan.repeats}  ->  ${plan.units.length} unit(s) (spec × repeat)`);
  const done = plan.units.length - plan.todo.length;
  if (args.resume) lines.push(`  Resume         : ${done} already completed, ${plan.todo.length} to do`);
  lines.push(`  To do          : ${plan.todo.map((u) => `${u.specId}/r${u.repeat}`).join(', ') || 'nothing'}`);
  lines.push(`  LLM calls      : ${plan.expectedCalls} expected (1 per unit)`);
  lines.push(`  Worst case     : ${plan.worstCaseHttpRequests} HTTP requests (each call retried up to ${HTTP_ATTEMPTS_PER_CALL - 1}× on 429/503)`);
  lines.push(
    `  Budget         : --max-calls ${plan.maxCalls}` +
      (plan.expectedCalls > plan.maxCalls
        ? `  ->  WOULD STOP after ${plan.runnableUnits} unit(s); continue later with --resume`
        : '  ->  fits')
  );
  lines.push(`  Output         : ${path.relative(PROJECT_ROOT, path.join(args.outRoot, plan.specVersion)).replace(/\\/g, '/')}/<specId>/r<repeat>/`);
  lines.push(`  Run records    : ${path.relative(PROJECT_ROOT, args.runsDir).replace(/\\/g, '/')}/<ts>_${PROMPT_VERSION}_rq3_<spec>_r<n>_<stamp>.json`);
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

export type UnitStatus = 'completed' | 'generation_error' | 'invalid_quota' | 'invalid_api';

export interface GenerateSummary {
  plan: GenerationPlan;
  attempted: Array<{ specId: string; repeat: number; status: UnitStatus; detail?: string }>;
  stoppedBy: 'finished' | 'budget' | 'quota' | 'api_error' | 'dry_run';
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

function findRunRecord(runsDir: string, label: string): string | null {
  try {
    const f = fs.readdirSync(runsDir).find((n) => n.endsWith(`_${label}.json`));
    return f ? path.join(runsDir, f) : null;
  } catch {
    return null;
  }
}

export async function runGenerate(args: GenerateArgs, deps: GenerateDeps = DEFAULT_GENERATE_DEPS): Promise<GenerateSummary> {
  const loaded = loadSpecs(args.specsDir);
  const plan = buildPlan(args, loaded);
  deps.log(describePlan(plan, args));

  if (args.dryRun) {
    if (args.planFile) {
      fs.mkdirSync(path.dirname(args.planFile), { recursive: true });
      fs.writeFileSync(args.planFile, JSON.stringify({ ...plan, generatedAt: new Date().toISOString() }, null, 2));
      deps.log(`Plan written to ${args.planFile}`);
    }
    return { plan, attempted: [], stoppedBy: 'dry_run', llmCalls: 0 };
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

  const logDir = path.join(args.outRoot, plan.specVersion);
  fs.mkdirSync(logDir, { recursive: true });
  const logLine = (entry: object) =>
    fs.appendFileSync(path.join(logDir, RUNS_LOG), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');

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
    const { spec, file: specFile } = loaded.find((s) => s.spec.id === unit.specId)!;
    const credentials = (() => {
      try {
        return validCredentials(spec.testData);
      } catch {
        return null;
      }
    })();
    if (!observations.has(spec.id)) observations.set(spec.id, await deps.observe(spec.startUrl, credentials, args.observe));
    const observed = observations.get(spec.id)!;

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const label = `rq3_${unit.specVersion}_${unit.specId}_r${unit.repeat}_${stamp}`;
    const partial = `${unit.unitDir}.partial`;
    fs.rmSync(partial, { recursive: true, force: true });
    tracker.take();
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    deps.log(`→ ${unit.specId}/r${unit.repeat} (call ${used + 1}/${args.maxCalls})`);

    const base = {
      specVersion: unit.specVersion,
      specId: unit.specId,
      repeat: unit.repeat,
      specFile: path.relative(PROJECT_ROOT, specFile).replace(/\\/g, '/'),
      specHash: unit.specHash,
      promptVersion: PROMPT_VERSION,
      systemPromptHash,
      requestedModel,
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
        { outputDir: partial, saveScenarios: true, label, runsDir: args.runsDir }
      );
      const response = recorder.last;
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
      fs.mkdirSync(partial, { recursive: true });
      fs.writeFileSync(path.join(partial, RUN_META), JSON.stringify(meta, null, 2));
      fs.rmSync(unit.unitDir, { recursive: true, force: true }); // only an unfinished earlier attempt can be here
      fs.mkdirSync(path.dirname(unit.unitDir), { recursive: true });
      fs.renameSync(partial, unit.unitDir);
      attempted.push({ specId: unit.specId, repeat: unit.repeat, status: 'completed' });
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
        attempted.push({ specId: unit.specId, repeat: unit.repeat, status: 'invalid_quota', detail: message });
        logLine({ ...base, status: 'invalid_quota', error: message, runRecordFile: findRunRecord(args.runsDir, label) });
        deps.log(`STOP: HTTP 429 / quota on ${unit.specId}/r${unit.repeat}; recorded as invalid_quota (not a generation failure). Continue later with --resume.`);
        break;
      }
      if (err instanceof LLMError) {
        stoppedBy = 'api_error';
        attempted.push({ specId: unit.specId, repeat: unit.repeat, status: 'invalid_api', detail: message });
        logLine({ ...base, status: 'invalid_api', error: message, runRecordFile: findRunRecord(args.runsDir, label) });
        deps.log(`STOP: LLM API error on ${unit.specId}/r${unit.repeat}: ${message}`);
        break;
      }
      // The generator ran but its output was unusable (e.g. invalid JSON): a real result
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
      attempted.push({ specId: unit.specId, repeat: unit.repeat, status: 'generation_error', detail: message });
      logLine({ ...base, status: 'generation_error', error: message });
      deps.log(`  generation_error: ${message}`);
    }
  }

  const llmCalls = guard.report().usage.llmCalls;
  deps.log(`Done: ${attempted.filter((a) => a.status === 'completed').length} completed, ${llmCalls} LLM call(s), stopped by ${stoppedBy}`);
  return { plan, attempted, stoppedBy, llmCalls };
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
