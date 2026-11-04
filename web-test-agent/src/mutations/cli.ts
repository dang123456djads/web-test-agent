import * as path from 'path';
import { ScenarioLoader } from '../experiment/scenario-loader';
import { ExperimentRunner } from '../experiment/experiment-runner';
import { ExperimentConfiguration } from '../experiment/types';
import { MutationKind, MutationKindSchema, UI_MUTATIONS, getMutation } from './catalog';
import { computeMutationMetrics, MutationRunRecord, toMutationRecord } from './mutation-metrics';
import { writeMutationReport } from './mutation-report';
import {
  describeConstants,
  effectiveConstants,
  GROUNDING_OVERRIDE_FLAGS,
  GroundingConstants,
  GroundingOverrides,
  overridesFromEnv,
  parseConstant,
} from '../experiment/grounding-constants';
import { createDefaultLlmClient, describeLlmClient } from '../llm/default-client';
import { LlmQuotaExhaustedError, TrackingLlmClient } from '../llm/tracking-client';

// ============================================================
// UI Mutation CLI – web-test-agent / src/mutations/cli.ts
//
//   npm run mutations                                  # baseline, all 25 mutations
//   npm run mutations -- --config all --repeat 2       # 3 configurations (LLM fallback may call Gemini)
//   npm run mutations -- --kind text,decoy
//   npm run mutations -- --mutations btn_id_renamed,inputs_reordered
//   npm run mutations -- --list
//   npm run mutations -- --config all --no-llm          # deterministic grounding/healing only
//
// Sensitivity analysis only (defaults = the RQ2 official setting when none is given):
//   --threshold N  --ambiguity-gap N  --unique-bonus-grounding N  --unique-bonus-healing N  --match-weight N
//   or WTA_GROUNDING_THRESHOLD, WTA_AMBIGUITY_GAP, WTA_UNIQUE_BONUS_GROUNDING, WTA_UNIQUE_BONUS_HEALING,
//   WTA_WEIGHT_MATCH (flags win). The effective values are written into the report header.
// ============================================================

const CONFIGS: ExperimentConfiguration[] = ['baseline', 'grounding-only', 'full-agent'];

export interface MutationCliArgs {
  scenariosPath?: string;
  configs: ExperimentConfiguration[];
  mutationIds?: string[];
  kinds?: MutationKind[];
  repeat: number;
  timeoutMs: number;
  outputDir?: string;
  list: boolean;
  noLlm: boolean;
  /** Sensitivity analysis: constants set by flags (--threshold, --ambiguity-gap, …); WTA_* env vars fill the rest */
  groundingOverrides: GroundingOverrides;
}

/**
 * grounding-only / full-agent are only meaningful with their LLM fallback.
 * Refuse to run them silently without it; --no-llm opts in explicitly.
 */
export function resolveLlm(configs: ExperimentConfiguration[], noLlm: boolean) {
  const llmClient = noLlm ? null : createDefaultLlmClient();
  const llmModel = describeLlmClient(llmClient);
  if (!noLlm && !llmModel && configs.some((c) => c !== 'baseline')) {
    throw new Error(
      'grounding-only / full-agent need GEMINI_API_KEY (in .env) for their LLM fallback. ' +
        'Set it, or pass --no-llm to run them deterministically on purpose.'
    );
  }
  return { llmClient, llmModel };
}

