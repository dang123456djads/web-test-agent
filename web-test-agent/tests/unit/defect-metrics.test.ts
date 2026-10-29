/**
 * Phase 5 Unit Tests – Defect metrics (kill matrix, DDR, false alarms)
 */

import { SeededDefect } from '../../src/defects/catalog';
import { computeDefectMetrics, DefectRunRecord } from '../../src/defects/defect-metrics';
import { parseDefectArgs } from '../../src/defects/cli';

const D = (id: string, category: SeededDefect['category'], trigger: SeededDefect['trigger']): SeededDefect => ({
  id,
  category,
  feature: 'login',
  trigger,
  title: id,
  expectedBehavior: 'x',
  defectiveBehavior: 'y',
  observableVia: ['element_visible'],
  referenceScenarios: ['s1'],
});

const DEFECTS = [D('d1', 'validation', 'negative_input'), D('d2', 'action', 'happy_path'), D('d3', 'state', 'multi_step')];

function rec(
  scenarioId: string,
  defectId: string | null,
  verdict: 'PASS' | 'FAIL',
  repeat = 1,
  failureKind: 'step' | 'assertion' | null = verdict === 'FAIL' ? 'assertion' : null
): DefectRunRecord {
  return {
    scenarioId, defectId, configuration: 'baseline', repeat, verdict, failureKind,
    healingAttempted: false, durationMs: 10, llmCalls: 0, llmErrors: 0,
  };
}

describe('computeDefectMetrics', () => {
  it('counts a defect as detected only when a valid scenario fails under it', () => {
    const records = [
      rec('s1', null, 'PASS'), rec('s1', 'd1', 'FAIL'), rec('s1', 'd2', 'PASS'), rec('s1', 'd3', 'PASS'),
      rec('s2', null, 'PASS'), rec('s2', 'd1', 'PASS'), rec('s2', 'd2', 'FAIL', 1, 'step'), rec('s2', 'd3', 'PASS'),
    ];
    const m = computeDefectMetrics(records, DEFECTS, ['s1', 's2'], 'baseline');

    expect(m.detectedDefects).toBe(2);
    expect(m.detectionRate).toBeCloseTo(2 / 3);
    expect(m.matrix.d1).toEqual({ s1: 'killed', s2: 'survived' });
    expect(m.defects.find((d) => d.defectId === 'd2')!.killKinds).toEqual({ step: 1, assertion: 0 });
    expect(m.defects.find((d) => d.defectId === 'd3')!.detected).toBe(false);
    expect(m.byCategory.validation).toEqual({ total: 1, detected: 1, rate: 1 });
    expect(m.byCategory.state).toEqual({ total: 1, detected: 0, rate: 0 });
    expect(m.byTrigger.multi_step.detected).toBe(0);
    expect(m.scenarios.map((s) => s.kills)).toEqual([1, 1]);
  });

  it('excludes scenarios that fail on the clean build (false alarms)', () => {
    const records = [
      rec('s1', null, 'FAIL'), rec('s1', 'd1', 'FAIL'), rec('s1', 'd2', 'FAIL'), rec('s1', 'd3', 'FAIL'),
    ];
    const m = computeDefectMetrics(records, DEFECTS, ['s1'], 'baseline');
    expect(m.detectedDefects).toBe(0);
    expect(m.validScenarios).toBe(0);
    expect(m.falseAlarmRate).toBe(1);
    expect(m.matrix.d1.s1).toBe('invalid_scenario');
  });

  it('marks inconsistent outcomes across repeats as flaky, not killed', () => {
    const records = [
      rec('s1', null, 'PASS', 1), rec('s1', null, 'PASS', 2),
      rec('s1', 'd1', 'FAIL', 1), rec('s1', 'd1', 'PASS', 2),
      rec('s1', 'd2', 'FAIL', 1), rec('s1', 'd2', 'FAIL', 2),
    ];
    const m = computeDefectMetrics(records, DEFECTS, ['s1'], 'baseline');
    expect(m.matrix.d1.s1).toBe('flaky');
    expect(m.matrix.d2.s1).toBe('killed');
    expect(m.matrix.d3.s1).toBe('not_run');
    expect(m.flakyCells).toBe(1);
    expect(m.detectedDefects).toBe(1);
  });

  it('does not count a failure caused by an LLM error as a kill', () => {
    const records = [rec('s1', null, 'PASS'), { ...rec('s1', 'd1', 'FAIL'), llmCalls: 1, llmErrors: 1 }];
    const m = computeDefectMetrics(records, DEFECTS, ['s1'], 'baseline');
    expect(m.matrix.d1.s1).toBe('llm_error');
    expect(m.llmErrorCells).toBe(1);
    expect(m.detectedDefects).toBe(0);
  });

  it('flags a scenario that only sometimes passes on the clean build', () => {
    const records = [rec('s1', null, 'PASS', 1), rec('s1', null, 'FAIL', 2)];
    const m = computeDefectMetrics(records, DEFECTS, ['s1'], 'baseline');
    expect(m.scenarios[0]).toMatchObject({ valid: false, flaky: true, cleanPasses: 1, cleanRuns: 2 });
  });

  it('only uses records of the requested configuration', () => {
    const records = [
      rec('s1', null, 'PASS'),
      rec('s1', 'd1', 'PASS'),
      { ...rec('s1', 'd1', 'FAIL'), configuration: 'full-agent' as const },
    ];
    const m = computeDefectMetrics(records, DEFECTS, ['s1'], 'baseline');
    expect(m.matrix.d1.s1).toBe('survived');
  });
});

describe('parseDefectArgs', () => {
  it('defaults to baseline, 1 repeat', () => {
    expect(parseDefectArgs([])).toMatchObject({ configs: ['baseline'], repeat: 1, list: false });
  });

  it('parses lists and expands --config all', () => {
    const a = parseDefectArgs(['--config', 'all', '--defects', 'a,b', '--category', 'validation,state', '--repeat', '3']);
    expect(a.configs).toEqual(['baseline', 'grounding-only', 'full-agent']);
    expect(a.defectIds).toEqual(['a', 'b']);
    expect(a.categories).toEqual(['validation', 'state']);
    expect(a.repeat).toBe(3);
  });

  it('rejects bad values and unknown flags', () => {
    expect(() => parseDefectArgs(['--config', 'nope'])).toThrow();
    expect(() => parseDefectArgs(['--category', 'nope'])).toThrow();
    expect(() => parseDefectArgs(['--repeat', '0'])).toThrow();
    expect(() => parseDefectArgs(['--bogus'])).toThrow(/Unknown argument/);
  });
});
