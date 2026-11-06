/* eslint-disable no-console */
// ============================================================
// Ground-truth evaluation of the explorer – scripts/explore-ground-truth.ts
//   npx ts-node scripts/explore-ground-truth.ts [--out <file.json>]
// Serves each site of tests/fixtures/sites on 127.0.0.1 (an allowed origin,
// not an own site: read-only network, form submits not clicked), crawls it
// with fixed budgets, and scores the site map against its manifest
// (src/explorer/sitemap/ground-truth.ts). No LLM. Prints a table and every
// miss / extra / skip; writes the full result as JSON when --out is given.
// ============================================================

import * as fs from 'fs';
import * as path from 'path';
import { crawlSiteMap } from '../src/explorer/sitemap/crawler';
import { GroundTruthManifest, GroundTruthResult, resultTable, scoreSiteMap } from '../src/explorer/sitemap/ground-truth';
import { loadOriginPolicy } from '../src/safety/origin-policy';
import { serveFolder } from '../tests/helpers/static-server';

const ROOT = path.resolve(__dirname, '..');
export const SITES_DIR = path.join(ROOT, 'tests', 'fixtures', 'sites');
export const SITES = ['multipage', 'hidden-ui', 'danger'];
/** Fixed before the first run; the same for every site */
export const GROUND_TRUTH_BUDGETS = { maxPages: 20, maxDepth: 3, maxActions: 40, maxSeconds: 120, delayMs: 0 };

export async function evaluateSite(site: string): Promise<GroundTruthResult> {
  const dir = path.join(SITES_DIR, site);
  const manifest: GroundTruthManifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf-8'));
  const server = await serveFolder(dir, (req, res, url) => {
    const r = manifest.routes?.[url.pathname];
    if (r) {
      res.writeHead(302, { Location: r.redirect });
      res.end();
      return true;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
      return true;
    }
    return false;
  });
  try {
    const map = await crawlSiteMap(`${server.base}/${manifest.entry}`, { policy: loadOriginPolicy(ROOT, {}), budgets: GROUND_TRUTH_BUDGETS });
    return scoreSiteMap(map, manifest, server.base, server.hits);
  } finally {
    await server.close();
  }
}

async function main(): Promise<void> {
  const outIdx = process.argv.indexOf('--out');
  const results: GroundTruthResult[] = [];
  for (const s of SITES) results.push(await evaluateSite(s));
  console.log(resultTable(results));
  for (const r of results) {
    console.log(`\n## ${r.site} (stop: ${r.stopReason})`);
    console.log(`states ${r.states.recorded}, distinct URLs ${r.states.distinctUrls}, crawler duplicateStates ${r.states.crawlerDuplicateStates}, URL aliases: ${r.states.urlAliases.join('; ') || 'none'}`);
    for (const [k, v] of [['pages', r.pages], ['forms', r.forms], ['fields', r.fields], ['controls', r.controls]] as const) {
      if (v.missed.length || v.extra.length) console.log(`${k}: missed [${v.missed.join(', ')}] extra [${v.extra.join(', ')}]`);
    }
    if (r.pages.duplicates.length) console.log(`page duplicates: ${r.pages.duplicates.join(', ')}`);
    console.log(`expected skips ${r.skips.found}/${r.skips.expected}${r.skips.missing.length ? ` – missing: ${r.skips.missing.join('; ')}` : ''}`);
    for (const s of r.skips.all) console.log(`  skipped [${s.reason}] ${s.target} – ${s.detail}`);
    if (r.skips.unexpected.length) console.log(`unexpected skips: ${r.skips.unexpected.join('; ')}`);
    console.log(`forbidden requests received: ${r.safety.forbiddenHits.length ? r.safety.forbiddenHits.join(', ') : 'none'}`);
  }
  if (outIdx > 0) {
    fs.mkdirSync(path.dirname(path.resolve(process.argv[outIdx + 1])), { recursive: true });
    fs.writeFileSync(path.resolve(process.argv[outIdx + 1]), JSON.stringify({ budgets: GROUND_TRUTH_BUDGETS, results }, null, 2) + '\n');
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
