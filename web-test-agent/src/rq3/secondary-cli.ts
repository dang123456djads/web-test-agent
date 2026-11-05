import * as fs from 'fs';
import * as path from 'path';
import { loadMatrix } from './analyze-load';
import { computeMasking, renderMaskingMarkdown } from './secondary';

// ============================================================
// RQ3 secondary analysis CLI – web-test-agent / src/rq3/secondary-cli.ts
//   npm run rq3:secondary -- --baseline <defect-matrix.json> --full-agent <defect-matrix.json> --out <folder>
//                            [--baseline-config baseline] [--full-config full-agent] [--title "<text>"]
// Both matrices come from `npm run defects` over the same scenarios. Reads
// stored files only; writes masking.json and masking.md into --out.
// ============================================================

export interface SecondaryArgs {
  baseline: string;
  fullAgent: string;
  out: string;
  baselineConfig: string;
  fullConfig: string;
  title?: string;
}

export function parseSecondaryArgs(argv: string[]): SecondaryArgs {
  const a: Partial<SecondaryArgs> = { baselineConfig: 'baseline', fullConfig: 'full-agent' };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${k}`);
      return argv[++i];
    };
    if (k === '--baseline') a.baseline = path.resolve(next());
    else if (k === '--full-agent') a.fullAgent = path.resolve(next());
    else if (k === '--out') a.out = path.resolve(next());
    else if (k === '--baseline-config') a.baselineConfig = next();
    else if (k === '--full-config') a.fullConfig = next();
    else if (k === '--title') a.title = next();
    else throw new Error(`Unknown argument: ${k}`);
  }
  if (!a.baseline || !a.fullAgent || !a.out) throw new Error('Usage: --baseline <matrix.json> --full-agent <matrix.json> --out <folder>');
  return a as SecondaryArgs;
}

export function runSecondary(args: SecondaryArgs, log: (l: string) => void = console.log) {
  const rel = (p: string) => path.relative(process.cwd(), p).replace(/\\/g, '/');
  const b = loadMatrix(args.baseline, args.baselineConfig);
  const f = loadMatrix(args.fullAgent, args.fullConfig);
  const result = computeMasking({ ...b, file: rel(b.file) }, { ...f, file: rel(f.file) });
  fs.mkdirSync(args.out, { recursive: true });
  fs.writeFileSync(path.join(args.out, 'masking.json'), JSON.stringify(result, null, 2) + '\n');
  fs.writeFileSync(path.join(args.out, 'masking.md'), renderMaskingMarkdown(result, args.title));
  log(
    `masked defects ${result.maskedDefects.length}, reverse ${result.reverseDefects.length}; pairs masked ${result.counts.masked}, both ${result.counts.both}, ` +
      `reverse ${result.counts.reverse}, not comparable ${result.counts.not_comparable}; masked kill kinds step ${result.maskedKillKinds.step} / assertion ${result.maskedKillKinds.assertion} -> ${rel(args.out)}/masking.{json,md}`
  );
  return result;
}

if (require.main === module) {
  try {
    runSecondary(parseSecondaryArgs(process.argv.slice(2)));
  } catch (err) {
    console.error(`rq3:secondary failed: ${String((err as any)?.message ?? err)}`);
    process.exit(1);
  }
}