export function parseMutationArgs(argv: string[]): MutationCliArgs {
  const args: MutationCliArgs = {
    configs: ['baseline'],
    repeat: 1,
    timeoutMs: 3000,
    list: false,
    noLlm: false,
    groundingOverrides: {},
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[++i];
    };
    if (arg === '--list') {
      args.list = true;
    } else if (arg === '--no-llm') {
      args.noLlm = true;
    } else if (arg === '--scenarios') {
      args.scenariosPath = next();
    } else if (arg === '--config') {
      const val = next();
      const parts = val === 'all' ? CONFIGS : val.split(',');
      for (const p of parts) {
        if (!CONFIGS.includes(p as ExperimentConfiguration)) {
          throw new Error(`Invalid --config value: ${p}. Must be ${CONFIGS.join(' | ')} | all`);
        }
      }
      args.configs = [...parts] as ExperimentConfiguration[];
    } else if (arg === '--mutations') {
      args.mutationIds = next().split(',').map((s) => s.trim()).filter(Boolean);
      const unknown = args.mutationIds.filter((id) => !getMutation(id));
      if (unknown.length > 0) throw new Error(`Unknown mutation id(s): ${unknown.join(', ')}`);
    } else if (arg === '--kind') {
      args.kinds = next().split(',').map((k) => MutationKindSchema.parse(k.trim()));
    } else if (arg === '--repeat') {
      args.repeat = Number.parseInt(next(), 10);
      if (!Number.isInteger(args.repeat) || args.repeat < 1) throw new Error('--repeat must be a positive integer');
    } else if (arg === '--timeout') {
      args.timeoutMs = Number.parseInt(next(), 10);
      if (!Number.isInteger(args.timeoutMs) || args.timeoutMs < 100) throw new Error('--timeout must be >= 100 (ms)');
    } else if (arg === '--output') {
      args.outputDir = next();
    } else if (arg in GROUNDING_OVERRIDE_FLAGS) {
      args.groundingOverrides[GROUNDING_OVERRIDE_FLAGS[arg]] = parseConstant(next(), arg);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

function printCatalog(): void {
  console.log(`\n${UI_MUTATIONS.length} UI mutations:\n`);
  for (const m of UI_MUTATIONS) {
    console.log(
      `  ${m.id.padEnd(27)} ${m.kind.padEnd(10)} ${m.breakage.padEnd(15)} ${m.difficulty.padEnd(7)} ${m.title}`
    );
  }
  console.log('');
}

export async function runMutationCli(rawArgs: string[] = process.argv.slice(2)) {
  const args = parseMutationArgs(rawArgs);
  if (args.list) {
    printCatalog();
    return null;
  }

  const { llmClient, llmModel } = resolveLlm(args.configs, args.noLlm);
  const scenariosPath = args.scenariosPath ?? path.resolve(process.cwd(), 'experiments/mutations/mutation-suite.json');
  const outputDir = args.outputDir ?? path.resolve(process.cwd(), 'reports/mutations');

  let selected = [...UI_MUTATIONS];
  if (args.mutationIds) selected = selected.filter((m) => args.mutationIds!.includes(m.id));
  if (args.kinds) selected = selected.filter((m) => args.kinds!.includes(m.kind));
  const selectedIds = new Set<string>(selected.map((m) => m.id));

  const all = ScenarioLoader.loadFromPath(scenariosPath);
  const foreign = all.filter((s) => !s.mutation || !getMutation(s.mutation));
  if (foreign.length > 0) {
    throw new Error(
      `Scenarios without a Phase 4 catalog mutation: ${foreign.map((s) => s.id).join(', ')}. ` +
        `Use "npm run experiment" for legacy M10 scenarios.`
    );
  }
  const scenarios = all.filter((s) => selectedIds.has(s.mutation!));

  const total = args.repeat * scenarios.length * args.configs.length;
  console.log(`\n============================================================`);
  console.log(`🧬 UI/DOM Mutation Matrix (Phase 4 / RQ2)`);
  console.log(`============================================================`);
  console.log(`Scenarios      : ${scenariosPath} (${scenarios.length})`);
  console.log(`Configurations : ${args.configs.join(', ')}`);
  console.log(`Repeats        : ${args.repeat}`);
  console.log(`Action timeout : ${args.timeoutMs}ms`);
  console.log(`Total runs     : ${total}`);
  console.log(`LLM fallback   : ${llmModel ?? 'disabled'}`);
  // Flags win over WTA_* variables; nothing set = the engines' own defaults
  const groundingOverrides: GroundingOverrides = { ...overridesFromEnv(process.env), ...args.groundingOverrides };
  console.log(`Constants      : ${describeConstants(groundingOverrides)}`);
  console.log('');

  const tracker = llmClient ? new TrackingLlmClient(llmClient) : null;
  const runner = new ExperimentRunner({ timeoutMs: args.timeoutMs, llmClient: tracker, groundingOverrides });
  const records: MutationRunRecord[] = [];
  for (let repeat = 1; repeat <= args.repeat; repeat++) {
    for (const scenario of scenarios) {
      // One configuration at a time so LLM usage is attributed to the right run
      for (const config of args.configs) {
        const [result] = await runner.runScenario(scenario, [config]);
        const llm = tracker?.take() ?? { calls: 0, errors: 0, rateLimited: false, lastError: null };
        if (llm.rateLimited) throw new LlmQuotaExhaustedError(llm.lastError ?? '', tracker!.totalCalls);
        const r = toMutationRecord(result, scenario.testCase.steps.length, repeat, llm);
        records.push(r);
        const tag = r.verdict === 'PASS' ? 'PASS' : `FAIL(${r.failureKind})`;
        const heal = r.healingAttempted ? ` heal=${r.healingStatus}/${r.healingStrategy ?? '-'}` : '';
        const llmTag = r.llmCalls > 0 ? ` llm=${r.llmCalls}${r.llmErrors > 0 ? ` (${r.llmErrors} error)` : ''}` : '';
        console.log(
          `[${String(records.length).padStart(String(total).length)}/${total}] r${repeat} ` +
            `${r.configuration.padEnd(14)} ${r.mutationId.padEnd(27)} ${tag}${heal}${llmTag}`
        );
      }
    }
  }

  const metrics = args.configs.map((c) => computeMutationMetrics(records, selected, c));
  const generatedAt = new Date().toISOString();
  const { jsonPath, mdPath } = writeMutationReport(
    {
      generatedAt,
      scenariosPath,
      repeat: args.repeat,
      llmModel,
      llmRequestedModel: llmModel,
      llmServedModels: tracker?.servedModels ?? [],
      groundingConstants: {
        effective: effectiveConstants(groundingOverrides),
        overridden: Object.keys(groundingOverrides) as Array<keyof GroundingConstants>,
      },
      catalog: selected,
      records,
      metrics,
    },
    outputDir
  );

  console.log(`\n============================================================`);
  for (const m of metrics) {
    console.log(
      `${m.configuration.padEnd(14)} recovery ${m.recovered}/${m.breakingCases} (${(m.recoveryRate * 100).toFixed(1)}%) · ` +
        `controls ${m.controls.passed}/${m.controls.total} · unsafe heals ${m.unsafeHeals} · flaky ${m.flakyCases} · ` +
        `LLM calls ${m.llmCalls} · LLM-error cases ${m.llmErrorCases}`
    );
  }
  console.log(`\n📄 JSON: ${jsonPath}`);
  console.log(`📄 MD  : ${mdPath}`);
  console.log(`============================================================\n`);

  return { records, metrics, jsonPath, mdPath };
}

if (require.main === module) {
  runMutationCli().catch((err) => {
    console.error('Mutation CLI failed:', err);
    process.exit(1);
  });
}
