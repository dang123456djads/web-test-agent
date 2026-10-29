/**
 * Phase 4 Unit Tests – Mutation robustness metrics
 */

import { UiMutation } from '../../src/mutations/catalog';
import { computeMutationMetrics, MutationRunRecord } from '../../src/mutations/mutation-metrics';
import { parseMutationArgs, resolveLlm } from '../../src/mutations/cli';

const M = (
  id: string,
  kind: UiMutation['kind'],
  breakage: UiMutation['breakage'],
  difficulty: UiMutation['difficulty'],
  expectation: UiMutation['expectation'] = 'recoverable'
): UiMutation =>
  ({
    id,
    kind,
    breakage,
    difficulty,
    expectation,
    flow: 'login',
    title: id,
    change: 'x',
    remainingSignals: 'y',
    steps: { submit: { original: '#a', expected: '#b' } },
  }) as UiMutation;

const CATALOG = [
  M('m1', 'attribute', 'missing', 'easy'),
  M('m2', 'structure', 'wrong_element', 'hard'),
  M('m3', 'decoy', 'missing', 'hard', 'ambiguous'),
  M('c1', 'style', 'none', 'none', 'control'),
];

function rec(mutationId: string, verdict: 'PASS' | 'FAIL', extra: Partial<MutationRunRecord> = {}): MutationRunRecord {
  return {
    mutationId,
    configuration: 'full-agent',
    repeat: 1,
    verdict,
    failureKind: verdict === 'PASS' ? null : 'step',
    healingAttempted: false,
    healingStatus: null,
    healingStrategy: null,
    durationMs: 100,
    llmCalls: 0,
    llmErrors: 0,
    ...extra,
  };
}

describe('computeMutationMetrics', () => {
  it('computes recovery over breaking cases and keeps controls separate', () => {
    const records = [
      rec('m1', 'PASS', { healingAttempted: true, healingStatus: 'healed', healingStrategy: 'semantic' }),
      rec('m2', 'FAIL', { failureKind: 'assertion' }),
      rec('m3', 'FAIL', { healingAttempted: true, healingStatus: 'rejected' }),
      rec('c1', 'PASS'),
    ];
    const m = computeMutationMetrics(records, CATALOG, 'full-agent');
    expect(m.breakingCases).toBe(3);
    expect(m.recovered).toBe(1);
    expect(m.recoveryRate).toBeCloseTo(1 / 3);
    expect(m.controls).toEqual({ total: 1, passed: 1, healingAttempted: 0 });
    expect(m.byKind.attribute).toEqual({ total: 1, recovered: 1, rate: 1 });
    expect(m.byBreakage.wrong_element).toEqual({ total: 1, recovered: 0, rate: 0 });
    expect(m.byDifficulty.hard.total).toBe(2);
    expect(m.byKind.style.total).toBe(0);
    expect(m.cases.find((c) => c.mutationId === 'm1')!.strategies).toEqual(['semantic']);
    expect(m.unsafeHeals).toBe(0);
  });

  it('counts a healed-but-failed run as an unsafe heal', () => {
    const records = [rec('m3', 'FAIL', { healingAttempted: true, healingStatus: 'healed', healingStrategy: 'llm_fallback' })];
    const m = computeMutationMetrics(records, CATALOG, 'full-agent');
    expect(m.unsafeHeals).toBe(1);
    expect(m.cases.find((c) => c.mutationId === 'm3')!.unsafeHeals).toBe(1);
  });

  it('excludes cases whose runs hit an LLM infrastructure error', () => {
    const records = [
      rec('m1', 'FAIL', { healingAttempted: true, healingStatus: 'not_healed', llmCalls: 1, llmErrors: 1 }),
      rec('m2', 'PASS', { llmCalls: 1 }),
    ];
    const m = computeMutationMetrics(records, CATALOG, 'full-agent');
    expect(m.cases.find((c) => c.mutationId === 'm1')!.outcome).toBe('llm_error');
    expect(m.llmErrorCases).toBe(1);
    expect(m.breakingCases).toBe(1);
    expect(m.recovered).toBe(1);
    expect(m.llmCalls).toBe(2);
  });

  it('treats mixed repeats as flaky, not recovered', () => {
    const records = [rec('m1', 'PASS', { repeat: 1 }), rec('m1', 'FAIL', { repeat: 2 })];
    const m = computeMutationMetrics(records, CATALOG, 'full-agent');
    expect(m.cases.find((c) => c.mutationId === 'm1')!.outcome).toBe('flaky');
    expect(m.flakyCases).toBe(1);
    expect(m.recovered).toBe(0);
    expect(m.breakingCases).toBe(1);
  });

  it('flags healing attempts on controls and ignores other configurations', () => {
    const records = [
      rec('c1', 'PASS', { healingAttempted: true, healingStatus: 'healed' }),
      rec('m1', 'PASS', { configuration: 'baseline' }),
    ];
    const m = computeMutationMetrics(records, CATALOG, 'full-agent');
    expect(m.controls.healingAttempted).toBe(1);
    expect(m.cases.find((c) => c.mutationId === 'm1')!.outcome).toBe('not_run');
    expect(m.breakingCases).toBe(0);
  });
});

describe('parseMutationArgs', () => {
  it('defaults to baseline, 1 repeat', () => {
    expect(parseMutationArgs([])).toMatchObject({ configs: ['baseline'], repeat: 1, list: false });
  });

  it('parses filters and --config all', () => {
    const a = parseMutationArgs(['--config', 'all', '--kind', 'text,decoy', '--mutations', 'btn_wrapped']);
    expect(a.configs).toEqual(['baseline', 'grounding-only', 'full-agent']);
    expect(a.kinds).toEqual(['text', 'decoy']);
    expect(a.mutationIds).toEqual(['btn_wrapped']);
  });

  it('parses --no-llm', () => {
    expect(parseMutationArgs([]).noLlm).toBe(false);
    expect(parseMutationArgs(['--no-llm']).noLlm).toBe(true);
  });

  it('refuses LLM configurations without a key unless --no-llm is given', () => {
    const saved = process.env['GEMINI_API_KEY'];
    delete process.env['GEMINI_API_KEY'];
    try {
      expect(() => resolveLlm(['baseline', 'full-agent'], false)).toThrow(/GEMINI_API_KEY/);
      expect(resolveLlm(['baseline'], false).llmModel).toBeNull();
      expect(resolveLlm(['full-agent'], true)).toEqual({ llmClient: null, llmModel: null });
      process.env['GEMINI_API_KEY'] = 'test-key';
      expect(resolveLlm(['full-agent'], false).llmModel).toEqual(expect.any(String));
    } finally {
      if (saved === undefined) delete process.env['GEMINI_API_KEY'];
      else process.env['GEMINI_API_KEY'] = saved;
    }
  });

  it('rejects unknown mutation ids, kinds and flags', () => {
    expect(() => parseMutationArgs(['--mutations', 'nope'])).toThrow(/nope/);
    expect(() => parseMutationArgs(['--kind', 'nope'])).toThrow();
    expect(() => parseMutationArgs(['--bogus'])).toThrow(/Unknown argument/);
  });
});
