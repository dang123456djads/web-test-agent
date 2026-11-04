import { Page } from 'playwright';
import { LLMClient } from '../llm/types';
import { Observation } from '../observer/types';
import { CandidateGenerator } from '../grounding/candidate-gen';
import { CandidateRanker } from '../grounding/ranking';
import { LlmFallback } from '../grounding/llm-fallback';
import { getLogger } from '../logger';
import { HealingValidator } from './healing-validator';
import { HealingMemory } from './healing-memory';
import {
  HealingCandidate,
  HealingRequest,
  SelfHealingConfig,
} from './types';

// ============================================================
// Healing Strategies – web-test-agent / src/healing/healing-strategy.ts
// Strategy implementations: Memory, Semantic Grounding & LLM Fallback.
// ============================================================

const log = getLogger('healing-strategy');

export class HealingStrategyResolver {
  private readonly validator: HealingValidator;
  private readonly memory: HealingMemory;
  private readonly generator: CandidateGenerator;
  private readonly ranker: CandidateRanker;
  private readonly llmFallback: LlmFallback | null = null;
  private readonly config: Required<SelfHealingConfig>;

  constructor(
    validator: HealingValidator,
    memory: HealingMemory,
    config: SelfHealingConfig = {},
    llmClient?: LLMClient
  ) {
    this.validator = validator;
    this.memory = memory;
    this.generator = new CandidateGenerator();
    this.config = {
      confidenceThreshold: config.confidenceThreshold ?? 0.75,
      ambiguityThreshold: config.ambiguityThreshold ?? 0.15,
      maxHealingAttempts: config.maxHealingAttempts ?? 1,
      enableMemory: config.enableMemory ?? true,
      enableSemantic: config.enableSemantic ?? true,
      enableLlmFallback: config.enableLlmFallback ?? true,
      uniqueBonus: config.uniqueBonus ?? 0.1,
      matchWeight: config.matchWeight ?? 0.7,
      stabilityWeight: config.stabilityWeight ?? 0.3,
    };
    this.ranker = new CandidateRanker({
      confidenceThreshold: this.config.confidenceThreshold,
      ambiguityThreshold: this.config.ambiguityThreshold,
      maxCandidates: 10,
      matchWeight: this.config.matchWeight,
      stabilityWeight: this.config.stabilityWeight,
    });

    if (llmClient) {
      this.llmFallback = new LlmFallback(llmClient);
    }
  }

  /**
   * Strategy 1: Fast-path lookup in LocatorMemory.
   */
  async tryMemoryStrategy(request: HealingRequest, page: Page): Promise<HealingCandidate | null> {
    if (!this.config.enableMemory) return null;

    const url = request.url ?? page.url();
    const remembered = this.memory.lookup(url, request.targetDescription, request.failedLocator);
    if (!remembered) return null;

    const validation = await this.validator.validate(remembered, page);
    if (validation.isValid && validation.isUnique) {
      log.info(
        { event: 'healing_memory_strategy_hit', locator: remembered, target: request.targetDescription },
        `Memory strategy found valid unique locator: "${remembered}"`
      );
      return {
        locator: remembered,
        strategy: 'memory',
        score: 0.95,
        confidence: 0.95,
        evidence: ['Resolved from historical LocatorMemory', 'Live DOM validation confirmed unique element'],
        validationResult: validation,
      };
    }

    return null;
  }

