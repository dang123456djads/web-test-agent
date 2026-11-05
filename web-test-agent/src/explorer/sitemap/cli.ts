/* eslint-disable no-console */
import * as fs from 'fs';
import * as path from 'path';
import { crawlSiteMap, clampBudgets } from './crawler';
import { planTargets } from './planner';
import { ExploreBudgets } from './model';
import { DEMO_SITE_URL } from '../../experiment/project-paths';

// ============================================================
// Site-map CLI – web-test-agent / src/explorer/sitemap/cli.ts
//   npm run explore -- --url <url|demo> [--max-pages 10] [--max-depth 2]
//        [--max-actions 40] [--max-seconds 60] [--delay-ms 300] [--out <file.json>] [--quiet]
// Only origins allowed by docs/origin-allowlist.json. No LLM. Writes
// { siteMap, targets } to reports/explore/ (git-ignored) or --out.
// ============================================================

export function parseExploreArgs(argv: string[]): { url: string; budgets: ExploreBudgets; out: string | null; quiet: boolean } {
  let url = '';
  let out: string | null = null;
  let quiet = false;
  const b: Partial<ExploreBudgets> = {};
  const nums: Record<string, keyof ExploreBudgets> = {
    '--max-pages': 'maxPages',
    '--max-depth': 'maxDepth',
    '--max-actions': 'maxActions',
    '--max-seconds': 'maxSeconds',
    '--delay-ms': 'delayMs',
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${k}`);
      return argv[++i];
    };
    if (k === '--url') url = next();
    else if (k === '--out') out = next();
    else if (k === '--quiet') quiet = true;
    else if (nums[k]) b[nums[k]] = Number(next());
    else throw new Error(`Unknown argument: ${k}`);
  }
  if (!url) throw new Error('Usage: --url <url|demo> [--max-pages N] [--max-depth N] [--max-actions N] [--max-seconds N] [--delay-ms N] [--out file]');
  if (url === 'demo') url = DEMO_SITE_URL;
  return { url, budgets: clampBudgets(b), out, quiet };
}

async function main(): Promise<void> {
  const args = parseExploreArgs(process.argv.slice(2));
  const map = await crawlSiteMap(args.url, { budgets: args.budgets, onProgress: args.quiet ? undefined : (p) => console.log(`[${p.used.seconds}s] ${p.msg}`) });
  const targets = planTargets(map);
  const stamp = map.startedAt.replace(/[:.]/g, '-');
  const host = map.origin.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'file';
  const out = args.out ?? path.resolve('reports', 'explore', `${stamp}_${host}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ siteMap: map, targets }, null, 2) + '\n');
  console.log('');
  console.log(`Site map ${map.version}: ${map.startUrl}`);
  console.log(`  own site: ${map.ownSite}, read-only network: ${map.readOnlyNetwork}, stop: ${map.stopReason}`);
  console.log(`  pages ${map.used.pages}, states ${map.used.states}, duplicate states ${map.duplicateStates}, actions ${map.used.actions}, depth ${map.used.maxDepthReached}, time ${map.used.seconds}s`);
  console.log(`  requests ${map.requests.total} ${JSON.stringify(map.requests.byMethod)}, blocked ${map.requests.blocked}, robots.txt ${map.requests.robotsTxt}`);
  console.log(`  forms ${map.forms.length}:`);
  for (const f of map.forms) {
    console.log(`    [${f.classification.kind}] ${f.url} ${f.selector} (${f.fields.map((x) => `${x.type}${x.required ? '*' : ''}:${x.label ?? x.name ?? x.selector}`).join(', ')}) – ${f.classification.evidence.join('; ')}`);
  }
  console.log(`  skipped ${map.skipped.length}: ${Object.entries(map.skipped.reduce((a, s) => ({ ...a, [s.reason]: (a[s.reason] ?? 0) + 1 }), {} as Record<string, number>)).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  console.log(`  targets ${targets.length}:`);
  for (const t of targets) console.log(`    (${t.priority}${t.risks.length ? `; ${t.risks.join(', ')}` : ''}) ${t.requirement}`);
  console.log(`  coverage: ${map.coverage.elementsDiscovered} elements discovered`);
  console.log(`-> ${path.relative(process.cwd(), out).replace(/\\/g, '/')}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`explore failed: ${String((err as Error)?.message ?? err)}`);
    process.exit(1);
  });
}
