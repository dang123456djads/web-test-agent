import { HealingValidator } from '../../src/healing/healing-validator';
import { HealingMemory } from '../../src/healing/healing-memory';
import { HealingStrategyResolver } from '../../src/healing/healing-strategy';
import { Observation } from '../../src/observer/types';
import { LLMClient } from '../../src/llm/types';
import { describe } from 'node:test';

describe('M9 Unit: HealingValidator, HealingMemory & StrategyResolver', () => {
  describe('HealingValidator & Security', () => {
    const validator = new HealingValidator();

    it('H12: rejects malicious or dangerous locator strings', () => {
      expect(validator.isSafeLocator('page.evaluate("alert(1)")')).toBe(false);
      expect(validator.isSafeLocator('javascript:alert(1)')).toBe(false);
      expect(validator.isSafeLocator('eval("1+1")')).toBe(false);
      expect(validator.isSafeLocator('<script>evil()</script>')).toBe(false);
      expect(validator.isSafeLocator('document.cookie')).toBe(false);
      expect(validator.isSafeLocator('window.location="evil.com"')).toBe(false);
      expect(validator.isSafeLocator('() => document.body.click()')).toBe(false);
    });

    it('accepts valid standard Playwright locators', () => {
      expect(validator.isSafeLocator('#login-btn')).toBe(true);
      expect(validator.isSafeLocator('button.btn-primary')).toBe(true);
      expect(validator.isSafeLocator('role=button[name="Login"]')).toBe(true);
      expect(validator.isSafeLocator('input[name="email"]')).toBe(true);
      expect(validator.isSafeLocator('text="Sign In"')).toBe(true);
    });

    it('rejects empty or whitespace-only locators', () => {
      expect(validator.isSafeLocator('')).toBe(false);
      expect(validator.isSafeLocator('   ')).toBe(false);
    });
  });

  describe('HealingMemory', () => {
    let memory: HealingMemory;

    beforeEach(() => {
      memory = new HealingMemory();
      memory.clear();
    });

    afterEach(() => {
      memory.clear();
    });

    it('H3: returns learned locator when available in memory', () => {
      memory.recordHealed(
        'https://example.com/login',
        'Login button',
        '#login-submit',
        '#login-btn',
        'semantic_grounding'
      );

      const hit = memory.lookup('https://example.com/login', 'Login button', '#login-btn');
      expect(hit).toBe('#login-submit');
    });

    it('does not return a remembered locator if it matches the current failed locator', () => {
      memory.recordHealed(
        'https://example.com/login',
        'Login button',
        '#login-btn',
        '#old-btn',
        'id' as any
      );

      // Now #login-btn is the one that just failed: lookup should ignore it
      const hit = memory.lookup('https://example.com/login', 'Login button', '#login-btn');
      expect(hit).toBeNull();
    });
  });

  describe('HealingStrategyResolver', () => {
    let validator: HealingValidator;
    let memory: HealingMemory;

    beforeEach(() => {
      validator = new HealingValidator();
      memory = new HealingMemory();
      memory.clear();
    });

    const mockObservation: Observation = {
      page: {
        url: 'https://example.com/login',
        title: 'Login Page',
        dom: '',
      },
      elements: [
        {
          tag: 'button',
          id: 'login-submit',
          text: 'Login',
          role: 'button',
          aria_label: 'Login button',
          css_selector: '#login-submit',
          xpath: '//button[@id="login-submit"]',
        },
        {
          tag: 'button',
          id: 'cancel-btn',
          text: 'Cancel',
          role: 'button',
          aria_label: 'Cancel action',
          css_selector: '#cancel-btn',
          xpath: '//button[@id="cancel-btn"]',
        },
      ],
      network: [],
      console: [],
      captured_at: new Date().toISOString(),
    };

    it('H4 & H5: generates and ranks candidate locators, picking the winner', async () => {
      const resolver = new HealingStrategyResolver(validator, memory, {
        confidenceThreshold: 0.75,
        ambiguityThreshold: 0.15,
      });

      const mockPage: any = {
        locator: (loc: string) => ({
          count: async () => (loc.includes('login') ? 1 : 0),
        }),
      };

      const result = await resolver.trySemanticStrategy(
        {
          failedLocator: '#login-btn',
          targetDescription: 'Click Login button',
          action: { id: 'act-01', type: 'click', target_description: '#login-btn' },
        },
        mockObservation,
        mockPage
      );

      expect(result.candidates.length).toBeGreaterThan(0);
      expect(result.topCandidate).not.toBeNull();
      expect(result.topCandidate?.locator).toContain('login-submit');
      expect(result.isAmbiguous).toBe(false);
    });

    it('H6: marks result as ambiguous when multiple candidates have almost identical scores', async () => {
      const resolver = new HealingStrategyResolver(validator, memory, {
        confidenceThreshold: 0.70,
        ambiguityThreshold: 0.50, // high threshold forces ambiguity detection
      });

      const mockPage: any = {
        locator: () => ({
          count: async () => 1,
        }),
      };

      const result = await resolver.trySemanticStrategy(
        {
          failedLocator: '#broken',
          targetDescription: 'button',
          action: { id: 'act-01', type: 'click', target_description: '#broken' },
        },
        mockObservation,
        mockPage
      );

      if (result.candidates.length >= 2) {
        expect(result.isAmbiguous).toBe(true);
      }
    });

    it('H11: invokes LLM strategy when configured and validates proposed locator', async () => {
      const mockLlmClient: LLMClient = {
        complete: jest.fn().mockResolvedValue({
          content: JSON.stringify({
            strategy: 'id',
            locator: '#login-submit',
            confidence: 0.92,
            reasoning: 'Matches login button semantically and by ID',
          }),
          model: 'mock-model',
          usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 },
        }),
      };

      const resolver = new HealingStrategyResolver(
        validator,
        memory,
        { enableLlmFallback: true },
        mockLlmClient
      );

      const mockPage: any = {
        locator: (loc: string) => ({
          count: async () => (loc === '#login-submit' ? 1 : 0),
        }),
      };

      const candidate = await resolver.tryLlmStrategy(
        {
          failedLocator: '#login-btn',
          targetDescription: 'Login button',
          action: { id: 'act-01', type: 'click', target_description: '#login-btn' },
        },
        mockObservation,
        mockPage
      );

      expect(mockLlmClient.complete).toHaveBeenCalled();
      expect(candidate).not.toBeNull();
      expect(candidate?.locator).toBe('#login-submit');
      expect(candidate?.strategy).toBe('llm_fallback');
      expect(candidate?.confidence).toBe(0.92);
    });

    it('H12: rejects LLM proposal if it contains unsafe code', async () => {
      const mockLlmClient: LLMClient = {
        complete: jest.fn().mockResolvedValue({
          content: JSON.stringify({
            strategy: 'id',
            locator: 'page.evaluate("alert(1)")',
            confidence: 0.95,
            reasoning: 'Evil payload',
          }),
          model: 'mock-model',
          usage: { inputTokens: 5, outputTokens: 5, totalTokens: 10 },
        }),
      };

      const resolver = new HealingStrategyResolver(
        validator,
        memory,
        { enableLlmFallback: true },
        mockLlmClient
      );

      const mockPage: any = {
        locator: () => ({ count: async () => 1 }),
      };

      const candidate = await resolver.tryLlmStrategy(
        {
          failedLocator: '#login-btn',
          targetDescription: 'Login button',
          action: { id: 'act-01', type: 'click', target_description: '#login-btn' },
        },
        mockObservation,
        mockPage
      );

      expect(candidate).toBeNull();
    });
  });
});
