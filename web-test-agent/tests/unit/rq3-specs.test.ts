/**
 * Unit Tests – RQ3 frozen specifications (experiments/specs/demo-site)
 * Shape and rules of the spec files; the clean-build oracle check itself
 * is `npm run specs:check` (Playwright).
 */

import * as fs from 'fs';
import * as path from 'path';
import { expectedOutcomesText, loadSpecs, SPEC_SETS, specHash, validCredentials } from '../../src/rq3/specs';
import { DEMO_SITE_URL } from '../../src/experiment/project-paths';
import { SEEDED_DEFECTS } from '../../src/defects/catalog';

const DIR = path.resolve(__dirname, '../../experiments/specs/demo-site');
const specs = loadSpecs(DIR);

describe('demo-site-v1 specifications', () => {
  it('has one spec per feature, all of one version', () => {
    expect(specs.map((s) => s.spec.id)).toEqual(['counter', 'login', 'logout', 'navigation', 'role-selection']);
    expect(new Set(specs.map((s) => s.spec.specVersion))).toEqual(new Set(['demo-site-v1']));
  });

  it('starts on this checkout\'s demo site', () => {
    for (const { spec } of specs) expect(spec.startUrl).toBe(DEMO_SITE_URL);
  });

  it('gives the generator valid credentials in the RQ1 test-data format', () => {
    for (const { spec } of specs) {
      expect(validCredentials(spec.testData)).toEqual({ email: 'admin@example.com', password: 'password123' });
    }
  });

  it('has no CSS selectors in what the generator sees', () => {
    const selector = /(^|\s)[#.][a-z][\w-]*-(btn|link|page|section|select|value|message)\b|\[[a-z-]+=|\b(getBy|locator\()/i;
    for (const { spec } of specs) {
      for (const text of [spec.requirement, spec.testData, ...spec.expectedOutcomes]) {
        expect(text).not.toMatch(selector);
      }
    }
  });

  it('checks every expected outcome on the clean build (verification covers each one)', () => {
    for (const { spec } of specs) {
      const covered = new Set((spec.verification ?? []).map((v) => v.outcome));
      expect([...covered].sort((a, b) => a - b)).toEqual(spec.expectedOutcomes.map((_, i) => i));
    }
  });

  it('never names a seeded defect', () => {
    const ids = SEEDED_DEFECTS.map((d) => d.id);
    expect(ids.length).toBeGreaterThan(0);
    for (const file of fs.readdirSync(DIR)) {
      const raw = fs.readFileSync(path.join(DIR, file), 'utf-8');
      for (const id of ids) expect(raw).not.toContain(id);
    }
  });

  it('joins the expected outcomes into the EXPECTED OUTCOMES text', () => {
    const login = specs.find((s) => s.spec.id === 'login')!.spec;
    expect(expectedOutcomesText(login).split('\n')).toEqual(login.expectedOutcomes);
  });

  it('hashes the content independently of CRLF / LF checkouts', () => {
    expect(specHash('{\r\n  "a": 1\r\n}\r\n')).toBe(specHash('{\n  "a": 1\n}\n'));
    expect(specs.every((s) => /^[0-9a-f]{64}$/.test(s.hash))).toBe(true);
  });
});

describe('demo-site-vague-v1 specifications', () => {
  const VAGUE = path.resolve(__dirname, '../../experiments/specs/demo-site-vague');
  const vague = loadSpecs(VAGUE);

  it('covers the same five features as the detailed set, in its own version', () => {
    expect(SPEC_SETS.vague).toBe(VAGUE);
    expect(vague.map((s) => s.spec.id)).toEqual(specs.map((s) => s.spec.id));
    expect(new Set(vague.map((s) => s.spec.specVersion))).toEqual(new Set(['demo-site-vague-v1']));
  });

  it('has only id, a one-sentence requirement, testData and empty expectedOutcomes', () => {
    for (const file of fs.readdirSync(VAGUE)) {
      const raw = JSON.parse(fs.readFileSync(path.join(VAGUE, file), 'utf-8'));
      expect(Object.keys(raw).sort()).toEqual(['expectedOutcomes', 'id', 'requirement', 'specVersion', 'testData']);
      expect(raw.expectedOutcomes).toBe('');
      expect(raw.requirement.trim().split(/[.!?]\s/).length).toBe(1);
      expect(validCredentials(raw.testData)).toEqual({ email: 'admin@example.com', password: 'password123' });
    }
    for (const { spec } of vague) {
      expect(spec.expectedOutcomes).toEqual([]);
      expect(expectedOutcomesText(spec)).toBe('');
      expect(spec.startUrl).toBe(DEMO_SITE_URL);
    }
  });

  it('copies no outcome wording from the detailed specs', () => {
    const quoted = specs.flatMap(({ spec }) => spec.expectedOutcomes.flatMap((o) => [...o.matchAll(/"([^"]+)"/g)].map((m) => m[1])));
    expect(quoted.length).toBeGreaterThan(10);
    for (const file of fs.readdirSync(VAGUE)) {
      const raw = fs.readFileSync(path.join(VAGUE, file), 'utf-8');
      for (const q of quoted) expect(raw).not.toContain(q);
    }
  });

  it('never names a seeded defect', () => {
    for (const file of fs.readdirSync(VAGUE)) {
      const raw = fs.readFileSync(path.join(VAGUE, file), 'utf-8');
      for (const d of SEEDED_DEFECTS) expect(raw).not.toContain(d.id);
    }
  });
});

