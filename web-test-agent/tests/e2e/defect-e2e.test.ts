/**
 * Phase 5 E2E – Seeded defects on the real demo site (Chromium)
 *
 * Proves the defect set is a valid RQ3 instrument:
 *  E2E 1: demo-site rejects unknown defect ids and exposes the full catalog
 *  E2E 2: every hand-written reference scenario passes on the clean build
 *  E2E 3: every seeded defect is killed by its reference scenario(s)
 *         (i.e. no defect is "equivalent" / undetectable)
 *
 * Runs the baseline configuration only – no LLM calls.
 */

import * as os from 'os';
import * as path from 'path';
import { chromium } from 'playwright';
import { SEEDED_DEFECTS } from '../../src/defects/catalog';
import { ExperimentRunner } from '../../src/experiment/experiment-runner';
import { ScenarioLoader } from '../../src/experiment/scenario-loader';
import { ExperimentScenario } from '../../src/experiment/types';
import { closeDb } from '../../src/db/db';

const ROOT = path.resolve(__dirname, '../..');
const DEMO_URL = `file:///${path.join(ROOT, 'demo-site/index.html').replace(/\\/g, '/')}`;
const SUITE = ScenarioLoader.loadFromPath(path.join(ROOT, 'experiments/defects/reference-suite.json')).map(
  (s): ExperimentScenario => ({ ...s, testCase: { ...s.testCase, startUrl: DEMO_URL } })
);
const byId = new Map(SUITE.map((s) => [s.id, s]));

describe('Phase 5 E2E: seeded defects on demo site', () => {
  let runner: ExperimentRunner;

  beforeAll(() => {
    // ExperimentRunner clears locator_memory – keep that away from the dev DB
    process.env['DB_PATH'] = path.join(os.tmpdir(), `defect-e2e-${process.pid}.db`);
    runner = new ExperimentRunner({ timeoutMs: 2000, stepDelayMs: 0, llmClient: null });
  });

  afterAll(() => {
    closeDb();
    delete process.env['DB_PATH'];
  });

  it('E2E 1: rejects unknown defect ids and lists the catalog', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.goto(DEMO_URL);
      const listed = await page.evaluate(() => (window as any).listDefects());
      expect([...listed].sort()).toEqual(SEEDED_DEFECTS.map((d) => d.id).sort());
      expect(await page.evaluate(() => (window as any).applyDefect('no_such_defect'))).toBe(false);
      expect(await page.evaluate(() => (window as any).applyDefect('empty_accepted'))).toBe(true);
      expect(await page.evaluate(() => (window as any).applyDefect('none'))).toBe(true);
    } finally {
      await browser.close();
    }
  });

  it('E2E 1b: runner fails loudly on an unknown defect id', async () => {
    await expect(runner.runScenario(SUITE[0], ['baseline'], { defect: 'no_such_defect' })).rejects.toThrow(
      /rejected seeded defect/
    );
  });

  it('E2E 2: every reference scenario passes on the clean build', async () => {
    const failures: string[] = [];
    for (const scenario of SUITE) {
      const [result] = await runner.runScenario(scenario, ['baseline']);
      if (result.evaluation.verdict !== 'PASS') failures.push(scenario.id);
    }
    expect(failures).toEqual([]);
  }, 300_000);

  it('E2E 2b: LLM-generated scenario without step.locator replays on baseline', async () => {
    const [generated] = ScenarioLoader.loadFromPath(
      path.join(ROOT, 'experiments/generated/8a34b481-1932-43d8-9ae7-6fc28d1b2fec.json')
    );
    expect(generated.testCase.steps.some((s) => !s.locator)).toBe(true);
    const scenario = { ...generated, testCase: { ...generated.testCase, startUrl: DEMO_URL } };
    const [clean] = await runner.runScenario(scenario, ['baseline']);
    expect(clean.evaluation.verdict).toBe('PASS');
    const [defective] = await runner.runScenario(scenario, ['baseline'], { defect: 'email_not_checked' });
    expect(defective.evaluation.verdict).toBe('FAIL');
  }, 60_000);

  it('E2E 2c: baseline and full-agent judge element_text on a hidden element the same way', async () => {
    // Text-only oracle: the hidden-but-populated case is exactly where the
    // old full-agent evaluator (no visibility check) diverged from baseline.
    const base = byId.get('ref-role-select')!;
    const scenario: ExperimentScenario = {
      ...base,
      testCase: { ...base.testCase, assertions: base.testCase.assertions.filter((a) => a.type === 'element_text') },
    };
    expect(scenario.testCase.assertions).toHaveLength(1);

    const clean = await runner.runScenario(scenario, ['baseline', 'full-agent']);
    expect(clean.map((r) => r.evaluation.verdict)).toEqual(['PASS', 'PASS']);

    // role_message_hidden leaves the confirmation hidden; with a hidden
    // element that still holds the expected text, both must FAIL.
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.goto(DEMO_URL);
      const { evaluateTestAssertion } = await import('../../src/generator/replay');
      await page.evaluate(() => {
        const el = document.getElementById('role-message')!;
        el.textContent = 'Đã chọn vai trò: tester';
        el.style.display = 'none';
      });
      const res = await evaluateTestAssertion(scenario.testCase.assertions[0], page);
      expect(res.passed).toBe(false);
    } finally {
      await browser.close();
    }

    const defective = await runner.runScenario(scenario, ['baseline', 'full-agent'], { defect: 'role_message_hidden' });
    expect(defective.map((r) => r.evaluation.verdict)).toEqual(['FAIL', 'FAIL']);
  }, 120_000);

  it('E2E 3: every seeded defect is killed by its reference scenarios', async () => {
    const survivors: string[] = [];
    for (const defect of SEEDED_DEFECTS) {
      for (const sid of defect.referenceScenarios) {
        const [result] = await runner.runScenario(byId.get(sid)!, ['baseline'], { defect: defect.id });
        expect(result.defect).toBe(defect.id);
        if (result.evaluation.verdict === 'PASS') survivors.push(`${defect.id} ⟵ ${sid}`);
      }
    }
    expect(survivors).toEqual([]);
  }, 600_000);
});
