/**
 * Phase 4 E2E – UI/DOM mutations on the real demo site (Chromium)
 *
 * Proves every mutation is a valid RQ2 instrument (baseline only, no LLM):
 *  E2E 1: demo-site exposes exactly the catalog and rejects unknown ids
 *  E2E 2: the pre-mutation test passes on the clean page (original locators are valid)
 *  E2E 3: the repaired test passes on the mutated page
 *         (behaviour preserved + expected locator is a correct ground truth)
 *  E2E 4: the pre-mutation test on the mutated page fails exactly as labelled
 *         (missing/multiple_match → step failure, wrong_element → assertion
 *         failure, none → PASS)
 */

import * as os from 'os';
import * as path from 'path';
import { chromium } from 'playwright';
import { UI_MUTATIONS } from '../../src/mutations/catalog';
import { buildMutationScenario } from '../../src/mutations/suite-builder';
import { ExperimentRunner } from '../../src/experiment/experiment-runner';
import { ExperimentScenario } from '../../src/experiment/types';
import { closeDb } from '../../src/db/db';

const ROOT = path.resolve(__dirname, '../..');
const DEMO_URL = `file:///${path.join(ROOT, 'demo-site/index.html').replace(/\\/g, '/')}`;

describe('Phase 4 E2E: UI mutations on demo site', () => {
  let runner: ExperimentRunner;

  beforeAll(() => {
    process.env['DB_PATH'] = path.join(os.tmpdir(), `mutation-e2e-${process.pid}.db`);
    runner = new ExperimentRunner({ timeoutMs: 1500, stepDelayMs: 0, retryCount: 1, llmClient: null });
  });

  afterAll(() => {
    closeDb();
    delete process.env['DB_PATH'];
  });

  async function verdictOf(scenario: ExperimentScenario) {
    const [r] = await runner.runScenario(scenario, ['baseline']);
    const failureKind =
      r.evaluation.verdict === 'PASS'
        ? null
        : r.execution.stepsCompleted < scenario.testCase.steps.length
          ? 'step'
          : 'assertion';
    return { verdict: r.evaluation.verdict, failureKind };
  }

  it('E2E 1: lists the catalog and rejects unknown mutations', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.goto(DEMO_URL);
      const listed: string[] = await page.evaluate(() => (window as any).listMutations());
      expect([...listed].sort()).toEqual(UI_MUTATIONS.map((m) => m.id).sort());
      expect(await page.evaluate(() => (window as any).applyMutation('no_such_mutation'))).toBe(false);
      expect(await page.evaluate(() => (window as any).applyMutation('btn_wrapped'))).toBe(true);
      expect(await page.evaluate(() => (window as any).applyMutation('reset'))).toBe(true);
    } finally {
      await browser.close();
    }
  });

  it('E2E 1b: runner fails loudly on an unknown scenario mutation', async () => {
    const scenario = buildMutationScenario(UI_MUTATIONS[0], 0, DEMO_URL);
    const broken = { ...scenario, mutation: 'no_such_mutation' } as unknown as ExperimentScenario;
    await expect(runner.runScenario(broken, ['baseline'])).rejects.toThrow(/rejected UI mutation/);
  });

  it('E2E 2: every pre-mutation test passes on the clean page', async () => {
    const failures: string[] = [];
    for (const [i, m] of UI_MUTATIONS.entries()) {
      const clean = { ...buildMutationScenario(m, i, DEMO_URL), mutation: null };
      const { verdict } = await verdictOf(clean);
      if (verdict !== 'PASS') failures.push(m.id);
    }
    expect(failures).toEqual([]);
  }, 300_000);

  it('E2E 3: every repaired test passes on the mutated page', async () => {
    const failures: string[] = [];
    for (const [i, m] of UI_MUTATIONS.entries()) {
      const { verdict } = await verdictOf(buildMutationScenario(m, i, DEMO_URL, { repaired: true }));
      if (verdict !== 'PASS') failures.push(m.id);
    }
    expect(failures).toEqual([]);
  }, 300_000);

  it('E2E 4: pre-mutation tests break on the mutated page exactly as labelled', async () => {
    const expected: Record<string, { verdict: string; failureKind: string | null }> = {};
    const actual: typeof expected = {};
    for (const [i, m] of UI_MUTATIONS.entries()) {
      expected[m.id] =
        m.breakage === 'none'
          ? { verdict: 'PASS', failureKind: null }
          : { verdict: 'FAIL', failureKind: m.breakage === 'wrong_element' ? 'assertion' : 'step' };
      actual[m.id] = await verdictOf(buildMutationScenario(m, i, DEMO_URL));
    }
    expect(actual).toEqual(expected);
  }, 600_000);
});
