/**
 * Phase 5 Unit Tests – Seeded Defect Catalog integrity
 *
 * Guards the validity of the RQ3 defect set:
 *  - catalog size matches the proposal (20–30 defects), ids unique
 *  - every category is represented
 *  - catalog ↔ demo-site KNOWN_DEFECTS stay in sync
 *  - every defect names reference scenarios that exist in the suite
 */

import * as fs from 'fs';
import * as path from 'path';
import { DefectCategorySchema, SEEDED_DEFECTS, getDefect, selectDefects } from '../../src/defects/catalog';
import { ScenarioLoader } from '../../src/experiment/scenario-loader';

const ROOT = path.resolve(__dirname, '../..');
const DEMO_HTML = fs.readFileSync(path.join(ROOT, 'demo-site/index.html'), 'utf-8');
const SUITE_PATH = path.join(ROOT, 'experiments/defects/reference-suite.json');

function demoSiteDefectIds(): string[] {
  const match = DEMO_HTML.match(/const KNOWN_DEFECTS = \[([\s\S]*?)\];/);
  if (!match) throw new Error('KNOWN_DEFECTS not found in demo-site/index.html');
  return [...match[1].matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
}

describe('Seeded defect catalog', () => {
  it('has 20–30 defects with unique ids', () => {
    const ids = SEEDED_DEFECTS.map((d) => d.id);
    expect(ids.length).toBeGreaterThanOrEqual(20);
    expect(ids.length).toBeLessThanOrEqual(30);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('covers every defect category', () => {
    const used = new Set(SEEDED_DEFECTS.map((d) => d.category));
    for (const cat of DefectCategorySchema.options) {
      expect(used).toContain(cat);
    }
  });

  it('matches the defects implemented in demo-site/index.html', () => {
    expect([...demoSiteDefectIds()].sort()).toEqual(SEEDED_DEFECTS.map((d) => d.id).sort());
  });

  it('every defect id is actually checked in the demo-site script', () => {
    for (const d of SEEDED_DEFECTS) {
      expect(DEMO_HTML).toContain(`isDefect('${d.id}')`);
    }
  });

  it('every reference scenario exists in the reference suite', () => {
    const suiteIds = new Set(ScenarioLoader.loadFromPath(SUITE_PATH).map((s) => s.id));
    for (const d of SEEDED_DEFECTS) {
      for (const sid of d.referenceScenarios) {
        expect(suiteIds).toContain(sid);
      }
    }
  });

  it('reference suite is clean (no UI mutations) and uses unique ids', () => {
    const suite = ScenarioLoader.loadFromPath(SUITE_PATH);
    expect(suite.every((s) => s.mutation === null)).toBe(true);
    expect(new Set(suite.map((s) => s.id)).size).toBe(suite.length);
    expect(new Set(suite.map((s) => s.testCase.id)).size).toBe(suite.length);
  });
});

describe('selectDefects', () => {
  it('returns the whole catalog by default', () => {
    expect(selectDefects()).toHaveLength(SEEDED_DEFECTS.length);
  });

  it('filters by id and category', () => {
    expect(selectDefects(['logout_noop', 'empty_accepted']).map((d) => d.id).sort()).toEqual([
      'empty_accepted',
      'logout_noop',
    ]);
    expect(selectDefects(undefined, ['navigation']).every((d) => d.category === 'navigation')).toBe(true);
  });

  it('throws on unknown ids instead of silently shrinking the experiment', () => {
    expect(() => selectDefects(['empty_accepted', 'no_such_defect'])).toThrow(/no_such_defect/);
  });

  it('getDefect returns undefined for unknown ids', () => {
    expect(getDefect('empty_accepted')?.category).toBe('validation');
    expect(getDefect('nope')).toBeUndefined();
  });
});
