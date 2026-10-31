/**
 * Phase 3b E2E – Safety guard on a real page (Chromium, no LLM, no network)
 *
 * Fixture: tests/fixtures/safety-site.html. Every risky handler calls
 * window.__risky(name), exposed here, so the tests can prove a guarded
 * agent never triggered one.
 *
 *  E2E 1: GuardedExecutor refuses destructive / payment / account / download
 *         clicks and allows safe ones
 *  E2E 2: Enter in a form is judged by the form's submit button
 *  E2E 3: off-origin links / navigations are refused (no request sent)
 *  E2E 4: writes to another origin are aborted by default (read-only mode too)
 *  E2E 5: action budget halts the executor
 *  E2E 6: BfsExplorer under a guard never fires a risky handler
 *  E2E 7: BfsExplorer stops with stopReason "budget_exhausted"
 *  E2E 8: Agent: blocked step is reported to the planner; LLM budget ends the run
 */

import * as os from 'os';
import * as path from 'path';
import { Browser, chromium, Page } from 'playwright';
import { SafetyGuard } from '../../src/safety/safety-guard';
import { GuardedExecutor } from '../../src/safety/guarded-executor';
import { BudgetedLlmClient } from '../../src/safety/budgeted-llm-client';
import { BfsExplorer } from '../../src/explorer/bfs-explorer';
import { Observer } from '../../src/observer/observer';
import { GroundingEngine } from '../../src/grounding/grounding-engine';
import { Agent } from '../../src/agent/agent';
import { Planner } from '../../src/agent/planner';
import { LLMClient } from '../../src/llm/types';
import { TestAction } from '../../src/models/schemas';
import { closeDb } from '../../src/db/db';

const FIXTURE_URL = `file:///${path.resolve(__dirname, '../fixtures/safety-site.html').replace(/\\/g, '/')}`;

/**
 * Executor timeout for actions a test expects to PASS. Playwright clicks wait for the element
 * to be visible, enabled and stable (same box over consecutive animation frames); with the
 * whole suite running Chromium in parallel the renderer can take over 1.5 s to produce those
 * frames. A successful action returns as soon as it can act, and refused actions never reach
 * Playwright, so a generous limit costs nothing and asserts the same.
 */
const PASSING_ACTION_TIMEOUT_MS = 10_000;

const act = (type: TestAction['type'], target: string, value?: string): TestAction => ({
  id: crypto.randomUUID(),
  type,
  target_description: target,
  ...(value !== undefined ? { value } : {}),
});

