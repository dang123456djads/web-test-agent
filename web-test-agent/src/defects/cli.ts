import * as path from 'path';
import { ScenarioLoader } from '../experiment/scenario-loader';
import { ExperimentConfiguration } from '../experiment/types';
import { DefectCategory, DefectCategorySchema, SEEDED_DEFECTS, selectDefects } from './catalog';
import { runDefectMatrix } from './defect-runner';
import { computeDefectMetrics } from './defect-metrics';
import { writeDefectReport } from './defect-report';
import { createDefaultLlmClient, describeLlmClient } from '../llm/default-client';
import { TrackingLlmClient } from '../llm/tracking-client';

// ============================================================
// Seeded Defect CLI – web-test-agent / src/defects/cli.ts
//
//   npm run defects                                   # reference suite, baseline, all defects
//   npm run defects -- --scenarios experiments/generated --config baseline
//   npm run defects -- --scenarios experiments/generated-rq3/demo-site-v1   # nested RQ3 layout
//   npm run defects -- --defects empty_accepted,logout_noop --repeat 2
//   npm run defects -- --category validation
//   npm run defects -- --list                         # print the catalog
// ============================================================

const CONFIGS: ExperimentConfiguration[] = ['baseline', 'grounding-only', 'full-agent'];

export interface DefectCliArgs {
  scenariosPath?: string;
  configs: ExperimentConfiguration[];
  defectIds?: string[];
  categories?: DefectCategory[];
  repeat: number;
  timeoutMs: number;
  outputDir?: string;
  list: boolean;
  noLlm: boolean;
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

export function parseDefectArgs(argv: string[]): DefectCliArgs {
  const args: DefectCliArgs = { configs: ['baseline'], repeat: 1, timeoutMs: 3000, list: false, noLlm: false };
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
      if (val === 'all') {
        args.configs = [...CONFIGS];
      } else {
        const parts = val.split(',');
        for (const p of parts) {
          if (!CONFIGS.includes(p as ExperimentConfiguration)) {
            throw new Error(`Invalid --config value: ${p}. Must be ${CONFIGS.join(' | ')} | all`);
          }
        }
        args.configs = parts as ExperimentConfiguration[];
      }
    } else if (arg === '--defects') {
      args.defectIds = next().split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg === '--category') {
      args.categories = next().split(',').map((c) => DefectCategorySchema.parse(c.trim()));
    } else if (arg === '--repeat') {
      args.repeat = Number.parseInt(next(), 10);
      if (!Number.isInteger(args.repeat) || args.repeat < 1) throw new Error('--repeat must be a positive integer');
    } else if (arg === '--timeout') {
      args.timeoutMs = Number.parseInt(next(), 10);
      if (!Number.isInteger(args.timeoutMs) || args.timeoutMs < 100) throw new Error('--timeout must be >= 100 (ms)');
    } else if (arg === '--output') {
      args.outputDir = next();
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

function printCatalog(): void {
  console.log(`\n${SEEDED_DEFECTS.length} seeded defects:\n`);
  for (const d of SEEDED_DEFECTS) {
    console.log(`  ${d.id.padEnd(28)} ${d.category.padEnd(11)} ${d.trigger.padEnd(15)} ${d.title}`);
  }
  console.log('');
}

/**
 * Scenarios for a defect run: a file, a flat folder (RQ3 pilot) or a nested
 * generation folder such as experiments/generated-rq3/<specVersion>.
 */
export function loadDefectScenarios(scenariosPath: string) {
  return ScenarioLoader.loadFromPath(scenariosPath, { recursive: true });
}

export async function runDefectCli(rawArgs: string[] = process.argv.slice(2)) {
  const args = parseDefectArgs(rawArgs);
  if (args.list) {
    printCatalog();
    return null;
  }

  const { llmClient, llmModel } = resolveLlm(args.configs, args.noLlm);
  const scenariosPath = args.scenariosPath ?? path.resolve(process.cwd(), 'experiments/defects/reference-suite.json');
  const outputDir = args.outputDir ?? path.resolve(process.cwd(), 'reports/defects');
  const defects = selectDefects(args.defectIds, args.categories);
  const scenarios = loadDefectScenarios(scenariosPath);
  const scenarioIds = scenarios.map((s) => s.id);

  const mutated = scenarios.filter((s) => s.mutation !== null);
  if (mutated.length > 0) {
    console.warn(
      `⚠️  ${mutated.length} scenario(s) also carry a UI mutation (${mutated.map((s) => s.id).join(', ')}); ` +
        `defect results for them mix RQ2 and RQ3 effects.`
    );
  }

  const total = args.repeat * scenarios.length * (defects.length + 1) * args.configs.length;
  console.log(`\n============================================================`);
  console.log(`🐞 Seeded Defect Matrix (Phase 5 / RQ3)`);
  console.log(`============================================================`);
  console.log(`Scenarios      : ${scenariosPath} (${scenarios.length})`);
  console.log(`Defects        : ${defects.length} (+ clean build)`);
  console.log(`Configurations : ${args.configs.join(', ')}`);
  console.log(`Repeats        : ${args.repeat}`);
  console.log(`Action timeout : ${args.timeoutMs}ms`);
  console.log(`LLM fallback   : ${llmModel ?? 'disabled'}`);
  console.log(`Total runs     : ${total}\n`);

  const tracker = llmClient ? new TrackingLlmClient(llmClient) : null;
  const records = await runDefectMatrix(scenarios, defects, {
    llmTracker: tracker,
    configurations: args.configs,
    repeat: args.repeat,
    runner: { timeoutMs: args.timeoutMs, llmClient: tracker },
    onRun: (r, done, all) => {
      const tag = r.verdict === 'PASS' ? 'PASS' : `FAIL(${r.failureKind})`;
      console.log(
        `[${String(done).padStart(String(all).length)}/${all}] r${r.repeat} ${r.configuration.padEnd(14)} ` +
          `${r.scenarioId.padEnd(32)} ${(r.defectId ?? '(clean)').padEnd(28)} ${tag}`
      );
    },
  });

  const metrics = args.configs.map((c) => computeDefectMetrics(records, defects, scenarioIds, c));
  const generatedAt = new Date().toISOString();
  const { jsonPath, mdPath } = writeDefectReport(
    { generatedAt, scenariosPath, repeat: args.repeat, llmModel, catalog: defects, scenarioIds, records, metrics },
    outputDir
  );

  console.log(`\n============================================================`);
  for (const m of metrics) {
    console.log(
      `${m.configuration.padEnd(14)} DDR ${m.detectedDefects}/${m.totalDefects} ` +
        `(${(m.detectionRate * 100).toFixed(1)}%) · valid scenarios ${m.validScenarios}/${m.totalScenarios} · flaky cells ${m.flakyCells}`
    );
    const missed = m.defects.filter((d) => !d.detected).map((d) => d.defectId);
    if (missed.length > 0) console.log(`  not detected: ${missed.join(', ')}`);
  }
  console.log(`\n📄 JSON: ${jsonPath}`);
  console.log(`📄 MD  : ${mdPath}`);
  console.log(`============================================================\n`);

  return { records, metrics, jsonPath, mdPath };
}

if (require.main === module) {
  runDefectCli().catch((err) => {
    console.error('Defect CLI failed:', err);
    process.exit(1);
  });
}
