/* eslint-disable no-console */
import * as fs from 'fs';
import * as path from 'path';
import { crawlSiteMap, clampBudgets } from '../explorer/sitemap/crawler';
import type { SiteMap } from '../explorer/sitemap/model';
import { createDefaultLlmClient } from '../llm/default-client';
import { DEMO_SITE_URL } from '../experiment/project-paths';
import { generateProductTests, ProductMode } from './generate';

// ============================================================
// Product generator CLI – web-test-agent / src/product-gen/cli.ts
//   npm run product:generate -- --url <url|demo> [--mode heuristic|ai]
//   npm run product:generate -- --site-map reports/explore/<file>.json
//        [--test-data data.json] [--expected expected.json] [--max-llm-calls 2] [--out <dir>] [--site-key <name>]
// --site-key: folder name under the output root (default from the URL; a fixed name for local fixtures on random ports)
// heuristic (default) never calls an LLM. ai needs GEMINI_API_KEY and calls
// it through the budgeted client (--max-llm-calls, default 2: propose + repair).
// --test-data: {"#email": "...", "#password": "..."} supplied by the user.
// --expected: {"success": [assertions], "failure": [assertions]} supplied by the user.
// ============================================================

export interface ProductCliArgs {
  url: string | null;
  siteMap: string | null;
  mode: ProductMode;
  testData: string | null;
  expected: string | null;
  maxLlmCalls: number;
  out: string | null;
  siteKey: string | null;
}

export function parseProductArgs(argv: string[]): ProductCliArgs {
  const a: ProductCliArgs = { url: null, siteMap: null, mode: 'heuristic', testData: null, expected: null, maxLlmCalls: 2, out: null, siteKey: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${k}`);
      return argv[++i];
    };
    if (k === '--url') a.url = next();
    else if (k === '--site-map') a.siteMap = next();
    else if (k === '--mode') {
      const m = next();
      if (m !== 'heuristic' && m !== 'ai') throw new Error('--mode must be heuristic or ai');
      a.mode = m;
    } else if (k === '--test-data') a.testData = next();
    else if (k === '--expected') a.expected = next();
    else if (k === '--max-llm-calls') a.maxLlmCalls = Math.max(1, Math.min(10, Number(next()) || 2));
    else if (k === '--out') a.out = next();
    else if (k === '--site-key') {
      a.siteKey = next();
      if (!/^[A-Za-z0-9_.-]+$/.test(a.siteKey)) throw new Error('--site-key: letters, digits, _ . - only');
    }
    else throw new Error(`Unknown argument: ${k}`);
  }
  if (!a.url && !a.siteMap) throw new Error('Usage: --url <url|demo> | --site-map <file.json> [--mode heuristic|ai]');
  if (a.url === 'demo') a.url = DEMO_SITE_URL;
  return a;
}

async function main(): Promise<void> {
  const args = parseProductArgs(process.argv.slice(2));
  let map: SiteMap;
  if (args.siteMap) {
    const data = JSON.parse(fs.readFileSync(args.siteMap, 'utf-8'));
    map = data.siteMap ?? data;
  } else {
    map = await crawlSiteMap(args.url!, { budgets: clampBudgets({ maxPages: 5, maxDepth: 2, maxActions: 20, maxSeconds: 60, delayMs: 300 }) });
  }
  const llm = args.mode === 'ai' ? createDefaultLlmClient() : null;
  if (args.mode === 'ai' && !llm) throw new Error('mode ai needs GEMINI_API_KEY');
  const r = await generateProductTests(map, {
    mode: args.mode,
    llm,
    maxLlmCalls: args.maxLlmCalls,
    testData: args.testData ? JSON.parse(fs.readFileSync(args.testData, 'utf-8')) : undefined,
    expected: args.expected ? JSON.parse(fs.readFileSync(args.expected, 'utf-8')) : undefined,
    outRoot: args.out ?? undefined,
    siteKey: args.siteKey ?? undefined,
  });
  console.log(`${r.generatorVersion} (${r.mode}) on ${map.startUrl}, site map ${r.siteMapHash.slice(0, 12)}…, commit ${r.provenance.commit?.slice(0, 7) ?? '?'}${r.provenance.dirty ? ' (+ uncommitted changes)' : ''}`);
  console.log(`cases ${r.cases.length}: accepted ${r.cases.filter((c) => c.verdict.accepted).length}, runnable ${r.cases.filter((c) => c.verdict.runnable).length}, merged ${r.merged}`);
  for (const c of r.cases) {
    console.log(`  [${c.verdict.accepted ? (c.verdict.runnable ? 'OK ' : 'NR ') : 'REJ'}] (${c.verdict.oracleConfidence}) ${c.name}${c.verdict.accepted ? '' : ` – ${c.verdict.rejectionReason}`}`);
  }
  for (const s of r.skipped) console.log(`  skipped: ${s.reason}`);
  if (r.llm) console.log(`  llm: ${r.llm.calls} call(s), proposed ${r.llm.proposed}, accepted ${r.llm.accepted}, repaired ${r.llm.repaired}, renamed ${r.llm.renamed}${r.llm.error ? `, error ${r.llm.error}` : ''}`);
  if (r.outDir) console.log(`-> ${path.relative(process.cwd(), r.outDir).replace(/\\/g, '/')}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`product:generate failed: ${String((err as Error)?.message ?? err)}`);
    process.exit(1);
  });
}