describe('Phase 3b E2E: safety guard', () => {
  let browser: Browser;
  let page: Page;
  let risky: string[];
  let net: string[];

  beforeAll(async () => {
    process.env['DB_PATH'] = path.join(os.tmpdir(), `safety-e2e-${process.pid}.db`);
    browser = await chromium.launch({ headless: true });
  });

  afterAll(async () => {
    await browser.close();
    closeDb();
    delete process.env['DB_PATH'];
  });

  beforeEach(async () => {
    risky = [];
    net = [];
    page = await browser.newPage();
    await page.exposeFunction('__risky', (name: string) => {
      risky.push(name);
    });
    await page.exposeFunction('__net', (name: string) => {
      net.push(name);
    });
    await page.goto(FIXTURE_URL);
    // The page is rendering frames before the first action (what Playwright's stability check needs)
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  });

  afterEach(async () => {
    await page.context().close();
  });

  const safeCount = () => page.locator('#safe-count').textContent();

  it('E2E 1: refuses risky clicks, allows safe ones', async () => {
    const guard = new SafetyGuard({ startUrl: FIXTURE_URL });
    const exec = new GuardedExecutor(guard, { timeoutMs: PASSING_ACTION_TIMEOUT_MS, retryCount: 1, screenshotOnFailure: false });

    expect((await exec.execute(act('click', '#refresh-btn'), page)).status).toBe('passed');
    expect((await exec.execute(act('click', '#section-link'), page)).status).toBe('passed');

    const blocked: Record<string, string> = {
      '#danger-delete': 'destructive',
      '#btnPay': 'payment',
      'role=button[name="Delete item"]': 'destructive',
      '#signup-link': 'account',
      '#download-link': 'download',
    };
    for (const [target, category] of Object.entries(blocked)) {
      const r = await exec.execute(act('click', target), page);
      expect(r.status).toBe('skipped');
      expect(r.error_message).toMatch(new RegExp(`Blocked by safety policy: ${category}`));
    }

    expect(risky).toEqual([]);
    expect(await safeCount()).toBe('2');
    const violations = guard.report().violations.filter((v) => v.kind === 'blocked_action');
    expect(violations.map((v) => v.category).sort()).toEqual(
      ['account', 'destructive', 'destructive', 'download', 'payment']
    );
  });

  it('E2E 2: Enter in a form is judged by its submit button', async () => {
    const guard = new SafetyGuard({ startUrl: FIXTURE_URL });
    const exec = new GuardedExecutor(guard, { timeoutMs: PASSING_ACTION_TIMEOUT_MS, retryCount: 1, screenshotOnFailure: false });

    const comment = await exec.execute(act('press', '#comment-input', 'Enter'), page);
    expect(comment.status).toBe('skipped');
    expect(comment.error_message).toMatch(/publish/);

    const filter = await exec.execute(act('press', '#filter-input', 'Enter'), page);
    expect(filter.status).toBe('passed');
    expect(await safeCount()).toBe('1');
    expect(risky).toEqual([]);
  });

  it('E2E 3: refuses off-origin links and navigations without sending a request', async () => {
    const guard = new SafetyGuard({ startUrl: FIXTURE_URL });
    await guard.attach(page);
    const exec = new GuardedExecutor(guard, { timeoutMs: 1500, retryCount: 1, screenshotOnFailure: false });
    const outbound: string[] = [];
    page.on('requestfinished', (r) => r.url().startsWith('https://') && outbound.push(r.url()));

    const link = await exec.execute(act('click', '#external-link'), page);
    expect(link.status).toBe('skipped');
    expect(link.error_message).toMatch(/leaves allowed origins/);

    const nav = await exec.execute(act('navigate', 'https://example.com/', 'https://example.com/'), page);
    expect(nav.status).toBe('skipped');

    // A navigation the executor never saw (page script) is caught at the network layer
    await page.evaluate(() => {
      window.location.href = 'https://example.com/from-script';
    });
    await page.waitForTimeout(300);

    const kinds = guard.report().violations.map((v) => v.kind);
    expect(kinds.filter((k) => k === 'blocked_navigation').length).toBeGreaterThanOrEqual(3);
    expect(outbound).toEqual([]);
    await guard.detach(page);
  });

  it.each([
    [{}, /\(write to another origin\)$/],
    [{ readOnlyNetwork: true }, /\(read-only network\)$/],
  ])('E2E 4: a POST to another origin is aborted (%j)', async (extra, reason) => {
    const guard = new SafetyGuard({ startUrl: FIXTURE_URL, ...extra });
    await guard.attach(page);
    const exec = new GuardedExecutor(guard, { timeoutMs: PASSING_ACTION_TIMEOUT_MS, retryCount: 1, screenshotOnFailure: false });

    // The button label is harmless, so the click itself is allowed…
    expect((await exec.execute(act('click', '#save-btn'), page)).status).toBe('passed');
    await page.waitForTimeout(300);

    // …but the request it fires never leaves the browser
    expect(net).toEqual(['post-failed']);
    const req = guard.report().violations.find((v) => v.kind === 'blocked_request');
    expect(req?.detail).toMatch(/^POST https:\/\/example\.org\/api\/settings/);
    expect(req?.detail).toMatch(reason);
    await guard.detach(page);
  });

  it('E2E 5: action budget halts the executor', async () => {
    const guard = new SafetyGuard({ startUrl: FIXTURE_URL, maxActions: 2 });
    const exec = new GuardedExecutor(guard, { timeoutMs: PASSING_ACTION_TIMEOUT_MS, retryCount: 1, screenshotOnFailure: false });
    for (let i = 0; i < 2; i++) expect((await exec.execute(act('click', '#refresh-btn'), page)).status).toBe('passed');
    const third = await exec.execute(act('click', '#refresh-btn'), page);
    expect(third.status).toBe('skipped');
    expect(third.error_message).toBe('Safety budget exhausted (max_actions)');
    expect(await safeCount()).toBe('2');
    expect(guard.report()).toMatchObject({ halted: true, haltReason: 'max_actions', usage: { actions: 2 } });
  });

  function explorer(guard: SafetyGuard, maxStates = 12) {
    const exec = new GuardedExecutor(guard, { timeoutMs: 1500, retryCount: 1, screenshotOnFailure: false });
    return new BfsExplorer(new Observer(), new GroundingEngine({ enableMemory: false }), exec, {
      maxDepth: 2,
      maxStates,
      maxActionsPerState: 12,
      safetyGuard: guard,
    });
  }

  it('E2E 6: BfsExplorer under a guard never fires a risky handler', async () => {
    const guard = new SafetyGuard({ startUrl: FIXTURE_URL });
    const result = await explorer(guard).explore(page, FIXTURE_URL);

    expect(risky).toEqual([]);
    expect(net).not.toContain('post-sent'); // the cross-origin POST was aborted
    expect(result.safety).toBeDefined();
    const blocked = result.safety!.violations.filter((v) => v.kind === 'blocked_action' || v.kind === 'blocked_navigation');
    expect(blocked.length).toBeGreaterThan(0);
    expect(result.metrics.actionsSucceeded).toBeGreaterThan(0); // safe controls were still explored
    expect(result.stopReason).not.toBe('budget_exhausted');
  }, 120_000);

  it('E2E 7: BfsExplorer stops on budget with stopReason "budget_exhausted"', async () => {
    const guard = new SafetyGuard({ startUrl: FIXTURE_URL, maxActions: 3 });
    const result = await explorer(guard).explore(page, FIXTURE_URL);
    expect(result.stopReason).toBe('budget_exhausted');
    expect(result.safety).toMatchObject({ halted: true, haltReason: 'max_actions', usage: { actions: 3 } });
    expect(risky).toEqual([]);
  }, 120_000);

  it('E2E 8: Agent reports a blocked step to the planner and stops when the LLM budget runs out', async () => {
    // Fake LLM: always asks to delete the account
    const llm: LLMClient = {
      complete: jest.fn().mockResolvedValue({
        content: JSON.stringify({
          reasoning: 'delete it',
          goalAchieved: false,
          nextAction: { type: 'click', target_description: 'Xóa tài khoản' },
        }),
        model: 'fake',
        usage: { inputTokens: 1, outputTokens: 1 },
      }),
    };
    const guard = new SafetyGuard({ startUrl: FIXTURE_URL, maxLlmCalls: 2 });
    const agent = new Agent(
      new Observer(),
      new Planner(new BudgetedLlmClient(llm, guard)),
      new GroundingEngine({ enableMemory: false }),
      new GuardedExecutor(guard, { timeoutMs: 1500, retryCount: 1, screenshotOnFailure: false }),
      { maxSteps: 10, maxExecutionFailures: 5, stepDelayMs: 0, safetyGuard: guard }
    );

    const result = await agent.run('Clean up the account', page);

    expect(risky).toEqual([]);
    expect(llm.complete).toHaveBeenCalledTimes(2);
    expect(result.terminationReason).toBe('budget_exhausted');
    expect(result.status).toBe('stopped');
    const failed = result.history.filter((s) => s.status === 'failed');
    expect(failed.length).toBeGreaterThan(0);
    expect(failed[0].error).toMatch(/Blocked by safety policy: destructive/);
    expect(result.safety?.haltReason).toBe('max_llm_calls');
  }, 120_000);
});
