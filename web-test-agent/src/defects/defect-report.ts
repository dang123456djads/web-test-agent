import * as fs from 'fs';
import * as path from 'path';
import { SeededDefect } from './catalog';
import { DefectMetrics, DefectRunRecord, KillCell } from './defect-metrics';

// ============================================================
// Defect Report – web-test-agent / src/defects/defect-report.ts
// Writes the raw matrix (JSON) and a Markdown summary for the thesis.
// ============================================================

export interface DefectReportInput {
  generatedAt: string;
  scenariosPath: string;
  repeat: number;
  /** Model behind the grounding/healing LLM fallback; null = deterministic only */
  llmModel: string | null;
  catalog: readonly SeededDefect[];
  scenarioIds: string[];
  records: DefectRunRecord[];
  metrics: DefectMetrics[];
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

const CELL_SYMBOL: Record<KillCell, string> = {
  killed: 'X',
  survived: '·',
  flaky: '~',
  invalid_scenario: '!',
  llm_error: 'E',
  not_run: ' ',
};

export function buildDefectMarkdown(input: DefectReportInput): string {
  const lines: string[] = [];
  lines.push('# Seeded Defects – Kill Matrix (RQ3)');
  lines.push('');
  lines.push(`- Generated: ${input.generatedAt}`);
  lines.push(`- Scenarios: \`${input.scenariosPath}\` (${input.scenarioIds.length})`);
  lines.push(`- Defects: ${input.catalog.length} · Repeats: ${input.repeat}`);
  lines.push(`- LLM fallback: ${input.llmModel ?? 'disabled (deterministic grounding/healing only)'}`);
  lines.push('');

  for (const m of input.metrics) {
    lines.push(`## Configuration: ${m.configuration}`);
    lines.push('');
    lines.push(`**Defect Detection Rate: ${m.detectedDefects}/${m.totalDefects} (${pct(m.detectionRate)})**`);
    lines.push('');
    lines.push(
      `Valid scenarios (pass on clean build): ${m.validScenarios}/${m.totalScenarios} · ` +
        `False-alarm rate: ${pct(m.falseAlarmRate)} · Flaky cells: ${m.flakyCells} · LLM-error cells: ${m.llmErrorCells}`
    );
    lines.push('');

    lines.push('| Category | Detected | Rate |');
    lines.push('|---|---|---|');
    for (const [cat, b] of Object.entries(m.byCategory)) {
      lines.push(`| ${cat} | ${b.detected}/${b.total} | ${pct(b.rate)} |`);
    }
    lines.push('');

    lines.push('| Trigger | Detected | Rate |');
    lines.push('|---|---|---|');
    for (const [trig, b] of Object.entries(m.byTrigger)) {
      if (b.total === 0) continue;
      lines.push(`| ${trig} | ${b.detected}/${b.total} | ${pct(b.rate)} |`);
    }
    lines.push('');

    lines.push('| Defect | Category | Trigger | Detected | Killed by | Step/Assertion kills |');
    lines.push('|---|---|---|---|---|---|');
    for (const d of m.defects) {
      lines.push(
        `| ${d.defectId} | ${d.category} | ${d.trigger} | ${d.detected ? 'yes' : '**no**'} | ` +
          `${d.killedBy.join(', ') || '–'} | ${d.killKinds.step}/${d.killKinds.assertion} |`
      );
    }
    lines.push('');

    lines.push('Scenario validity:');
    lines.push('');
    lines.push('| # | Scenario | Clean passes | Valid | Kills |');
    lines.push('|---|---|---|---|---|');
    m.scenarios.forEach((s, i) => {
      lines.push(
        `| S${i + 1} | ${s.scenarioId} | ${s.cleanPasses}/${s.cleanRuns} | ` +
          `${s.valid ? 'yes' : s.flaky ? 'flaky' : '**no**'} | ${s.kills} |`
      );
    });
    lines.push('');

    lines.push('Kill matrix (`X` killed, `·` survived, `~` flaky, `!` scenario invalid on clean build, `E` LLM error):');
    lines.push('');
    lines.push('```');
    const idWidth = Math.max(...input.catalog.map((d) => d.id.length));
    lines.push(`${''.padEnd(idWidth)}  ${input.scenarioIds.map((_, i) => `S${i + 1}`.padEnd(4)).join('')}`);
    for (const d of input.catalog) {
      const row = input.scenarioIds.map((sid) => CELL_SYMBOL[m.matrix[d.id]?.[sid] ?? 'not_run'].padEnd(4)).join('');
      lines.push(`${d.id.padEnd(idWidth)}  ${row}`);
    }
    lines.push('```');
    lines.push('');
  }

  return lines.join('\n');
}

export function writeDefectReport(
  input: DefectReportInput,
  outputDir: string
): { jsonPath: string; mdPath: string } {
  fs.mkdirSync(outputDir, { recursive: true });
  const stamp = input.generatedAt.replace(/[:.]/g, '-');
  const jsonPath = path.join(outputDir, `defect-matrix-${stamp}.json`);
  const mdPath = path.join(outputDir, `defect-matrix-${stamp}.md`);
  fs.writeFileSync(jsonPath, JSON.stringify(input, null, 2));
  fs.writeFileSync(mdPath, buildDefectMarkdown(input));
  return { jsonPath, mdPath };
}
