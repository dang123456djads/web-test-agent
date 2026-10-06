import * as path from 'path';
import { ScenarioLoader } from './scenario-loader';
import { ExperimentRunner } from './experiment-runner';
import { computeMetrics, ExperimentMetrics } from './metrics';
import { saveResults, countResults, countByConfiguration } from './experiment-store';
import { buildExperimentHtmlSection } from './experiment-html-section';
import { TestReporter } from '../reporter/reporter';
import { ExperimentConfiguration, ExperimentResult } from './types';
import type { EvaluationResult } from '../evaluator/types';
import { getLogger } from '../logger';

const log = getLogger('experiment-cli');

export interface CliArgs {
  config?: ExperimentConfiguration;
  all?: boolean;
  scenariosPath?: string;
  outputDir?: string;
}

export function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--all') {
      args.all = true;
    } else if (arg === '--config' && i + 1 < argv.length) {
      const val = argv[++i];
      if (val === 'baseline' || val === 'grounding-only' || val === 'full-agent') {
        args.config = val;
      } else {
        throw new Error(`Invalid --config value: ${val}. Must be baseline | grounding-only | full-agent`);
      }
    } else if (arg === '--scenarios' && i + 1 < argv.length) {
      args.scenariosPath = argv[++i];
    } else if (arg === '--output' && i + 1 < argv.length) {
      args.outputDir = argv[++i];
    }
  }
  return args;
}

export async function runCli(rawArgs: string[] = process.argv.slice(2)): Promise<{
  results: ExperimentResult[];
  metrics: ExperimentMetrics;
  htmlPath: string;
  jsonPath: string;
}> {
  const args = parseArgs(rawArgs);
  const scenariosDir = args.scenariosPath ?? path.resolve(process.cwd(), 'experiments/scenarios');
  const outputDir = args.outputDir ?? path.resolve(process.cwd(), 'reports');

  console.log(`\n============================================================`);
  console.log(`🧪 M10 Experiment Harness CLI`);
  console.log(`============================================================`);
  console.log(`Scenarios dir : ${scenariosDir}`);
  console.log(`Configuration : ${args.all || !args.config ? 'ALL (baseline, grounding-only, full-agent)' : args.config}`);
  console.log(`Output dir    : ${outputDir}\n`);

  // 1. Load Scenarios
  const scenarios = ScenarioLoader.loadFromPath(scenariosDir);
  console.log(`Loaded ${scenarios.length} scenarios:`);
  for (const s of scenarios) {
    console.log(`  - [${s.category}] ${s.id}${s.mutation ? ` (mutation: ${s.mutation})` : ''}`);
  }

  // 2. Select configs
  const configs: ExperimentConfiguration[] = args.config && !args.all
    ? [args.config]
    : ['baseline', 'grounding-only', 'full-agent'];

  // 3. Run Experiments
  const runner = new ExperimentRunner();
  const results = await runner.runAll(scenarios, configs);

  // 4. Persist Results to SQLite
  saveResults(results);
  const totalInDb = countResults();
  const byConfig = countByConfiguration();
  console.log(`\n📦 Persisted ${results.length} experiment results into SQLite table 'experiment_results'.`);
  console.log(`   Total rows in DB: ${totalInDb}`);
  console.log(`   By configuration: ${JSON.stringify(byConfig)}`);

  // 5. Compute Metrics
  const scenarioMap = new Map(scenarios.map((s) => [s.id, { expectedSelectors: s.expectedSelectors }]));
  const metrics = computeMetrics(results, scenarioMap);

  // 6. Generate Reports via existing TestReporter facade
  const reporter = new TestReporter({ outputDir });
  const evaluationResults: EvaluationResult[] = results.map((r) => ({
    evaluationId: r.experimentId,
    testCaseId: r.scenarioId,
    testCaseName: `[${r.configuration}] ${r.scenarioId}${r.mutation.type ? ` (${r.mutation.type})` : ''}`,
    status: r.evaluation.verdict === 'PASS' ? 'passed' : 'failed',
    failureClassifications: r.execution.failureClassifications,
    failures: [],
    stepEvaluations: [],
    assertionEvaluations: [],
    metrics: {
      totalSteps: r.execution.totalSteps,
      passedSteps: r.execution.stepsCompleted,
      failedSteps: r.execution.totalSteps - r.execution.stepsCompleted,
      skippedSteps: 0,
      totalAssertions: 0,
      passedAssertions: 0,
      failedAssertions: 0,
      executionDurationMs: r.durationMs,
      failureCount: r.execution.failureClassifications.length,
      failureTypes: r.execution.failureClassifications,
    },
    evaluatedAt: new Date(r.startedAt).toISOString(),
    durationMs: r.durationMs,
  }));

  const exportResult = await reporter.generateAndExportAll(
    {
      projectName: 'M10 Experiment Harness',
      evaluationResults,
      metadata: {
        experimentMetrics: metrics,
        experimentResults: results,
        experimentHtml: buildExperimentHtmlSection(metrics, results),
      },
    },
    {
      htmlFilename: 'experiment-report.html',
      jsonFilename: 'experiment-report.json',
      print: false,
    }
  );

  console.log(`\n📄 Generated Reports:`);
  console.log(`   HTML: ${exportResult.htmlPath}`);
  console.log(`   JSON: ${exportResult.jsonPath}`);
  console.log(`\n============================================================\n`);

  return {
    results,
    metrics,
    htmlPath: exportResult.htmlPath,
    jsonPath: exportResult.jsonPath,
  };
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error(`Experiment CLI failed:`, err);
    process.exit(1);
  });
}
