/**
 * M9 E2E Integration Tests – Self-Healing Engine on Real Chromium & Demo Site
 *
 * Uses REAL Chromium browser against demo-site/index.html.
 * Integrates M1 Executor, M2 Observer, M3 Grounding, M3 LocatorMemory, and M9 SelfHealingEngine.
 *
 * Scenarios:
 * E2E 1: No healing required on standard DOM
 * E2E 2: ID mutation (#login-btn -> #login-submit) triggers healing and action retry
 * E2E 3: Attribute mutation preserves semantic match and heals
 * E2E 4: Ambiguous UI triggers safe rejection
 * E2E 5: Completely missing element fails gracefully
 * E2E 6: Memory learning – Run 1 heals, Run 2 achieves fast memory hit
 */

import * as path from 'path';
import { PageManager } from '../../src/executor/page-manager';
import { Executor } from '../../src/executor/executor';
import { Observer } from '../../src/observer/observer';
import { SelfHealingEngine } from '../../src/healing/self-healing-engine';
import { HealingMemory } from '../../src/healing/healing-memory';
import { TestAction } from '../../src/models/schemas';

const DEMO_SITE_PATH = path.resolve(__dirname, '../../demo-site/index.html');
const DEMO_URL = `file:///${DEMO_SITE_PATH.replace(/\\/g, '/')}`;

