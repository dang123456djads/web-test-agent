import * as fs from 'fs';
import * as path from 'path';
import { analyzeSet, MatrixData, renderMarkdown, SetAnalysis } from './analyze';
import { loadMatrix, loadScenarioSets } from './analyze-load';
import { SPECS_ROOT } from './specs';

// ============================================================
// RQ3 analysis CLI – web-test-agent / src/rq3/analyze-cli.ts
//   npm run rq3:analyze -- --matrix <defect-matrix.json> [--matrix …] --scenarios <folder> --out <folder>
//                          [--config baseline] [--specs-root experiments/specs]
// Reads stored files only (no browser, no network) and writes JSON + MD
// per spec set, plus summary.md, into --out only. Each set is paired with
// the matrix that contains its accepted scenarios.
// ============================================================

export interface AnalyzeArgs {
  matrices: string[];
  scenarios: string;
  out: string;
  configuration: string;
  specsRoot: string;
}

export function parseAnalyzeArgs(argv: string[]): AnalyzeArgs {
  const a: Partial<AnalyzeArgs> & { matrices: string[] } = { matrices: [], configuration: 'baseline', specsRoot: SPECS_ROOT };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${k}`);
      return argv[++i];
    };
    if (k === '--matrix') a.matrices.push(path.resolve(next()));
    else if (k === '--scenarios') a.scenarios = path.resolve(next());
    else if (k === '--out') a.out = path.resolve(next());
    else if (k === '--config') a.configuration = next();
    else if (k === '--specs-root') a.specsRoot = path.resolve(next());
    else throw new Error(`Unknown argument: ${k}`);
  }
  if (a.matrices.length === 0 || !a.scenarios || !a.out) throw new Error('Usage: --matrix <file> [--matrix …] --scenarios <folder> --out <folder>');
  return a as AnalyzeArgs;
}

const safe = (name: string) => name.replace(/[^a-zA-Z0-9._-]+/g, '_');

export function runAnalyze(args: AnalyzeArgs, log: (l: string) => void = console.log): { analyses: SetAnalysis[]; messages: string[] } {
  const matrices: MatrixData[] = args.matrices.map((m) => loadMatrix(m, args.configuration));
  const { sets, messages } = loadScenarioSets(args.scenarios, args.specsRoot);
  const analyses: SetAnalysis[] = [];
  for (const set of sets) {
    const ids = new Set(set.units.flatMap((u) => u.scenarios).filter((s) => s.accepted && s.scenarioId).map((s) => s.scenarioId!));
    const best = matrices
      .map((m) => ({ m, overlap: m.scenarioIds.filter((id) => ids.has(id)).length }))
      .sort((x, y) => y.overlap - x.overlap)[0];
    if (!best || best.overlap === 0) {
      messages.push(`Spec set ${set.name}: no given matrix contains its scenarios, skipped`);
      continue;
    }
    analyses.push(analyzeSet(set, best.m));
  }
  fs.mkdirSync(args.out, { recursive: true });
  const rel = (p: string) => path.relative(process.cwd(), p).replace(/\\/g, '/');
  for (const a of analyses) {
    const stem = path.join(args.out, `rq3-analysis-${safe(a.set)}`);
    fs.writeFileSync(`${stem}.json`, JSON.stringify({ ...a, matrixFile: rel(a.matrixFile) }, null, 2) + '\n');
    fs.writeFileSync(`${stem}.md`, renderMarkdown({ ...a, matrixFile: rel(a.matrixFile) }));
    log(`${a.set}: DDR_union ${a.union.detected}/${a.union.total}; misses ${['M1', 'M2', 'M3', 'M4', 'M5'].map((l) => `${l} ${a.union.misses.filter((m) => m.label === l).length}`).join(', ')} -> ${rel(stem)}.{json,md}`);
  }
  const summary = [
    '# RQ3 analysis summary',
    '',
    `- Scenarios: \`${rel(args.scenarios)}\` · matrices: ${args.matrices.map((m) => `\`${rel(m)}\``).join(', ')} · configuration ${args.configuration}`,
    ...messages.map((m) => `- ${m}`),
    '',
    '| Spec set | DDR_union | DDR_per_generation (mean, min, max, n) | False-alarm rate | Valid-scenario rate | Kill kinds (step / assertion) | M1 | M2 | M3 | M4 | M5 |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    ...analyses.map((a) => {
      const g = a.ddrPerGeneration;
      const c = (l: string) => a.union.misses.filter((m) => m.label === l).length;
      return `| ${a.set} | ${a.union.detected}/${a.union.total} | ${g ? `${(g.mean * 100).toFixed(1)}%, ${(g.min * 100).toFixed(1)}%, ${(g.max * 100).toFixed(1)}%, ${g.n}` : '–'} | ${a.scenarios.falseAlarms}/${a.scenarios.run} | ${a.scenarios.valid}/${a.scenarios.run} | ${a.killKinds.step} / ${a.killKinds.assertion} | ${c('M1')} | ${c('M2')} | ${c('M3')} | ${c('M4')} | ${c('M5')} |`;
    }),
    '',
  ].join('\n');
  fs.writeFileSync(path.join(args.out, 'summary.md'), summary);
  for (const m of messages) log(m);
  return { analyses, messages };
}

if (require.main === module) {
  try {
    runAnalyze(parseAnalyzeArgs(process.argv.slice(2)));
  } catch (err) {
    console.error(`rq3:analyze failed: ${String((err as any)?.message ?? err)}`);
    process.exit(1);
  }
}
