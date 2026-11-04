import { randomUUID } from 'node:crypto';
import { Page } from 'playwright';
import { getLogger } from '../logger';
import { Executor } from '../executor/executor';
import { Observer } from '../observer/observer';
import { LLMClient } from '../llm/types';
import { TestAction, ExecutionResult } from '../models/schemas';
import { HealingValidator } from './healing-validator';
import { HealingMemory } from './healing-memory';
import { HealingStrategyResolver } from './healing-strategy';
import {
  HealingAttempt,
  HealingCandidate,
  HealingMetrics,
  HealingRequest,
  HealingResult,
  HealingResultSchema,
  SelfHealingConfig,
} from './types';

// ============================================================
// Self-Healing Engine – web-test-agent / src/healing/self-healing-engine.ts
// Coordinates locator failure detection, multi-strategy candidate
// generation, DOM validation, memory learning, and action retries.
// ============================================================

const log = getLogger('self-healing-engine');

const DEFAULT_CONFIG: Required<SelfHealingConfig> = {
  confidenceThreshold: 0.75,
  ambiguityThreshold: 0.15,
  maxHealingAttempts: 1,
  enableMemory: true,
  enableSemantic: true,
  enableLlmFallback: true,
  uniqueBonus: 0.1,
  matchWeight: 0.7,
  stabilityWeight: 0.3,
};

export class SelfHealingEngine {
  private readonly config: Required<SelfHealingConfig>;
  private readonly validator: HealingValidator;
  private readonly memory: HealingMemory;
  private readonly observer: Observer;
  private readonly strategyResolver: HealingStrategyResolver;
  private readonly history: HealingAttempt[] = [];

  private metrics: HealingMetrics = {
    totalActions: 0,
    brokenLocators: 0,
    healingAttempts: 0,
    successfulHealings: 0,
    failedHealings: 0,
    healingSuccessRate: 0,
    averageHealingTimeMs: 0,
    memoryHits: 0,
    heuristicSuccesses: 0,
    llmFallbackCount: 0,
    ambiguousRejections: 0,
  };

