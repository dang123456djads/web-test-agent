/**
 * Phase 4 Unit Tests – UI/DOM mutation catalog integrity
 *
 *  - catalog size matches the proposal (20–30), ids unique, all kinds used
 *  - catalog ↔ demo-site MUTATIONS table stay in sync
 *  - experiments/mutations/mutation-suite.json is up to date with the builder
 *  - labels are self-consistent (controls do not change locators, etc.)
 */

import * as fs from 'fs';
import * as path from 'path';
import { MUTATION_IDS, MutationKindSchema, UI_MUTATIONS, getMutation } from '../../src/mutations/catalog';
import { buildMutationScenario, renderSuiteJson, SUITE_PATH } from '../../src/mutations/suite-builder';
import { MutationTypeSchema } from '../../src/experiment/types';

const ROOT = path.resolve(__dirname, '../..');
const DEMO_HTML = fs.readFileSync(path.join(ROOT, 'demo-site/index.html'), 'utf-8');

function demoSiteMutationIds(): string[] {
  const block = DEMO_HTML.match(/const MUTATIONS = \{([\s\S]*?)\n    \};/);
  if (!block) throw new Error('MUTATIONS table not found in demo-site/index.html');
  return [...block[1].matchAll(/^ {6}([a-z0-9_]+): function/gm)].map((m) => m[1]);
}

describe('UI mutation catalog', () => {
  it('has 20–30 mutations with unique ids matching MUTATION_IDS', () => {
    const ids = UI_MUTATIONS.map((m) => m.id);
    expect(ids.length).toBeGreaterThanOrEqual(20);
    expect(ids.length).toBeLessThanOrEqual(30);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual([...MUTATION_IDS].sort());
  });

  it('uses every mutation kind', () => {
    const kinds = new Set(UI_MUTATIONS.map((m) => m.kind));
    for (const k of MutationKindSchema.options) expect(kinds).toContain(k);
  });

  it('matches the mutations implemented in demo-site/index.html', () => {
    expect(demoSiteMutationIds().sort()).toEqual([...MUTATION_IDS].sort());
  });

  it('controls keep their locators; every other case changes at least one', () => {
    for (const m of UI_MUTATIONS) {
      const changes = Object.values(m.steps);
      if (m.expectation === 'control') {
        expect(m.breakage).toBe('none');
        expect(changes.every((c) => c!.original === c!.expected)).toBe(true);
      } else {
        expect(m.breakage).not.toBe('none');
        expect(changes.some((c) => c!.original !== c!.expected)).toBe(true);
      }
    }
  });

  it('every listed step belongs to the mutation flow', () => {
    UI_MUTATIONS.forEach((m, i) => {
      const scenario = buildMutationScenario(m, i, 'file:///tmp/index.html');
      const locators = scenario.testCase.steps.map((s) => s.locator);
      for (const change of Object.values(m.steps)) {
        expect(locators).toContain(change!.original);
      }
    });
  });

  it('accepts both legacy M10 types and catalog ids as ExperimentScenario.mutation', () => {
    expect(MutationTypeSchema.parse('id')).toBe('id');
    expect(MutationTypeSchema.parse('btn_wrapped')).toBe('btn_wrapped');
    expect(MutationTypeSchema.parse(null)).toBeNull();
    expect(() => MutationTypeSchema.parse('nope')).toThrow();
    expect(getMutation('nope')).toBeUndefined();
  });
});

describe('mutation suite JSON', () => {
  it('is in sync with the catalog (run `npm run mutations:build` after editing it)', () => {
    expect(fs.readFileSync(SUITE_PATH, 'utf-8').replace(/\r\n/g, '\n')).toBe(renderSuiteJson());
  });

  it('repaired variant swaps exactly the listed step locators', () => {
    const m = getMutation('inputs_reordered')!;
    const original = buildMutationScenario(m, 0, 'file:///tmp/index.html');
    const repaired = buildMutationScenario(m, 0, 'file:///tmp/index.html', { repaired: true });
    expect(original.testCase.steps.map((s) => s.locator)).toEqual([
      '#login-page input:nth-of-type(1)',
      '#login-page input:nth-of-type(2)',
      '#login-btn',
    ]);
    expect(repaired.testCase.steps.map((s) => s.locator)).toEqual(['#email', '#password', '#login-btn']);
    expect(original.expectedSelectors).toEqual({ '1': '#email', '2': '#password', '3': '#login-btn' });
  });
});
