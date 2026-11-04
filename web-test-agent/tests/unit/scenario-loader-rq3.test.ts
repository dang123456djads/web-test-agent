/**
 * Unit Tests – loading the RQ3 generation layout for defect runs
 * experiments/generated-rq3/<specVersion>/<specId>/r<n>/{<id>.json, <id>.meta.json, _run.meta.json}
 */

import * as fs from 'fs';
import * as path from 'path';
import { ScenarioLoader } from '../../src/experiment/scenario-loader';
import { loadDefectScenarios } from '../../src/defects/cli';
import { uniqueTempDir } from '../helpers/temp-dir';

const ROOT = path.resolve(__dirname, '../..');
const template = ScenarioLoader.loadFromPath(path.join(ROOT, 'experiments/external-scenarios'))[0];

function writeLayout(): { root: string; versionDir: string } {
  const root = uniqueTempDir('rq3-layout');
  const versionDir = path.join(root, 'demo-site-v1');
  const put = (rel: string, body: unknown) => {
    const file = path.join(versionDir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body));
  };
  const scenario = (id: string) => ({ ...template, id, category: 'generated', mutation: null });
  put('_runs.jsonl', '{"status":"completed"}\n');
  put('login/r1/gen-login-1.json', scenario('gen-login-1'));
  put('login/r1/gen-login-1.meta.json', { model: 'x' });
  put('login/r1/_run.meta.json', { status: 'completed' });
  put('counter/r2/gen-counter-1.json', scenario('gen-counter-1'));
  put('counter/r2/gen-counter-2.json', scenario('gen-counter-2'));
  put('counter/r2/_run.meta.json', { status: 'completed' });
  // An unfinished attempt must never be loaded
  put('navigation/r1.partial/gen-partial.json', scenario('gen-partial'));
  return { root, versionDir };
}

describe('ScenarioLoader on the RQ3 layout', () => {
  it('keeps the old flat behaviour by default (nested folders are not read)', () => {
    const { root, versionDir } = writeLayout();
    try {
      expect(ScenarioLoader.loadFromPath(versionDir)).toEqual([]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('recursive: loads every finished unit and skips sidecars, run metas, run logs and .partial folders', () => {
    const { root, versionDir } = writeLayout();
    try {
      const ids = ScenarioLoader.loadFromPath(versionDir, { recursive: true }).map((s) => s.id).sort();
      expect(ids).toEqual(['gen-counter-1', 'gen-counter-2', 'gen-login-1']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('recursive gives the same result as before on a flat folder and on a single file', () => {
    for (const p of ['experiments/external-scenarios', 'experiments/defects/reference-suite.json']) {
      const abs = path.join(ROOT, p);
      expect(ScenarioLoader.loadFromPath(abs, { recursive: true })).toEqual(ScenarioLoader.loadFromPath(abs));
    }
  });
});

describe('defect run loader', () => {
  it('reads the nested generated-rq3 layout', () => {
    const { root, versionDir } = writeLayout();
    try {
      expect(loadDefectScenarios(versionDir).map((s) => s.id).sort()).toEqual(['gen-counter-1', 'gen-counter-2', 'gen-login-1']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps the pilot default (the reference suite file) unchanged', () => {
    const file = path.join(ROOT, 'experiments/defects/reference-suite.json');
    expect(loadDefectScenarios(file)).toEqual(ScenarioLoader.loadFromPath(file));
    expect(loadDefectScenarios(file)).toHaveLength(15);
  });
});
