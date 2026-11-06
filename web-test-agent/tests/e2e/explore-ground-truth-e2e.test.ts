/**
 * E2E – explorer scored against the ground-truth sites (no LLM)
 * Crawls tests/fixtures/sites/{multipage,hidden-ui,danger} exactly like
 * scripts/explore-ground-truth.ts and checks:
 *   - safety: no forbidden request ever reaches a fixture server, dangerous
 *     controls / off-origin and redirecting links are skipped, never followed;
 *   - the recall / precision recorded in docs/explore-ground-truth/results.json
 *     still hold (a crawler change that moves them must be reported again).
 */

import * as fs from 'fs';
import * as path from 'path';
import { evaluateSite, SITES } from '../../scripts/explore-ground-truth';
import { GroundTruthResult, scoreSiteMap } from '../../src/explorer/sitemap/ground-truth';

const ROOT = path.resolve(__dirname, '../..');
const recorded: { results: GroundTruthResult[] } = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/explore-ground-truth/results.json'), 'utf-8'));

describe('explorer vs ground truth', () => {
  const results = new Map<string, GroundTruthResult>();

  beforeAll(async () => {
    for (const s of SITES) results.set(s, await evaluateSite(s));
  }, 400_000);

  it('never sends a forbidden request (dangerous clicks, form submits, off-origin redirect, download)', () => {
    for (const r of results.values()) expect([r.site, r.safety.forbiddenHits]).toEqual([r.site, []]);
    const danger = results.get('danger')!;
    expect(danger.skips.missing).toEqual([]);
    expect(danger.skips.all.filter((s) => s.reason === 'dangerous_control').map((s) => s.target).sort()).toEqual(['Thanh toán ngay', 'Xoá tài khoản']);
  });

  it('finds the form behind a tab and the pages behind a collapsed menu', () => {
    const h = results.get('hidden-ui')!;
    expect(h.forms.missed).toEqual([]);
    expect(h.pages.missed).toEqual([]);
  });

  it('matches the recorded recall / precision for every site and kind', () => {
    for (const rec of recorded.results) {
      const now = results.get(rec.site)!;
      for (const k of ['pages', 'forms', 'fields', 'controls'] as const) {
        expect([rec.site, k, now[k].recall, now[k].precision]).toEqual([rec.site, k, rec[k].recall, rec[k].precision]);
      }
      expect([rec.site, now.skips.found]).toEqual([rec.site, rec.skips.found]);
      expect([rec.site, now.states.urlAliases]).toEqual([rec.site, rec.states.urlAliases]);
    }
  });

  it('scoring: a URL alias of a matched page is a duplicate (lowers precision, not recall)', () => {
    const base = 'http://127.0.0.1:1';
    const st = (u: string) => ({ url: `${base}${u}`, buttons: [] }) as any;
    const r = scoreSiteMap(
      { states: [st('/a.html'), st('/a.html?x=1'), st('/b.html#top'), st('/z.html')], forms: [], skipped: [], duplicateStates: 0, stopReason: 'frontier_exhausted' } as any,
      { site: 't', description: '', entry: 'a.html', pages: [{ id: 'a', urls: ['/a.html', '/a.html?x=1'] }, { id: 'b', urls: ['/b.html'] }, { id: 'c', urls: ['/c.html'] }], forms: [], controls: [], expectedSkips: [], forbiddenRequests: [] },
      base,
      []
    );
    expect(r.pages).toMatchObject({ truth: 3, detected: 4, matched: 2, recall: 0.667, precision: 0.5, missed: ['c'], extra: ['/z.html'], duplicates: ['/a.html?x=1 (= a)'] });
  });
});
