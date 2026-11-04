/**
 * Unit Tests – RQ3 frozen specifications (experiments/specs/demo-site)
 * Shape and rules of the spec files; the clean-build oracle check itself
 * is `npm run specs:check` (Playwright).
 */

import * as fs from 'fs';
import * as path from 'path';
import { expectedOutcomesText, loadSpecs, specHash, validCredentials } from '../../src/rq3/specs';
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
