import { getLogger } from '../logger';
import { ExperimentRunner, RunnerOptions } from '../experiment/experiment-runner';
import { ExperimentConfiguration, ExperimentResult, ExperimentScenario } from '../experiment/types';
import { SeededDefect } from './catalog';
import { DefectRunRecord, FailureKind } from './defect-metrics';
import { LlmCallStats, LlmQuotaExhaustedError, TrackingLlmClient } from '../llm/tracking-client';

// ============================================================
// Defect Matrix Runner – web-test-agent / src/defects/defect-runner.ts
// Runs every scenario on the clean build and under each seeded
// defect, for each configuration and repeat. Execution itself is
// delegated to the M10 ExperimentRunner (same 3 configurations).
// ============================================================

const log = getLogger('defect-runner');

export interface DefectMatrixOptions {
  configurations: ExperimentConfiguration[];
  repeat: number;
  runner?: RunnerOptions;
  /** Same client as runner.llmClient, used to attribute LLM calls/errors per run */
  llmTracker?: TrackingLlmClient | null;
  /** Called after every run (CLI progress output) */
  onRun?: (record: DefectRunRecord, done: number, total: number) => void;
}

export function toRunRecord(
  result: ExperimentResult,
  scenario: ExperimentScenario,
  repeat: number,
  llm: Pick<LlmCallStats, 'calls' | 'errors'> = { calls: 0, errors: 0 }
): DefectRunRecord {
  let failureKind: FailureKind | null = null;
  if (result.evaluation.verdict !== 'PASS') {
    failureKind = result.execution.stepsCompleted < scenario.testCase.steps.length ? 'step' : 'assertion';
  }
  return {
    scenarioId: scenario.id,
    defectId: result.defect ?? null,
    configuration: result.configuration,
    repeat,
    verdict: result.evaluation.verdict,
    failureKind,
    healingAttempted: result.healing?.attempted ?? false,
    durationMs: result.durationMs,
    llmCalls: llm.calls,
    llmErrors: llm.errors,
  };
}

export async function runDefectMatrix(
  scenarios: ExperimentScenario[],
  defects: readonly SeededDefect[],
  options: DefectMatrixOptions
): Promise<DefectRunRecord[]> {
  const runner = new ExperimentRunner(options.runner);
  const conditions: (string | null)[] = [null, ...defects.map((d) => d.id)];
  const total = options.repeat * scenarios.length * conditions.length * options.configurations.length;
  const records: DefectRunRecord[] = [];

  for (let repeat = 1; repeat <= options.repeat; repeat++) {
    for (const scenario of scenarios) {
      for (const defect of conditions) {
        // One configuration at a time so LLM usage is attributed to the right run
        for (const config of options.configurations) {
          const [result] = await runner.runScenario(scenario, [config], { defect });
          const llm = options.llmTracker?.take() ?? { calls: 0, errors: 0, rateLimited: false, lastError: null };
          if (llm.rateLimited) throw new LlmQuotaExhaustedError(llm.lastError ?? '', options.llmTracker!.totalCalls);
          const record = toRunRecord(result, scenario, repeat, llm);
          records.push(record);
          options.onRun?.(record, records.length, total);
        }
      }
    }
    log.info({ event: 'defect_matrix_repeat_done', repeat }, `Repeat ${repeat}/${options.repeat} done`);
  }

  return records;
}
