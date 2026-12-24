/**
 * E2E – element-loss operators on the real demo site (Chromium).
 * Proves that each condition is what the addendum says it is. Playwright drives the page
 * directly: self-healing is NOT run here, so nothing about the result of the experiment is seen.
 */

import * as path from 'path';
import { pathToFileURL } from 'url';
import { Browser, chromium, Page } from 'playwright';
import { applyCondition, Condition, CONTROLS, ControlId, newId, OPERATORS, touchedControls, twinKey } from '../../src/masking/operators';
import { ExperimentRunner } from '../../src/experiment/experiment-runner';
import { ExperimentScenario } from '../../src/experiment/types';

const URL = pathToFileURL(path.resolve(__dirname, '../../demo-site/index.html')).href;

/** Uses one control as a user would and returns what the page shows afterwards */
const LOGIN: ControlId[] = ['email', 'password', 'login-btn'];
async function useControl(page: Page, control: ControlId, id: string): Promise<string> {
  const sel = (c: string) => (c === control ? `#${id}` : `#${c}`);
  await page.fill(sel('email'), 'admin@example.com');
  await page.fill(sel('password'), 'password123');
  await page.click(sel('login-btn'));
  if (!LOGIN.includes(control)) {
    if (control.startsWith('about-back')) await page.click(sel('about-link'));
    if (control.startsWith('settings-back') || control.startsWith('profile')) await page.click(sel('settings-link'));
    if (control === 'profile-back-btn') await page.click(sel('profile-link'));
    if (control === 'role-select') await page.selectOption(sel(control), 'tester');
    else await page.click(sel(control));
  }
  return page.evaluate(() => ['login-page', 'dashboard-page', 'about-section', 'settings-section', 'profile-section', 'role-message']
    .filter((x) => document.getElementById(x)!.style.display === 'block')
    .concat(document.getElementById('counter-value')!.textContent!, location.hash).join(' '));
}

describe('element-loss operators on the demo site', () => {
  let browser: Browser;
  beforeAll(async () => { browser = await chromium.launch({ headless: true }); });
  afterAll(async () => { await browser.close(); });

  const open = async (condition: Condition | null) => {
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    await page.goto(URL);
    await applyCondition(page, condition);
    return page;
  };

  it.each(CONTROLS.map((c) => [c] as const))('%s: gone / dead look-alike / same function under a new id', async (control) => {
    const clean = await open(null);
    const expected = await useControl(clean, control, control);
    expect(await touchedControls(clean)).toContain(control);

    const missing = await open({ operator: 'missing', control });
    expect(await missing.locator(`#${control}, #${newId(control)}`).count()).toBe(0);

    const renamed = await open({ operator: 'renamed', control });
    expect(await renamed.locator(`#${control}`).count()).toBe(0);
    expect(await useControl(renamed, control, newId(control))).toBe(expected);

    const dead = await open({ operator: 'dead_twin', control });
    expect(await dead.locator(`#${control}`).count()).toBe(0);
    const look = (p: Page, id: string) => p.locator(`#${id}`).evaluate((el) => [el.tagName, el.className, el.textContent, ...['name', 'type', 'placeholder', 'aria-label', 'data-testid', 'href'].map((a) => el.getAttribute(a))].join('|'));
    expect(await look(dead, newId(control))).toBe(await look(clean, control));
    expect(await useControl(dead, control, newId(control))).not.toBe(expected); // it really is a defect
    const touched = await touchedControls(dead);
    expect(touched).toContain(twinKey(control));
    expect(touched).not.toContain(control);

    await Promise.all([clean, missing, renamed, dead].map((p) => p.close()));
  });

  it('a condition that cannot be applied stops the run', async () => {
    const page = await browser.newPage();
    await page.setContent('<p>another page</p>');
    await expect(applyCondition(page, { operator: 'missing', control: 'email' })).rejects.toThrow(/not found/);
    await expect(touchedControls(page)).rejects.toThrow(/lost its list/);
    await page.close();
  });

  it('through the experiment runner: passes on the clean page, stops at the changed control without healing', async () => {
    const step = (order: number, type: 'fill' | 'click', target: string, value?: string) => ({
      order, action: { id: `00000000-0000-4000-8000-00000000000${order}`, type, target_description: target, value }, targetDescription: target, value,
    });
    const scenario = {
      id: 'login', category: 'generated', mutation: null,
      testCase: {
        id: '00000000-0000-4000-8000-000000000000', name: 'login', description: 'login', startUrl: URL, preconditions: [],
        steps: [step(1, 'fill', '#email', 'admin@example.com'), step(2, 'fill', '#password', 'password123'), step(3, 'click', '#login-btn')],
        assertions: [{ type: 'element_visible', target: '#logout-btn', description: 'dashboard' }],
      },
    } as unknown as ExperimentScenario;
    const runner = new ExperimentRunner({ timeoutMs: 1000, retryCount: 1, stepDelayMs: 0, llmClient: null });
    const verdict = async (condition: Condition | null) => {
      let touched: string[] = [];
      const [r] = await runner.runScenario(scenario, ['baseline'], {
        prepare: (page) => applyCondition(page, condition),
        inspect: async (page) => { touched = await touchedControls(page); },
      });
      return [r.evaluation.verdict, r.execution.stepsCompleted, touched.join(' ')];
    };
    expect(await verdict(null)).toEqual(['PASS', 3, 'email password login-btn']);
    for (const operator of OPERATORS) expect(await verdict({ operator, control: 'login-btn' })).toEqual(['FAIL', 2, 'email password']);
  });
});
