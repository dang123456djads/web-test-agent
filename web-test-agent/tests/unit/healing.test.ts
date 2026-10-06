import { SelfHealingEngine } from '../../src/healing/self-healing-engine';
import { HealingMemory } from '../../src/healing/healing-memory';
import { Observer } from '../../src/observer/observer';
import { Executor } from '../../src/executor/executor';
import { Observation } from '../../src/observer/types';
import { TestAction } from '../../src/models/schemas';

describe('M9 Unit: SelfHealingEngine', () => {
  let memory: HealingMemory;
  let engine: SelfHealingEngine;

  const mockObservation: Observation = {
    page: {
      url: 'https://example.com/app',
      title: 'App Demo',
      dom: '',
    },
    elements: [
      {
        tag: 'button',
        id: 'login-submit',
        text: 'Login',
        role: 'button',
        aria_label: 'Login',
        css_selector: '#login-submit',
        xpath: '//button[@id="login-submit"]',
      },
      {
        tag: 'button',
        id: 'help-btn',
        text: 'Help',
        role: 'button',
        aria_label: 'Help',
        css_selector: '#help-btn',
        xpath: '//button[@id="help-btn"]',
      },
    ],
    network: [],
    console: [],
    captured_at: new Date().toISOString(),
  };

  beforeEach(() => {
    memory = new HealingMemory();
    memory.clear();

    const mockObserver: any = {
      observe: jest.fn().mockResolvedValue(mockObservation),
    };

    engine = new SelfHealingEngine(
      {
        confidenceThreshold: 0.75,
        ambiguityThreshold: 0.15,
        maxHealingAttempts: 1,
      },
      mockObserver,
      memory
    );
  });

  afterEach(() => {
    memory.clear();
  });

  // H1: Valid locator -> không healing
  it('H1: does not trigger healing if locator is already valid and unique on DOM', async () => {
    const mockPage: any = {
      url: () => 'https://example.com/app',
      locator: (loc: string) => ({
        count: async () => (loc === '#login-btn' ? 1 : 0),
      }),
    };

    const result = await engine.heal(
      {
        failedLocator: '#login-btn',
        targetDescription: 'Login button',
        action: { id: 'act-01', type: 'click', target_description: '#login-btn' },
      },
      mockPage
    );

    expect(result.status).toBe('not_healed');
    expect(result.reason).toContain('valid and unique');
    expect(engine.getMetrics().brokenLocators).toBe(0);
    expect(engine.getMetrics().successfulHealings).toBe(0);
  });

  // H2: Broken locator -> healing triggered
  it('H2: triggers healing when locator count is 0 on DOM', async () => {
    const mockPage: any = {
      url: () => 'https://example.com/app',
      locator: (loc: string) => ({
        count: async () => (loc === '#login-submit' ? 1 : 0),
      }),
    };

    const result = await engine.heal(
      {
        failedLocator: '#login-btn',
        targetDescription: 'Click Login button',
        action: { id: 'act-01', type: 'click', target_description: '#login-btn' },
      },
      mockPage
    );

    expect(result.status).toBe('healed');
    expect(result.healedLocator).toContain('login-submit');
    expect(engine.getMetrics().brokenLocators).toBe(1);
    expect(engine.getMetrics().successfulHealings).toBe(1);
  });

  // H3 & H8: Successful healing updates memory
  it('H8: updates LocatorMemory upon successful healing', async () => {
    const mockPage: any = {
      url: () => 'https://example.com/app',
      locator: (loc: string) => ({
        count: async () => (loc === '#login-submit' ? 1 : 0),
      }),
    };

    const result = await engine.heal(
      {
        failedLocator: '#login-btn',
        targetDescription: 'Login button',
        action: { id: 'act-01', type: 'click', target_description: '#login-btn' },
      },
      mockPage
    );

    expect(result.status).toBe('healed');

    // Verify memory now returns the healed locator for this target
    const remembered = memory.lookup('https://example.com/app', 'Login button', '#login-btn');
    expect(remembered).toBe('#login-submit');
  });

  // H6: Ambiguous candidates -> rejected
  it('H6: rejects healing when candidate match is ambiguous', async () => {
    // Two different elements that both match 'Login button' with near-identical scores
    const ambiguousObservation: Observation = {
      page: { url: 'https://example.com/app', title: 'App Demo', dom: '' },
      elements: [
        {
          tag: 'button',
          id: 'login-primary',
          text: 'Login',
          role: 'button',
          aria_label: 'Login',
          css_selector: '#login-primary',
          xpath: '//button[@id="login-primary"]',
        },
        {
          tag: 'button',
          id: 'login-secondary',
          text: 'Login',
          role: 'button',
          aria_label: 'Login',
          css_selector: '#login-secondary',
          xpath: '//button[@id="login-secondary"]',
        },
      ],
      network: [],
      console: [],
      captured_at: new Date().toISOString(),
    };

    // Create an engine with a high ambiguity threshold
    const ambiguousEngine = new SelfHealingEngine(
      {
        confidenceThreshold: 0.60,
        ambiguityThreshold: 0.80, // forces ambiguity
      },
      { observe: jest.fn().mockResolvedValue(ambiguousObservation) } as any,
      memory
    );

    const mockPage: any = {
      url: () => 'https://example.com/app',
      locator: (loc: string) => ({
        count: async () => (loc === '#login-btn' ? 0 : 1),
      }),
    };

    const result = await ambiguousEngine.heal(
      {
        failedLocator: '#login-btn',
        targetDescription: 'Login button',
        action: { id: 'act-01', type: 'click', target_description: '#login-btn' },
      },
      mockPage
    );

    expect(['rejected', 'not_healed']).toContain(result.status);
    expect(ambiguousEngine.getMetrics().ambiguousRejections).toBeGreaterThanOrEqual(1);
  });

  // H7: Confidence below threshold -> rejected
  it('H7: rejects candidate when confidence is below configured threshold', async () => {
    const strictEngine = new SelfHealingEngine(
      {
        confidenceThreshold: 0.99, // extremely strict
      },
      { observe: jest.fn().mockResolvedValue(mockObservation) } as any,
      memory
    );

    const mockPage: any = {
      url: () => 'https://example.com/app',
      locator: (loc: string) => ({
        count: async () => (loc.includes('login') ? 1 : 0),
      }),
    };

    const result = await strictEngine.heal(
      {
        failedLocator: '#login-btn',
        targetDescription: 'Login button',
        action: { id: 'act-01', type: 'click', target_description: '#login-btn' },
      },
      mockPage
    );

    expect(result.status).toBe('not_healed');
    expect(result.healedLocator).toBeUndefined();
  });

  // H9: Failed healing -> graceful failure
  it('H9: handles completely missing elements gracefully without crashing', async () => {
    const mockPage: any = {
      url: () => 'https://example.com/app',
      locator: () => ({ count: async () => 0 }),
    };

    const result = await engine.heal(
      {
        failedLocator: '#delete-account-permanently',
        targetDescription: 'Delete account permanently and erase all database records',
        action: { id: 'act-del', type: 'click', target_description: '#delete-account-permanently' },
      },
      mockPage
    );

    expect(result.status).toBe('not_healed');
    expect(result.healedLocator).toBeUndefined();
    expect(engine.getMetrics().failedHealings).toBe(1);
  });

  // H10 & H14: executeWithHealing & no infinite loop
  it('H10 & H14: retries action with healed locator and does not enter infinite loop', async () => {
    const mockPage: any = {
      url: () => 'https://example.com/app',
      locator: (loc: string) => ({
        count: async () => (loc === '#login-submit' ? 1 : 0),
      }),
    };

    let executionAttempts = 0;
    const mockExecutor: any = {
      execute: jest.fn().mockImplementation(async (act: TestAction) => {
        executionAttempts++;
        if (act.target_description === '#login-btn') {
          return {
            action_id: act.id,
            status: 'failed',
            error_message: 'Timeout: locator(#login-btn) not found',
            duration_ms: 50,
          };
        }
        // Healed locator succeeds!
        return {
          action_id: act.id,
          status: 'passed',
          duration_ms: 40,
        };
      }),
    };

    const action: TestAction = {
      id: 'act-01',
      type: 'click',
      target_description: '#login-btn',
    };

    const { executionResult, healingResult } = await engine.executeWithHealing(
      action,
      mockPage,
      mockExecutor,
      'test-case-1',
      'Click Login button'
    );

    expect(healingResult?.status).toBe('healed');
    expect(healingResult?.healedLocator).toBe('#login-submit');
    expect(executionResult.status).toBe('passed');
    // 1 initial attempt + 1 retry = exactly 2 executions
    expect(executionAttempts).toBe(2);
  });

  // H13: Metrics tracking
  it('H13: accurately tracks cumulative metrics', async () => {
    const mockPage: any = {
      url: () => 'https://example.com/app',
      locator: (loc: string) => ({
        count: async () => (loc === '#login-submit' ? 1 : 0),
      }),
    };

    await engine.heal(
      {
        failedLocator: '#login-btn',
        targetDescription: 'Login button',
        action: { id: 'act-01', type: 'click', target_description: '#login-btn' },
      },
      mockPage
    );

    const metrics = engine.getMetrics();
    expect(metrics.healingAttempts).toBe(1);
    expect(metrics.brokenLocators).toBe(1);
    expect(metrics.successfulHealings).toBe(1);
    expect(metrics.failedHealings).toBe(0);
    expect(metrics.healingSuccessRate).toBe(100);
    expect(metrics.averageHealingTimeMs).toBeGreaterThanOrEqual(0);
  });
});
