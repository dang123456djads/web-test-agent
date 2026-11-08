/**
 * Unit Tests – Mutation Matrix Report (RQ2)
 * Tests buildMutationMarkdown and writeMutationReport from src/mutations/mutation-report.ts.
 * Verifies exact Markdown formatting, headers, summary table, bucket tables,
 * per-mutation table, and disk output in a temporary directory.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  buildMutationMarkdown,
  writeMutationReport,
  MutationReportInput,
} from '../../src/mutations/mutation-report';
import { UiMutation } from '../../src/mutations/catalog';
import { MutationMetrics, RecoveryBucket } from '../../src/mutations/mutation-metrics';
import { describeConstants } from '../../src/experiment/grounding-constants';

const emptyBucket = (): RecoveryBucket => ({ total: 0, recovered: 0, rate: 0 });

const defaultBucketsByKind = (): Record<UiMutation['kind'], RecoveryBucket> => ({
  attribute: emptyBucket(),
  text: emptyBucket(),
  structure: emptyBucket(),
  decoy: emptyBucket(),
  combined: emptyBucket(),
  style: emptyBucket(),
});

const defaultBucketsByBreakage = (): Record<UiMutation['breakage'], RecoveryBucket> => ({
  missing: emptyBucket(),
  multiple_match: emptyBucket(),
  wrong_element: emptyBucket(),
  none: emptyBucket(),
});

const defaultBucketsByDifficulty = (): Record<UiMutation['difficulty'], RecoveryBucket> => ({
  none: emptyBucket(),
  easy: emptyBucket(),
  medium: emptyBucket(),
  hard: emptyBucket(),
});

const mutBtn: UiMutation = {
  id: 'btn_id_renamed',
  kind: 'attribute',
  breakage: 'missing',
  expectation: 'recoverable',
  difficulty: 'easy',
  flow: 'login',
  title: 'Đổi id nút Đăng nhập',
  change: '#login-btn → #submit-login',
  remainingSignals: 'button text',
  steps: { submit: { original: '#login-btn', expected: '#submit-login' } },
};

const mutEmail: UiMutation = {
  id: 'email_id_renamed',
  kind: 'attribute',
  breakage: 'missing',
  expectation: 'recoverable',
  difficulty: 'medium',
  flow: 'login',
  title: 'Đổi id ô Email',
  change: '#email → #user-email',
  remainingSignals: 'email label',
  steps: { email: { original: '#email', expected: '#user-email' } },
};

const mutPwd: UiMutation = {
  id: 'password_name_changed',
  kind: 'attribute',
  breakage: 'missing',
  expectation: 'recoverable',
  difficulty: 'easy',
  flow: 'login',
  title: 'Đổi name ô Password',
  change: 'name="password" → name="pwd"',
  remainingSignals: 'password label',
  steps: { password: { original: 'input[name="password"]', expected: '#password' } },
};

const mutControl: UiMutation = {
  id: 'control_restyled',
  kind: 'style',
  breakage: 'none',
  expectation: 'control',
  difficulty: 'none',
  flow: 'login',
  title: 'Đối chứng restyled',
  change: 'restyled',
  remainingSignals: 'all',
  steps: { email: { original: '#email', expected: '#email' } },
};

const sampleCatalog: readonly UiMutation[] = [mutBtn, mutEmail, mutPwd, mutControl];

const metricsBaseline: MutationMetrics = {
  configuration: 'baseline',
  breakingCases: 3,
  recovered: 2,
  recoveryRate: 2 / 3,
  byKind: {
    ...defaultBucketsByKind(),
    attribute: { total: 3, recovered: 2, rate: 2 / 3 },
  },
  byBreakage: {
    ...defaultBucketsByBreakage(),
    missing: { total: 3, recovered: 2, rate: 2 / 3 },
  },
  byDifficulty: {
    ...defaultBucketsByDifficulty(),
    easy: { total: 2, recovered: 2, rate: 1.0 },
    medium: { total: 1, recovered: 0, rate: 0.0 },
  },
  controls: { total: 1, passed: 1, healingAttempted: 0 },
  unsafeHeals: 0,
  flakyCases: 1,
  llmCalls: 0,
  llmErrorCases: 0,
  avgDurationMs: 240,
  cases: [
    {
      mutationId: 'btn_id_renamed',
      kind: 'attribute',
      breakage: 'missing',
      difficulty: 'easy',
      expectation: 'recoverable',
      outcome: 'recovered',
      healingAttempted: true,
      healedRuns: 1,
      unsafeHeals: 0,
      strategies: ['attribute'],
      llmCalls: 0,
    },
    {
      mutationId: 'email_id_renamed',
      kind: 'attribute',
      breakage: 'missing',
      difficulty: 'medium',
      expectation: 'recoverable',
      outcome: 'failed',
      healingAttempted: false,
      healedRuns: 0,
      unsafeHeals: 0,
      strategies: [],
      llmCalls: 0,
    },
    {
      mutationId: 'password_name_changed',
      kind: 'attribute',
      breakage: 'missing',
      difficulty: 'easy',
      expectation: 'recoverable',
      outcome: 'llm_error',
      healingAttempted: false,
      healedRuns: 0,
      unsafeHeals: 0,
      strategies: [],
      llmCalls: 0,
    },
    {
      mutationId: 'control_restyled',
      kind: 'style',
      breakage: 'none',
      difficulty: 'none',
      expectation: 'control',
      outcome: 'recovered',
      healingAttempted: false,
      healedRuns: 0,
      unsafeHeals: 0,
      strategies: [],
      llmCalls: 0,
    },
  ],
};

const metricsFullAgent: MutationMetrics = {
  configuration: 'full-agent',
  breakingCases: 3,
  recovered: 3,
  recoveryRate: 1.0,
  byKind: {
    ...defaultBucketsByKind(),
    attribute: { total: 3, recovered: 3, rate: 1.0 },
  },
  byBreakage: {
    ...defaultBucketsByBreakage(),
    missing: { total: 3, recovered: 3, rate: 1.0 },
  },
  byDifficulty: {
    ...defaultBucketsByDifficulty(),
    easy: { total: 2, recovered: 2, rate: 1.0 },
    medium: { total: 1, recovered: 1, rate: 1.0 },
  },
  controls: { total: 1, passed: 1, healingAttempted: 1 },
  unsafeHeals: 1,
  flakyCases: 0,
  llmCalls: 14,
  llmErrorCases: 1,
  avgDurationMs: 1150,
  cases: [
    {
      mutationId: 'btn_id_renamed',
      kind: 'attribute',
      breakage: 'missing',
      difficulty: 'easy',
      expectation: 'recoverable',
      outcome: 'recovered',
      healingAttempted: true,
      healedRuns: 1,
      unsafeHeals: 1,
      strategies: ['exact_match', 'attribute'],
      llmCalls: 2,
    },
    {
      mutationId: 'email_id_renamed',
      kind: 'attribute',
      breakage: 'missing',
      difficulty: 'medium',
      expectation: 'recoverable',
      outcome: 'flaky',
      healingAttempted: true,
      healedRuns: 1,
      unsafeHeals: 0,
      strategies: ['llm_fallback'],
      llmCalls: 4,
    },
    {
      mutationId: 'password_name_changed',
      kind: 'attribute',
      breakage: 'missing',
      difficulty: 'easy',
      expectation: 'recoverable',
      outcome: 'not_run',
      healingAttempted: false,
      healedRuns: 0,
      unsafeHeals: 0,
      strategies: [],
      llmCalls: 0,
    },
    // Note: control_restyled omitted to exercise !c branch ('–')
  ],
};

const baseInput: MutationReportInput = {
  generatedAt: '2026-11-08T09:00:00.000Z',
  scenariosPath: 'scenarios/rq2.json',
  repeat: 3,
  llmModel: 'gemini-3.6-flash',
  catalog: sampleCatalog,
  records: [],
  metrics: [metricsBaseline, metricsFullAgent],
};

describe('buildMutationMarkdown and writeMutationReport', () => {
  it('formats header lines with active LLM fallback and when fallback is disabled', () => {
    const linesWithLlm = buildMutationMarkdown(baseInput).split('\n');
    expect(linesWithLlm[0]).toBe('# UI/DOM Mutations – Robustness (RQ2)');
    expect(linesWithLlm[1]).toBe('');
    expect(linesWithLlm[2]).toBe('- Generated: 2026-11-08T09:00:00.000Z');
    expect(linesWithLlm[3]).toBe('- Scenarios: `scenarios/rq2.json`');
    expect(linesWithLlm[4]).toBe('- Mutations: 4 · Repeats: 3');
    expect(linesWithLlm[5]).toBe('- LLM fallback: gemini-3.6-flash');

    const linesNoLlm = buildMutationMarkdown({ ...baseInput, llmModel: null }).split('\n');
    expect(linesNoLlm[5]).toBe('- LLM fallback: disabled (deterministic grounding/healing only)');
    expect(linesNoLlm).not.toContain('- LLM fallback: gemini-3.6-flash');
  });

  it('formats grounding constants line only when provided and lists only overridden keys', () => {
    const withConstants: MutationReportInput = {
      ...baseInput,
      groundingConstants: {
        effective: {
          confidenceThreshold: 0.85,
          ambiguityGap: 0.15,
          uniqueBonusGrounding: 0.05,
          uniqueBonusHealing: 0.1,
          matchWeight: 0.6,
        },
        overridden: ['confidenceThreshold', 'matchWeight'],
      },
    };
    const lines = buildMutationMarkdown(withConstants).split('\n');
    const expectedDesc = describeConstants({ confidenceThreshold: 0.85, matchWeight: 0.6 });
    expect(lines).toContain(`- Grounding constants: ${expectedDesc}`);
    expect(lines).toContain(
      '- Grounding constants: threshold 0.85, ambiguity gap 0.15, unique bonus grounding 0.05 / healing 0.1, weights match 0.6 / stability 0.4 (overridden: confidenceThreshold, matchWeight)'
    );

    const linesWithout = buildMutationMarkdown(baseInput).split('\n');
    const constantsLines = linesWithout.filter((l) => l.startsWith('- Grounding constants:'));
    expect(constantsLines).toEqual([]);
  });

  it('formats LLM served model versions line only when non-empty, printing null as not reported', () => {
    const withServed: MutationReportInput = {
      ...baseInput,
      llmServedModels: ['gemini-3.6-flash-001', null, 'gemini-3.6-flash-002'],
    };
    const lines = buildMutationMarkdown(withServed).split('\n');
    expect(lines).toContain(
      '- LLM served model versions: gemini-3.6-flash-001, not reported, gemini-3.6-flash-002'
    );

    const linesEmpty = buildMutationMarkdown({ ...baseInput, llmServedModels: [] }).split('\n');
    expect(linesEmpty.filter((l) => l.startsWith('- LLM served model versions:'))).toEqual([]);

    const linesUndefined = buildMutationMarkdown({ ...baseInput, llmServedModels: undefined }).split('\n');
    expect(linesUndefined.filter((l) => l.startsWith('- LLM served model versions:'))).toEqual([]);
  });

  it('renders summary table with header and one row per configuration', () => {
    const lines = buildMutationMarkdown(baseInput).split('\n');
    expect(lines).toContain(
      '| Configuration | Recovery (breaking cases) | Controls passed | Unsafe heals | Flaky | LLM calls | LLM-error cases | Avg ms/run |'
    );
    expect(lines).toContain('|---|---|---|---|---|---|---|---|');
    expect(lines).toContain('| baseline | 2/3 (66.7%) | 1/1 | 0 | 1 | 0 | 0 | 240 |');
    expect(lines).toContain('| full-agent | 3/3 (100.0%) | 1/1 | 1 | 0 | 14 | 1 | 1150 |');
  });

  it('renders bucket tables for non-zero buckets and suppresses zero-total buckets', () => {
    const singleConfigInput: MutationReportInput = {
      ...baseInput,
      metrics: [metricsBaseline],
    };
    const lines = buildMutationMarkdown(singleConfigInput).split('\n');
    expect(lines).toContain('## Configuration: baseline');
    expect(lines).toContain('| Kind | Recovered | Rate |');
    expect(lines).toContain('| Breakage | Recovered | Rate |');
    expect(lines).toContain('| Difficulty | Recovered | Rate |');

    // Buckets with total > 0 must be printed
    expect(lines).toContain('| attribute | 2/3 | 66.7% |');
    expect(lines).toContain('| missing | 2/3 | 66.7% |');
    expect(lines).toContain('| easy | 2/2 | 100.0% |');
    expect(lines).toContain('| medium | 0/1 | 0.0% |');

    // Buckets with total === 0 must NOT be printed
    expect(lines).not.toContain('| text | 0/0 | 0.0% |');
    expect(lines).not.toContain('| structure | 0/0 | 0.0% |');
    expect(lines).not.toContain('| decoy | 0/0 | 0.0% |');
    expect(lines).not.toContain('| combined | 0/0 | 0.0% |');
    expect(lines).not.toContain('| style | 0/0 | 0.0% |');
    expect(lines).not.toContain('| multiple_match | 0/0 | 0.0% |');
    expect(lines).not.toContain('| wrong_element | 0/0 | 0.0% |');
    expect(lines).not.toContain('| none | 0/0 | 0.0% |');
    expect(lines).not.toContain('| hard | 0/0 | 0.0% |');

    // Targeted checks ensuring failure if "if (v.total === 0) continue;" is removed
    const zeroKindRows = lines.filter((l) => l.startsWith('| text |') || l.startsWith('| structure |'));
    expect(zeroKindRows).toEqual([]);
    const zeroBreakageRows = lines.filter((l) => l.startsWith('| multiple_match |') || l.startsWith('| wrong_element |'));
    expect(zeroBreakageRows).toEqual([]);
    const zeroDifficultyRows = lines.filter((l) => l.startsWith('| hard |'));
    expect(zeroDifficultyRows).toEqual([]);
  });

  it('renders per-mutation table with outcome symbols, strategies, unsafe annotations, control names, and missing cases', () => {
    const lines = buildMutationMarkdown(baseInput).split('\n');
    expect(lines).toContain('## Per mutation');
    expect(lines).toContain('| Mutation | Kind | Breakage | Difficulty | baseline | full-agent |');
    expect(lines).toContain('|---|---|---|---|---|---|');

    // Row 1: recoverable, strategy present, unsafe annotation present in full-agent
    expect(lines).toContain(
      '| btn_id_renamed | attribute | missing | easy | PASS (attribute) | PASS (exact_match,attribute) ⚠unsafe |'
    );

    // Row 2: recoverable, FAIL vs flaky with single strategy
    expect(lines).toContain(
      '| email_id_renamed | attribute | missing | medium | FAIL | flaky (llm_fallback) |'
    );

    // Row 3: recoverable, LLM-ERROR vs not_run '–'
    expect(lines).toContain(
      '| password_name_changed | attribute | missing | easy | LLM-ERROR | – |'
    );

    // Row 4: control with '*(control)*', PASS vs missing case '–' (!c)
    expect(lines).toContain(
      '| control_restyled *(control)* | style | none | none | PASS | – |'
    );
  });

  it('writes JSON and Markdown reports to an OS temp directory and returns expected paths', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mutation-report-'));
    try {
      const result = writeMutationReport(baseInput, tempDir);
      const stamp = baseInput.generatedAt.replace(/[:.]/g, '-');
      expect(result.jsonPath).toBe(path.join(tempDir, `mutation-matrix-${stamp}.json`));
      expect(result.mdPath).toBe(path.join(tempDir, `mutation-matrix-${stamp}.md`));

      const parsed = JSON.parse(fs.readFileSync(result.jsonPath, 'utf-8'));
      expect(parsed).toEqual(JSON.parse(JSON.stringify(baseInput)));

      const mdContent = fs.readFileSync(result.mdPath, 'utf-8');
      expect(mdContent).toBe(buildMutationMarkdown(baseInput));
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    expect(fs.existsSync(tempDir)).toBe(false);
  });
});