  constructor(
    config: SelfHealingConfig = {},
    observer?: Observer,
    memory?: HealingMemory,
    llmClient?: LLMClient
  ) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.validator = new HealingValidator();
    this.memory = memory ?? new HealingMemory();
    this.observer = observer ?? new Observer();
    this.strategyResolver = new HealingStrategyResolver(
      this.validator,
      this.memory,
      this.config,
      llmClient
    );
  }

  /**
   * Main entrypoint: attempt to heal a failed locator for a given action and page.
   */
  async heal(request: HealingRequest, page: Page): Promise<HealingResult> {
    const startTime = Date.now();
    const url = request.url ?? page.url();
    this.metrics.healingAttempts++;

    log.info(
      {
        event: 'healing_start',
        target: request.targetDescription,
        failedLocator: request.failedLocator,
        url,
      },
      `Self-Healing triggered for target: "${request.targetDescription}" (broken locator: "${request.failedLocator}")`
    );

    // ── Case A: Check if original locator is actually still valid ──
    const originalValidation = await this.validator.validate(request.failedLocator, page);
    if (originalValidation.isUnique) {
      log.info(
        { event: 'healing_original_valid', locator: request.failedLocator },
        'Original locator is still unique and valid in current DOM. No healing required.'
      );
      const durationMs = Date.now() - startTime;
      return {
        status: 'not_healed',
        originalLocator: request.failedLocator,
        confidence: 1.0,
        attempts: 1,
        durationMs,
        reason: 'Original locator is valid and unique in current DOM',
        candidates: [],
      };
    }

    // Locator is broken (count = 0) or ambiguous (count > 1)
    this.metrics.brokenLocators++;
    const candidates: HealingCandidate[] = [];
    let isAmbiguous = false;

    // ── Strategy 1: Memory Lookup ──────────────────────────────────
    if (this.config.enableMemory) {
      const memoryCandidate = await this.strategyResolver.tryMemoryStrategy(request, page);
      if (memoryCandidate) {
        candidates.push(memoryCandidate);
        return this.finishHealingSuccess(
          request,
          memoryCandidate,
          candidates,
          startTime,
          url,
          true
        );
      }
    }

    // ── Strategy 2: Semantic Re-grounding ──────────────────────────
    let observation = null;
    try {
      observation = await this.observer.observe(page);
    } catch (err) {
      log.warn({ event: 'healing_observer_error', error: String(err) }, 'Failed to take observation for healing');
    }

    if (observation && this.config.enableSemantic) {
      const semanticResult = await this.strategyResolver.trySemanticStrategy(
        request,
        observation,
        page
      );
      candidates.push(...semanticResult.candidates);
      isAmbiguous = semanticResult.isAmbiguous;

      const topCandidate = semanticResult.topCandidate;

      if (topCandidate && !isAmbiguous && topCandidate.confidence >= this.config.confidenceThreshold) {
        return this.finishHealingSuccess(
          request,
          topCandidate,
          candidates,
          startTime,
          url,
          false
        );
      }

      if (isAmbiguous) {
        this.metrics.ambiguousRejections++;
        log.warn(
          { event: 'healing_ambiguous_rejected', target: request.targetDescription },
          'Candidates are ambiguous (scores too close); cannot safely heal heuristically'
        );
      }
    }

    // ── Strategy 3: LLM Fallback ───────────────────────────────────
    if (observation && this.config.enableLlmFallback) {
      this.metrics.llmFallbackCount++;
      const llmCandidate = await this.strategyResolver.tryLlmStrategy(request, observation, page);
      if (llmCandidate) {
        candidates.push(llmCandidate);
        if (llmCandidate.confidence >= this.config.confidenceThreshold) {
          return this.finishHealingSuccess(
            request,
            llmCandidate,
            candidates,
            startTime,
            url,
            false
          );
        }
      }
    }

    // ── Failed or Rejected ─────────────────────────────────────────
    const durationMs = Date.now() - startTime;
    this.metrics.failedHealings++;
    this.updateComputedMetrics(durationMs);

    const status = isAmbiguous ? 'rejected' : 'not_healed';
    const reason = isAmbiguous
      ? 'Ambiguous candidates detected on page, healing rejected to prevent mis-clicks'
      : candidates.length > 0
        ? `Best candidate confidence (${candidates[0]?.confidence.toFixed(2)}) is below threshold (${this.config.confidenceThreshold})`
        : 'No valid candidate locators could be resolved from current DOM';

    const failedResult: HealingResult = {
      status,
      originalLocator: request.failedLocator,
      confidence: candidates[0]?.confidence ?? 0,
      attempts: 1,
      durationMs,
      reason,
      candidates,
    };

    this.recordAttempt({
      id: randomUUID(),
      testCaseId: request.testCaseId,
      actionId: request.actionId,
      originalLocator: request.failedLocator,
      healedLocator: undefined,
      strategy: undefined,
      confidence: failedResult.confidence,
      candidateCount: candidates.length,
      memoryHit: false,
      success: false,
      durationMs,
      timestamp: new Date().toISOString(),
      reason,
    });

    log.warn(
      { event: 'healing_failed', status, reason, durationMs },
      `Self-Healing failed for "${request.targetDescription}": ${reason}`
    );

    return HealingResultSchema.parse(failedResult);
  }

  /**
   * Helper to execute an action, automatically triggering healing if locator fails.
   */
  async executeWithHealing(
    action: TestAction,
    page: Page,
    executor: Executor,
    testCaseId?: string,
    targetDescription?: string
  ): Promise<{ executionResult: ExecutionResult; healingResult?: HealingResult }> {
    this.metrics.totalActions++;

    // 1. Initial execution attempt
    const initialResult = await executor.execute(action, page, testCaseId);
    if (initialResult.status === 'passed') {
      return { executionResult: initialResult };
    }

    // 2. Determine target description
    const targetDesc = targetDescription ?? action.target_description;
    const failedLocator = action.target_description;

    // 3. Trigger Healing
    const healingResult = await this.heal(
      {
        testCaseId,
        actionId: action.id,
        action,
        failedLocator,
        targetDescription: targetDesc,
        previousError: initialResult.error_message,
        url: page.url(),
      },
      page
    );

    // 4. If healed, retry execution with healed locator
    if (healingResult.status === 'healed' && healingResult.healedLocator) {
      log.info(
        {
          event: 'healing_retry_action',
          actionId: action.id,
          originalLocator: failedLocator,
          healedLocator: healingResult.healedLocator,
        },
        `Retrying action with healed locator: "${healingResult.healedLocator}"`
      );

      const healedAction: TestAction = {
        ...action,
        target_description: healingResult.healedLocator,
      };

      const retryResult = await executor.execute(healedAction, page, testCaseId);
      return { executionResult: retryResult, healingResult };
    }

    // Return failed initial result and healing result
    return { executionResult: initialResult, healingResult };
  }

  /**
   * Records successful healing and updates LocatorMemory and metrics.
   */
  private finishHealingSuccess(
    request: HealingRequest,
    selected: HealingCandidate,
    candidates: HealingCandidate[],
    startTime: number,
    url: string,
    isMemoryHit: boolean
  ): HealingResult {
    const durationMs = Date.now() - startTime;
    this.metrics.successfulHealings++;
    if (isMemoryHit) {
      this.metrics.memoryHits++;
    } else {
      this.metrics.heuristicSuccesses++;
      // Save healed locator into persistent LocatorMemory
      this.memory.recordHealed(
        url,
        request.targetDescription,
        selected.locator,
        request.failedLocator,
        selected.strategy
      );
    }

    this.updateComputedMetrics(durationMs);

    const result: HealingResult = {
      status: 'healed',
      originalLocator: request.failedLocator,
      healedLocator: selected.locator,
      strategy: selected.strategy,
      confidence: selected.confidence,
      attempts: 1,
      durationMs,
      reason: selected.evidence.join('; '),
      candidates,
    };

    this.recordAttempt({
      id: randomUUID(),
      testCaseId: request.testCaseId,
      actionId: request.actionId,
      originalLocator: request.failedLocator,
      healedLocator: selected.locator,
      strategy: selected.strategy,
      confidence: selected.confidence,
      candidateCount: candidates.length,
      memoryHit: isMemoryHit,
      success: true,
      durationMs,
      timestamp: new Date().toISOString(),
      reason: selected.evidence.join('; '),
    });

    log.info(
      {
        event: 'healing_success',
        target: request.targetDescription,
        originalLocator: request.failedLocator,
        healedLocator: selected.locator,
        strategy: selected.strategy,
        durationMs,
      },
      `Self-Healing SUCCEEDED: "${request.failedLocator}" -> "${selected.locator}" via ${selected.strategy} (${durationMs}ms)`
    );

    return HealingResultSchema.parse(result);
  }

  private updateComputedMetrics(durationMs: number): void {
    const totalFinished = this.metrics.successfulHealings + this.metrics.failedHealings;
    this.metrics.healingSuccessRate =
      this.metrics.healingAttempts > 0
        ? Math.round((this.metrics.successfulHealings / this.metrics.healingAttempts) * 10000) / 100
        : 0;

    const previousSum = this.metrics.averageHealingTimeMs * (totalFinished - 1);
    this.metrics.averageHealingTimeMs =
      totalFinished > 0 ? Math.round(((previousSum + durationMs) / totalFinished) * 100) / 100 : 0;
  }

  private recordAttempt(attempt: HealingAttempt): void {
    this.history.push(attempt);
  }

  getMetrics(): HealingMetrics {
    return { ...this.metrics };
  }

  getHistory(): HealingAttempt[] {
    return [...this.history];
  }

  clearHistory(): void {
    this.history.length = 0;
  }

  reset(): void {
    this.clearHistory();
    this.metrics = {
      totalActions: 0,
      brokenLocators: 0,
      healingAttempts: 0,
      successfulHealings: 0,
      failedHealings: 0,
      healingSuccessRate: 0,
      averageHealingTimeMs: 0,
      memoryHits: 0,
      heuristicSuccesses: 0,
      llmFallbackCount: 0,
      ambiguousRejections: 0,
    };
  }
}
