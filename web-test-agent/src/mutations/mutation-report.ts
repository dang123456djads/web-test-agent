import * as fs from 'fs';
import * as path from 'path';
import { UiMutation } from './catalog';
import { MutationMetrics, MutationOutcome, MutationRunRecord, RecoveryBucket } from './mutation-metrics';
import { describeConstants, GroundingConstants } from '../experiment/grounding-constants';

// ============================================================
// Mutation Report – web-test-agent / src/mutations/mutation-report.ts
// Writes raw runs + metrics (JSON) and a Markdown summary for RQ2.
// ============================================================

export interface MutationReportInput {
  generatedAt: string;
  scenariosPath: string;
  repeat: number;
  /** Model behind the grounding/healing LLM fallback; null = deterministic only */
  llmModel: string | null;
  /** Requested model id (same as llmModel); null = deterministic only */
  llmRequestedModel?: string | null;
  /** Model versions the API reported serving, de-duplicated; null entry = not reported */
  llmServedModels?: Array<string | null>;
  /** Grounding / healing constants in effect and which ones were overridden (sensitivity runs) */
  groundingConstants?: { effective: GroundingConstants; overridden: Array<keyof GroundingConstants> };
  catalog: readonly UiMutation[];
  records: MutationRunRecord[];
  metrics: MutationMetrics[];
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

const OUTCOME_SYMBOL: Record<MutationOutcome, string> = {
  recovered: 'PASS',
  failed: 'FAIL',
  flaky: 'flaky',
  llm_error: 'LLM-ERROR',
  not_run: '–',
};

function bucketTable(title: string, b: Record<string, RecoveryBucket>): string[] {
  const lines = [`| ${title} | Recovered | Rate |`, '|---|---|---|'];
  for (const [k, v] of Object.entries(b)) {
    if (v.total === 0) continue;
    lines.push(`| ${k} | ${v.recovered}/${v.total} | ${pct(v.rate)} |`);
  }
  lines.push('');
  return lines;
}

export function buildMutationMarkdown(input: MutationReportInput): string {
  const lines: string[] = [];
  lines.push('# UI/DOM Mutations – Robustness (RQ2)');
  lines.push('');
  lines.push(`- Generated: ${input.generatedAt}`);
  lines.push(`- Scenarios: \`${input.scenariosPath}\``);
  lines.push(`- Mutations: ${input.catalog.length} · Repeats: ${input.repeat}`);
  lines.push(`- LLM fallback: ${input.llmModel ?? 'disabled (deterministic grounding/healing only)'}`);
  if (input.groundingConstants) {
    const { effective, overridden } = input.groundingConstants;
    lines.push(`- Grounding constants: ${describeConstants(Object.fromEntries(overridden.map((k) => [k, effective[k]])))}`);
  }
  if (input.llmServedModels && input.llmServedModels.length > 0) {
    lines.push(`- LLM served model versions: ${input.llmServedModels.map((v) => v ?? 'not reported').join(', ')}`);
  }
  lines.push('');

  lines.push('| Configuration | Recovery (breaking cases) | Controls passed | Unsafe heals | Flaky | LLM calls | LLM-error cases | Avg ms/run |');
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const m of input.metrics) {
    lines.push(
      `| ${m.configuration} | ${m.recovered}/${m.breakingCases} (${pct(m.recoveryRate)}) | ` +
        `${m.controls.passed}/${m.controls.total} | ${m.unsafeHeals} | ${m.flakyCases} | ${m.llmCalls} | ${m.llmErrorCases} | ${m.avgDurationMs} |`
    );
  }
  lines.push('');

  for (const m of input.metrics) {
    lines.push(`## Configuration: ${m.configuration}`);
    lines.push('');
    lines.push(...bucketTable('Kind', m.byKind));
    lines.push(...bucketTable('Breakage', m.byBreakage));
    lines.push(...bucketTable('Difficulty', m.byDifficulty));
  }

  lines.push('## Per mutation');
  lines.push('');
  lines.push(`| Mutation | Kind | Breakage | Difficulty | ${input.metrics.map((m) => m.configuration).join(' | ')} |`);
  lines.push(`|---|---|---|---|${input.metrics.map(() => '---').join('|')}|`);
  for (const mut of input.catalog) {
    const cells = input.metrics.map((m) => {
      const c = m.cases.find((x) => x.mutationId === mut.id);
      if (!c) return '–';
      const heal = c.strategies.length > 0 ? ` (${c.strategies.join(',')})` : '';
      const unsafe = c.unsafeHeals > 0 ? ' ⚠unsafe' : '';
      return `${OUTCOME_SYMBOL[c.outcome]}${heal}${unsafe}`;
    });
    const name = mut.expectation === 'control' ? `${mut.id} *(control)*` : mut.id;
    lines.push(`| ${name} | ${mut.kind} | ${mut.breakage} | ${mut.difficulty} | ${cells.join(' | ')} |`);
  }
  lines.push('');

  return lines.join('\n');
}

export function writeMutationReport(
  input: MutationReportInput,
  outputDir: string
): { jsonPath: string; mdPath: string } {
  fs.mkdirSync(outputDir, { recursive: true });
  const stamp = input.generatedAt.replace(/[:.]/g, '-');
  const jsonPath = path.join(outputDir, `mutation-matrix-${stamp}.json`);
  const mdPath = path.join(outputDir, `mutation-matrix-${stamp}.md`);
  fs.writeFileSync(jsonPath, JSON.stringify(input, null, 2));
  fs.writeFileSync(mdPath, buildMutationMarkdown(input));
  return { jsonPath, mdPath };
}
