/**
 * Unit Tests – portable demo-site paths (src/experiment/project-paths.ts)
 * Scenario files use "{{DEMO_SITE}}"; the loader resolves it against the
 * checkout the code runs from.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import {
  DEMO_SITE_PLACEHOLDER,
  DEMO_SITE_URL,
  PROJECT_ROOT,
  resolveScenarioPlaceholders,
} from '../../src/experiment/project-paths';
import { ScenarioLoader } from '../../src/experiment/scenario-loader';

describe('project paths', () => {
  it('points at this checkout, whatever directory it is in', () => {
    expect(PROJECT_ROOT).toBe(path.resolve(__dirname, '../..'));
    expect(DEMO_SITE_URL).toBe(pathToFileURL(path.join(PROJECT_ROOT, 'demo-site', 'index.html')).href);
    expect(fs.existsSync(path.join(PROJECT_ROOT, 'demo-site', 'index.html'))).toBe(true);
  });

  it('replaces the placeholder in every string of a parsed scenario, against the given root', () => {
    const root = path.join(os.tmpdir(), 'some other checkout');
    const resolved = resolveScenarioPlaceholders(
      { testCase: { startUrl: `${DEMO_SITE_PLACEHOLDER}/index.html`, steps: [{ value: `${DEMO_SITE_PLACEHOLDER}/about.html` }] }, n: 1 },
      root
    );
    const base = pathToFileURL(path.join(root, 'demo-site')).href;
    expect(resolved).toEqual({ testCase: { startUrl: `${base}/index.html`, steps: [{ value: `${base}/about.html` }] }, n: 1 });
    expect(base).toContain('some%20other%20checkout');
  });

  it('library files carry the placeholder, not a machine path, and load as this checkout', () => {
    const file = path.join(PROJECT_ROOT, 'experiments/defects/reference-suite.json');
    const raw = fs.readFileSync(file, 'utf-8');
    expect(raw).not.toMatch(/NCKH_TestWeb/i);
    expect(raw).toContain(`"startUrl": "${DEMO_SITE_PLACEHOLDER}/index.html"`);

    const suite = ScenarioLoader.loadFromPath(file);
    expect(suite).toHaveLength(15);
    expect(new Set(suite.map((s) => s.testCase.startUrl))).toEqual(new Set([DEMO_SITE_URL]));
  });
});
