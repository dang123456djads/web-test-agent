import { LLMClient, LLMError, LLMRequest, LLMResponse } from '../llm/types';
import { SafetyGuard } from './safety-guard';

// ============================================================
// Budgeted LLM client – web-test-agent / src/safety/budgeted-llm-client.ts
// Wraps the planner / grounding LLM client: every call reserves one unit
// of the guard's LLM budget; past the budget the call is refused with
// BudgetExceededError (an LLMError, so existing error paths apply).
// ============================================================

export class BudgetExceededError extends LLMError {
  constructor(message: string) {
    super(message, undefined, 'BUDGET_EXCEEDED');
    this.name = 'BudgetExceededError';
  }
}

export class BudgetedLlmClient implements LLMClient {
  constructor(
    private readonly inner: LLMClient,
    private readonly guard: SafetyGuard
  ) {}

  async complete(request: LLMRequest): Promise<LLMResponse> {
    if (!this.guard.consumeLlmCall()) {
      throw new BudgetExceededError(`LLM call refused: safety budget exhausted (${this.guard.haltReason})`);
    }
    return this.inner.complete(request);
  }

  getEffectiveModel(): string {
    return this.inner.getEffectiveModel?.() ?? 'unknown-model';
  }
}