  /**
   * Strategy 2: Semantic Re-grounding from current DOM observation.
   */
  async trySemanticStrategy(
    request: HealingRequest,
    observation: Observation,
    page: Page
  ): Promise<{ candidates: HealingCandidate[]; topCandidate: HealingCandidate | null; isAmbiguous: boolean }> {
    if (!this.config.enableSemantic) {
      return { candidates: [], topCandidate: null, isAmbiguous: false };
    }

    // 1. Generate candidates from interactive elements in current DOM
    const rawGroundingCandidates = this.generator.generateCandidates(
      request.targetDescription,
      request.action.type,
      observation.elements
    );

    // 2. Filter out candidates that are identical to the failed locator
    const filteredGroundingCandidates = rawGroundingCandidates.filter(
      (c) => c.locator.trim().toLowerCase() !== request.failedLocator.trim().toLowerCase()
    );

    if (filteredGroundingCandidates.length === 0) {
      return { candidates: [], topCandidate: null, isAmbiguous: false };
    }

    // 3. Rank candidates heuristically
    const rankingResult = this.ranker.rankCandidates(filteredGroundingCandidates);
    let ranked = rankingResult.ranked;
    let isAmbiguous = rankingResult.ambiguous;

    // 4. Validate candidates on live DOM
    const validatedCandidates: HealingCandidate[] = [];

    for (const c of ranked) {
      const validation = await this.validator.validate(c.locator, page);

      let adjustedScore = c.score;
      if (validation.isUnique) {
        adjustedScore = Math.min(1.0, c.score + this.config.uniqueBonus);
      } else if (validation.matchingElementCount === 0) {
        adjustedScore = 0;
      } else {
        adjustedScore = Math.round(c.score * 0.5 * 100) / 100; // heavy penalty for non-uniqueness
      }

      validatedCandidates.push({
        locator: c.locator,
        strategy: 'semantic_grounding',
        score: adjustedScore,
        confidence: adjustedScore,
        evidence: [...c.evidence, `DOM match count: ${validation.matchingElementCount}`],
        validationResult: validation,
      });
    }

    // Sort by adjusted score descending
    validatedCandidates.sort((a, b) => b.score - a.score);

    // Deduplicate by element identity: keep only the best-scoring locator per raw element.
    // Multiple locators for the same element (e.g. #id + [aria-label] + text=) would
    // otherwise all have identical scores and falsely trigger the ambiguity guard.
    const seenElements = new Map<string, boolean>();
    const deduplicatedCandidates: HealingCandidate[] = [];
    for (const c of validatedCandidates) {
      // Use the source element key from the grounding candidate if available
      const sourceEl = ranked.find((r) => r.locator === c.locator);
      const elementKey = sourceEl?.element
        ? (sourceEl.element.id ?? sourceEl.element.css_selector ?? sourceEl.element.text ?? c.locator)
        : c.locator;
      if (!seenElements.has(elementKey)) {
        seenElements.set(elementKey, true);
        deduplicatedCandidates.push(c);
      }
    }

    // Re-check ambiguity only across distinct elements
    if (deduplicatedCandidates.length > 1) {
      const diff = deduplicatedCandidates[0].score - deduplicatedCandidates[1].score;
      isAmbiguous = diff < this.config.ambiguityThreshold;
    } else {
      isAmbiguous = false;
    }

    const top = deduplicatedCandidates[0] ?? null;
    return {
      candidates: validatedCandidates,  // return full list for diagnostics
      topCandidate: top,
      isAmbiguous,
    };
  }

  /**
   * Strategy 3: LLM Fallback for ambiguous or low-confidence targets.
   */
  async tryLlmStrategy(
    request: HealingRequest,
    observation: Observation,
    page: Page
  ): Promise<HealingCandidate | null> {
    if (!this.config.enableLlmFallback || !this.llmFallback) return null;

    try {
      log.info(
        { event: 'healing_llm_fallback_start', target: request.targetDescription },
        `Invoking LLM fallback for healing target: "${request.targetDescription}"`
      );

      const llmResult = await this.llmFallback.resolve(
        request.targetDescription,
        request.action.type,
        observation.elements
      );

      if (!llmResult.candidate) return null;

      const candidateLocator = llmResult.candidate.locator;

      // Reject if LLM proposed the same broken locator
      if (candidateLocator.trim().toLowerCase() === request.failedLocator.trim().toLowerCase()) {
        log.warn(
          { event: 'llm_proposed_same_failed_locator', locator: candidateLocator },
          'LLM proposed the broken locator, rejecting'
        );
        return null;
      }

      // Live DOM validation & security check
      const validation = await this.validator.validate(candidateLocator, page);
      if (!validation.isValid || !validation.isUnique) {
        log.warn(
          { event: 'llm_candidate_validation_failed', locator: candidateLocator, validation },
          'LLM proposed locator failed live DOM validation or was not unique'
        );
        return null;
      }

      return {
        locator: candidateLocator,
        strategy: 'llm_fallback',
        score: llmResult.candidate.score,
        confidence: llmResult.candidate.score,
        evidence: [
          'Proposed by LLM fallback',
          `Reasoning: ${llmResult.reasoning ?? 'none'}`,
          'Verified unique on live DOM',
        ],
        validationResult: validation,
      };
    } catch (err) {
      log.error({ event: 'healing_llm_strategy_error', error: String(err) }, 'LLM healing strategy encountered error');
      return null;
    }
  }
}
