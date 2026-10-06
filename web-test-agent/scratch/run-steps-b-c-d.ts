import * as path from 'path';
import * as fs from 'fs';
import { ScenarioLoader } from '../src/experiment/scenario-loader';
import { ExperimentRunner } from '../src/experiment/experiment-runner';
import { computeMetrics } from '../src/experiment/metrics';
import { getDb } from '../src/db/db';
import {
  ensureExperimentTable,
  saveResults,
  countResults,
  countByConfiguration,
} from '../src/experiment/experiment-store';
import { buildExperimentHtmlSection } from '../src/experiment/experiment-html-section';
import { TestReporter } from '../src/reporter/reporter';
import { ExperimentResult, ExperimentConfiguration } from '../src/experiment/types';
import type { EvaluationResult } from '../src/evaluator/types';

async function main() {
  console.log('=== STARTING EXPERIMENT SUITE: STEPS (b), (c), (d) ===\n');

  // 1. Load ALL scenarios from login.json and mutation.json
  const scenariosDir = path.resolve(__dirname, '../experiments/scenarios');
  const scenarios = ScenarioLoader.loadFromPath(scenariosDir);
  console.log(`Loaded ${scenarios.length} scenarios:`);
  for (const s of scenarios) {
    console.log(`  - [${s.category}] id="${s.id}", mutation=${s.mutation ?? 'none'}, steps=${s.testCase.steps.length}`);
  }

  const unmutatedScenarios = scenarios.filter((s) => s.mutation === null || s.mutation === undefined);
  const mutatedScenarios = scenarios.filter((s) => s.mutation !== null && s.mutation !== undefined);

  console.log(`\nUnmutated scenarios count: ${unmutatedScenarios.length}`);
  console.log(`Mutated scenarios count: ${mutatedScenarios.length}`);

  // 2. Initialize runner with fast failure timeout (5000ms instead of 30000ms)
  const runner = new ExperimentRunner({ headless: true, stepDelayMs: 100, timeoutMs: 5000 });
  const allResults: ExperimentResult[] = [];

  // ============================================================
  // STEP (b): Run baseline and self-check
  // ============================================================
  console.log('\n--- Running baseline on all scenarios for self-check ---');
  const baselineResults: ExperimentResult[] = [];
  for (const s of scenarios) {
    const res = await runner.runScenario(s, ['baseline']);
    baselineResults.push(...res);
    console.log(`  Baseline: [${s.id}] => status=${res[0].execution.status}, verdict=${res[0].evaluation.verdict}`);
  }

  // SELF-CHECK 1: Confirm baseline actually FAILS on all 5 mutation scenarios
  console.log('\n--- SELF-CHECK 1: Baseline FAILS on mutation scenarios ---');
  let baselineFailedAllMutations = true;
  for (const ms of mutatedScenarios) {
    const bRes = baselineResults.find((r) => r.scenarioId === ms.id);
    if (!bRes) throw new Error(`Missing baseline result for ${ms.id}`);
    const passed = bRes.execution.status === 'passed';
    console.log(`  Mutation [${ms.mutation}] scenario "${ms.id}": status=${bRes.execution.status} (verdict=${bRes.evaluation.verdict})`);
    if (passed) {
      baselineFailedAllMutations = false;
      console.error(`🚨 CRITICAL FAILURE: Baseline unexpectedly PASSED on mutated scenario "${ms.id}" (mutation: ${ms.mutation})! STOPPING.`);
    }
  }

  if (!baselineFailedAllMutations) {
    console.error('Self-check 1 FAILED! One or more mutation scenarios passed under baseline.');
    process.exit(1);
  }
  console.log('✅ SELF-CHECK 1 PASSED: Baseline genuinely FAILS on all 5 mutation scenarios.');

  // SELF-CHECK 2: Confirm baseline PASSES on unmutated login scenarios
  console.log('\n--- SELF-CHECK 2: Baseline PASSES on unmutated scenarios ---');
  let baselinePassedAllUnmutated = true;
  for (const us of unmutatedScenarios) {
    const bRes = baselineResults.find((r) => r.scenarioId === us.id);
    if (!bRes) throw new Error(`Missing baseline result for ${us.id}`);
    const passed = bRes.execution.status === 'passed';
    console.log(`  Unmutated scenario "${us.id}": status=${bRes.execution.status} (verdict=${bRes.evaluation.verdict})`);
    if (!passed) {
      baselinePassedAllUnmutated = false;
      console.error(`🚨 CRITICAL FAILURE: Baseline unexpectedly FAILED on unmutated scenario "${us.id}"! STOPPING.`);
    }
  }

  if (!baselinePassedAllUnmutated) {
    console.error('Self-check 2 FAILED! Unmutated login scenario failed under baseline.');
    process.exit(1);
  }
  console.log('✅ SELF-CHECK 2 PASSED: Baseline genuinely PASSES on all unmutated scenarios.');

  // Now run grounding-only and full-agent on all scenarios
  allResults.push(...baselineResults);

  console.log('\n--- Running grounding-only on all scenarios ---');
  for (const s of scenarios) {
    const res = await runner.runScenario(s, ['grounding-only']);
    allResults.push(...res);
    console.log(`  grounding-only: [${s.id}] => status=${res[0].execution.status}, verdict=${res[0].evaluation.verdict}`);
  }

  console.log('\n--- Running full-agent on all scenarios ---');
  for (const s of scenarios) {
    const res = await runner.runScenario(s, ['full-agent']);
    allResults.push(...res);
    console.log(
      `  full-agent: [${s.id}] => status=${res[0].execution.status}, verdict=${res[0].evaluation.verdict}, healing=${res[0].healing ? res[0].healing.status : 'none'}`
    );
  }

  // SELF-CHECK on total results count
  const expectedTotal = scenarios.length * 3;
  if (allResults.length !== expectedTotal) {
    throw new Error(`Expected ${expectedTotal} results (8 * 3), got ${allResults.length}`);
  }

  // Persist each ExperimentResult to experiment_results SQLite table
  console.log('\n--- Persisting results to SQLite ---');
  ensureExperimentTable();
  getDb().exec('DELETE FROM experiment_results');
  const savedCount = saveResults(allResults);
  const totalInDb = countResults();
  const breakdown = countByConfiguration();

  console.log(`Persisted row count: ${savedCount}`);
  console.log(`Total rows in DB: ${totalInDb}`);
  console.log(`Breakdown by configuration:`, JSON.stringify(breakdown, null, 2));

  // ============================================================
  // STEP (c): Compute metrics (4 groups)
  // ============================================================
  console.log('\n--- STEP (c): Computing metrics ---');
  const scenarioMap = new Map(scenarios.map((s) => [s.id, { expectedSelectors: s.expectedSelectors }]));
  const metrics = computeMetrics(allResults, scenarioMap);

  console.log('METRICS_JSON_START');
  console.log(JSON.stringify(metrics, null, 2));
  console.log('METRICS_JSON_END');

  // ============================================================
  // STEP (d): Feed into existing TestReporter facade & generate HTML
  // ============================================================
  console.log('\n--- STEP (d): Generating report via TestReporter facade ---');
  const outputDir = path.resolve(__dirname, '../reports');
  const reporter = new TestReporter({ outputDir });

  const evaluationResults: EvaluationResult[] = allResults.map((r) => ({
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

  const experimentHtml = buildExperimentHtmlSection(metrics, allResults);

  const exportResult = await reporter.generateAndExportAll(
    {
      projectName: 'M10 Experiment Harness',
      evaluationResults,
      metadata: {
        experimentMetrics: metrics,
        experimentResults: allResults,
        experimentHtml,
      },
    },
    {
      htmlFilename: 'experiment-report.html',
      jsonFilename: 'experiment-report.json',
      print: false,
    }
  );

  console.log(`Generated HTML report at: ${exportResult.htmlPath}`);
  console.log(`Generated JSON report at: ${exportResult.jsonPath}`);

  // Confirm HTML report content
  const htmlContent = fs.readFileSync(exportResult.htmlPath, 'utf-8');
  const hasConfigTable = htmlContent.includes('Configuration Comparison');
  const hasRobustnessTable = htmlContent.includes('Locator Robustness by Mutation Type');
  const hasHealingSection = htmlContent.includes('Healing Metrics');
  const hasReliabilitySection = htmlContent.includes('Evaluation Reliability');

  console.log('\n--- HTML Report Verification ---');
  console.log(`Contains Configuration Comparison Table: ${hasConfigTable}`);
  console.log(`Contains Robustness Table: ${hasRobustnessTable}`);
  console.log(`Contains Healing Metrics: ${hasHealingSection}`);
  console.log(`Contains Evaluation Reliability Table: ${hasReliabilitySection}`);

  if (!hasConfigTable || !hasRobustnessTable) {
    console.error('🚨 HTML report missing required tables!');
    process.exit(1);
  }

  console.log('\n=== EXPERIMENT SUITE COMPLETED SUCCESSFULLY ===');
}

main().catch((err) => {
  console.error('Experiment execution error:', err);
  process.exit(1);
});
