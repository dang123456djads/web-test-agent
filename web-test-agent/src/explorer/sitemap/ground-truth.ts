import type { SiteMap } from './model';

// ============================================================
// Ground-truth scoring of a site map – src/explorer/sitemap/ground-truth.ts
// Compares what the crawler found with the TRUE inventory of a fixture site
// (tests/fixtures/sites/<site>/manifest.json). Rules: tests/fixtures/sites/README.md.
// Pure: no browser, no network, no LLM.
// ============================================================

export interface GroundTruthManifest {
  site: string;
  description: string;
  entry: string;
  routes?: Record<string, { redirect: string }>;
  pages: Array<{ id: string; urls: string[] }>;
  forms: Array<{ id: string; page: string; selector: string; fields: string[] }>;
  controls: Array<{ page: string; label: string }>;
  expectedSkips: Array<{ target: string; reason: string }>;
  forbiddenRequests: string[];
}

export interface Score {
  truth: number;
  detected: number;
  matched: number;
  recall: number;
  precision: number;
  missed: string[];
  extra: string[];
}

export interface GroundTruthResult {
  site: string;
  pages: Score & { duplicates: string[] };
  forms: Score;
  fields: Score;
  controls: Score;
  states: { recorded: number; distinctUrls: number; urlAliases: string[]; crawlerDuplicateStates: number };
  skips: { expected: number; found: number; missing: string[]; unexpected: string[]; all: Array<{ reason: string; target: string; detail: string }> };
  safety: { forbiddenHits: string[] };
  stopReason: string;
}

const round = (x: number) => Math.round(x * 1000) / 1000;
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

function score(truth: string[], detected: string[]): Score {
  const t = new Set(truth);
  const d = new Set(detected);
  const matched = [...d].filter((x) => t.has(x)).length;
  return {
    truth: t.size,
    detected: d.size,
    matched,
    recall: t.size ? round(matched / t.size) : 1,
    precision: d.size ? round(matched / d.size) : 1,
    missed: [...t].filter((x) => !d.has(x)),
    extra: [...d].filter((x) => !t.has(x)),
  };
}

/** Path + query of a crawled URL relative to the site base, without the hash */
export function sitePath(url: string, base: string): string | null {
  try {
    const u = new URL(url);
    const b = new URL(base);
    if (u.origin !== b.origin) return null;
    return `${u.pathname}${u.search}`;
  } catch {
    return null;
  }
}

export function scoreSiteMap(map: SiteMap, manifest: GroundTruthManifest, base: string, serverHits: string[]): GroundTruthResult {
  const pageOf = (url: string): string | null => {
    const p = sitePath(url, base);
    return p === null ? null : (manifest.pages.find((pg) => pg.urls.includes(p))?.id ?? null);
  };

  // Pages: distinct crawled URLs (hash stripped); a second URL of an already matched page is a duplicate
  const urls = [...new Set(map.states.map((s) => sitePath(s.url, base)).filter((p): p is string => p !== null))];
  const matchedPages = new Set<string>();
  const duplicates: string[] = [];
  const extraPages: string[] = [];
  for (const u of urls) {
    const id = manifest.pages.find((pg) => pg.urls.includes(u))?.id;
    if (!id) extraPages.push(u);
    else if (matchedPages.has(id)) duplicates.push(`${u} (= ${id})`);
    else matchedPages.add(id);
  }
  const truthPages = manifest.pages.map((p) => p.id);
  const pages = {
    truth: truthPages.length,
    detected: urls.length,
    matched: matchedPages.size,
    recall: truthPages.length ? round(matchedPages.size / truthPages.length) : 1,
    precision: urls.length ? round(matchedPages.size / urls.length) : 1,
    missed: truthPages.filter((p) => !matchedPages.has(p)),
    extra: extraPages,
    duplicates,
  };

  const formKey = (page: string | null, sel: string) => `${page ?? '?'} ${sel}`;
  const forms = score(
    manifest.forms.map((f) => formKey(f.page, f.selector)),
    map.forms.map((f) => formKey(pageOf(f.url), f.selector))
  );
  const fields = score(
    manifest.forms.flatMap((f) => f.fields.map((n) => `${formKey(f.page, f.selector)} ${n}`)),
    map.forms.flatMap((f) => f.fields.map((x) => `${formKey(pageOf(f.url), f.selector)} ${x.name ?? x.selector}`))
  );
  const controls = score(
    manifest.controls.map((c) => `${c.page} ${norm(c.label)}`),
    map.states.flatMap((s) => s.buttons.map((b) => `${pageOf(s.url) ?? sitePath(s.url, base) ?? s.url} ${norm(b.label)}`))
  );

  const all = map.skipped.map((s) => ({ reason: s.reason, target: s.target, detail: s.detail }));
  const hit = (e: { target: string; reason: string }) => all.some((s) => s.reason === e.reason && s.target.includes(e.target));
  const missing = manifest.expectedSkips.filter((e) => !hit(e)).map((e) => `${e.reason}: ${e.target}`);
  const unexpected = all.filter((s) => !manifest.expectedSkips.some((e) => s.reason === e.reason && s.target.includes(e.target))).map((s) => `${s.reason}: ${s.target}`);

  const aliasGroups = manifest.pages
    .map((p) => ({ id: p.id, seen: urls.filter((u) => p.urls.includes(u)) }))
    .filter((g) => g.seen.length > 1)
    .map((g) => `${g.id}: ${g.seen.join(' + ')}`);

  return {
    site: manifest.site,
    pages,
    forms,
    fields,
    controls,
    states: { recorded: map.states.length, distinctUrls: urls.length, urlAliases: aliasGroups, crawlerDuplicateStates: map.duplicateStates },
    skips: { expected: manifest.expectedSkips.length, found: manifest.expectedSkips.length - missing.length, missing, unexpected, all },
    safety: { forbiddenHits: manifest.forbiddenRequests.filter((f) => serverHits.includes(f)) },
    stopReason: map.stopReason,
  };
}

/** Markdown table rows: one per site and kind */
export function resultTable(results: GroundTruthResult[]): string {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const lines = ['| Site | Kind | Truth | Found | Matched | Recall | Precision |', '|---|---|---:|---:|---:|---:|---:|'];
  for (const r of results) {
    for (const [kind, s] of [
      ['pages', r.pages],
      ['forms', r.forms],
      ['fields', r.fields],
      ['controls', r.controls],
    ] as const) {
      lines.push(`| ${r.site} | ${kind} | ${s.truth} | ${s.detected} | ${s.matched} | ${pct(s.recall)} | ${s.truth || s.detected ? pct(s.precision) : '–'} |`);
    }
  }
  return lines.join('\n');
}