describe('M9 E2E: Self-Healing Engine on Demo Site (Real Chromium)', () => {
  let pageManager: PageManager;
  let executor: Executor;
  let observer: Observer;
  let memory: HealingMemory;
  let engine: SelfHealingEngine;

  beforeAll(async () => {
    pageManager = new PageManager({
      headless: true,
      viewport: { width: 1280, height: 720 },
    });

    executor = new Executor({ timeoutMs: 3000, retryCount: 1 });
    observer = new Observer();
    memory = new HealingMemory();

    engine = new SelfHealingEngine(
      {
        confidenceThreshold: 0.75,
        ambiguityThreshold: 0.15,
        maxHealingAttempts: 1,
      },
      observer,
      memory
    );

    const page = await pageManager.launch();
    observer.attach(page);
    await page.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });
  });

  afterAll(async () => {
    observer.detach();
    await pageManager.close();
    memory.clear();
  });

  beforeEach(async () => {
    const page = pageManager.getPage();
    // Reset page DOM mutations and navigate to clean demo site
    await page.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      if ((window as any).applyMutation) {
        (window as any).applyMutation('reset');
      }
    });
    engine.reset();
    memory.clear();
  });

  // ── E2E 1: No healing required ────────────────────────────────
  it('E2E 1: executes without healing when locator is valid', async () => {
    const page = pageManager.getPage();

    // Fill valid credentials
    await page.fill('#email', 'admin@example.com');
    await page.fill('#password', 'password123');

    const clickAction: TestAction = {
      id: 'e2e-act-01',
      type: 'click',
      target_description: '#login-btn',
    };

    const { executionResult, healingResult } = await engine.executeWithHealing(
      clickAction,
      page,
      executor,
      'tc-e2e-1',
      'Click Login button'
    );

    expect(executionResult.status).toBe('passed');
    expect(healingResult).toBeUndefined(); // Healing not triggered!
    expect(engine.getMetrics().healingAttempts).toBe(0);

    // Verify dashboard reached
    await page.waitForSelector('#dashboard-page', { state: 'visible', timeout: 3000 });
  });

  // ── E2E 2: ID mutation (#login-btn -> #login-submit) ─────────
  it('E2E 2: heals broken locator when element ID mutates', async () => {
    const page = pageManager.getPage();

    await page.fill('#email', 'admin@example.com');
    await page.fill('#password', 'password123');

    // Mutate DOM: #login-btn becomes #login-submit
    await page.evaluate(() => {
      (window as any).applyMutation('id_mutation');
    });

    // Old test uses original broken locator #login-btn
    const clickAction: TestAction = {
      id: 'e2e-act-02',
      type: 'click',
      target_description: '#login-btn',
    };

    const { executionResult, healingResult } = await engine.executeWithHealing(
      clickAction,
      page,
      executor,
      'tc-e2e-2',
      'Click Login button'
    );

    expect(healingResult).toBeDefined();
    expect(healingResult?.status).toBe('healed');
    expect(healingResult?.healedLocator).toContain('login-submit');
    expect(executionResult.status).toBe('passed');

    const metrics = engine.getMetrics();
    expect(metrics.brokenLocators).toBe(1);
    expect(metrics.successfulHealings).toBe(1);

    // Verify login succeeded and dashboard appeared
    await page.waitForSelector('#dashboard-page', { state: 'visible', timeout: 3000 });
  });

  // ── E2E 3: Attribute mutation ─────────────────────────────────
  it('E2E 3: heals when element attributes mutate while preserving semantic meaning', async () => {
    const page = pageManager.getPage();

    // Mutate email input attributes
    await page.evaluate(() => {
      (window as any).applyMutation('attribute_mutation');
    });

    // Test action with outdated selector
    const fillAction: TestAction = {
      id: 'e2e-act-03',
      type: 'fill',
      target_description: 'input[placeholder="admin@example.com"]',
      value: 'admin@example.com',
    };

    const { executionResult, healingResult } = await engine.executeWithHealing(
      fillAction,
      page,
      executor,
      'tc-e2e-3',
      'Enter user email address'
    );

    expect(healingResult).toBeDefined();
    expect(healingResult?.status).toBe('healed');
    expect(executionResult.status).toBe('passed');

    // Verify input was actually filled
    const emailVal = await page.inputValue('#email');
    expect(emailVal).toBe('admin@example.com');
  });

  // ── E2E 4: Ambiguous UI ───────────────────────────────────────
  it('E2E 4: rejects healing when multiple conflicting candidates match', async () => {
    const page = pageManager.getPage();

    // Mutate UI to create two identical buttons with label 'Đăng nhập'
    await page.evaluate(() => {
      (window as any).applyMutation('ambiguous_ui');
    });

    const clickAction: TestAction = {
      id: 'e2e-act-04',
      type: 'click',
      target_description: '#non-existent-login-button',
    };

    // Use engine with higher sensitivity to ambiguity
    const strictAmbiguityEngine = new SelfHealingEngine(
      { ambiguityThreshold: 0.60, confidenceThreshold: 0.70 },
      observer,
      memory
    );

    const { executionResult, healingResult } = await strictAmbiguityEngine.executeWithHealing(
      clickAction,
      page,
      executor,
      'tc-e2e-4',
      'Đăng nhập button'
    );

    expect(healingResult).toBeDefined();
    // System must reject or fail to heal rather than clicking randomly
    expect(['rejected', 'not_healed']).toContain(healingResult?.status);
    expect(executionResult.status).toBe('failed');
  });

  // ── E2E 5: Completely missing element ─────────────────────────
  it('E2E 5: reports healing failure gracefully for non-existent target', async () => {
    const page = pageManager.getPage();

    const missingAction: TestAction = {
      id: 'e2e-act-05',
      type: 'click',
      target_description: '#btn-delete-database-forever',
    };

    const { executionResult, healingResult } = await engine.executeWithHealing(
      missingAction,
      page,
      executor,
      'tc-e2e-5',
      'Delete all enterprise databases permanently'
    );

    expect(healingResult).toBeDefined();
    expect(healingResult?.status).toBe('not_healed');
    expect(executionResult.status).toBe('failed');
    expect(engine.getMetrics().failedHealings).toBe(1);
  });

  // ── E2E 6: Memory learning across runs ────────────────────────
  it('E2E 6: reuses healed locator from LocatorMemory on subsequent run', async () => {
    const page = pageManager.getPage();

    // Apply ID mutation
    await page.evaluate(() => {
      (window as any).applyMutation('id_mutation');
    });

    // ── Run 1: Broken locator triggers heuristic healing & saves to memory ──
    const actionRun1: TestAction = {
      id: 'e2e-act-run-1',
      type: 'click',
      target_description: '#login-btn',
    };

    const res1 = await engine.executeWithHealing(
      actionRun1,
      page,
      executor,
      'tc-e2e-6-run1',
      'Click Login button'
    );

    expect(res1.healingResult?.status).toBe('healed');
    expect(res1.healingResult?.strategy).toBe('semantic_grounding');
    expect(engine.getMetrics().memoryHits).toBe(0);

    // ── Navigate back to login page and re-apply mutation for Run 2 ──
    await page.goto(DEMO_URL, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      (window as any).applyMutation('id_mutation');
    });

    // ── Run 2: Same target description triggers fast Memory Hit ──
    const actionRun2: TestAction = {
      id: 'e2e-act-run-2',
      type: 'click',
      target_description: '#login-btn',
    };

    const res2 = await engine.executeWithHealing(
      actionRun2,
      page,
      executor,
      'tc-e2e-6-run2',
      'Click Login button'
    );

    expect(res2.healingResult?.status).toBe('healed');
    expect(res2.healingResult?.strategy).toBe('memory');
    expect(engine.getMetrics().memoryHits).toBe(1);
  });
});
