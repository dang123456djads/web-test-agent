import { LLMClient, LLMRequest, LLMResponse, RateLimitError } from './types';

// ============================================================
// Tracking LLM client – web-test-agent / src/llm/tracking-client.ts
// Decorator that counts calls and infrastructure errors per experiment
// run. Grounding / healing swallow LLM errors and report "not healed",
// which would otherwise be scored as an agent failure. Experiment CLIs
// use these counters to exclude such runs and to stop on quota exhaustion.
// ============================================================

export interface LlmCallStats {
  calls: number;
  errors: number;
  rateLimited: boolean;
  lastError: string | null;
}

export class TrackingLlmClient implements LLMClient {
  private stats: LlmCallStats = TrackingLlmClient.empty();
  private total = 0;
  private readonly served: Array<string | null> = [];

  constructor(private readonly inner: LLMClient) {}

  private static empty(): LlmCallStats {
    return { calls: 0, errors: 0, rateLimited: false, lastError: null };
  }

  async complete(request: LLMRequest): Promise<LLMResponse> {
    this.stats.calls++;
    this.total++;
    try {
      const response = await this.inner.complete(request);
      const version = response.servedModelVersion ?? null;
      if (!this.served.includes(version)) this.served.push(version);
      return response;
    } catch (err) {
      this.stats.errors++;
      this.stats.lastError = String(err);
      if (err instanceof RateLimitError) this.stats.rateLimited = true;
      throw err;
    }
  }

  getEffectiveModel(): string {
    return this.inner.getEffectiveModel?.() ?? 'unknown-model';
  }

  /** Stats since the previous take(), then reset */
  take(): LlmCallStats {
    const s = this.stats;
    this.stats = TrackingLlmClient.empty();
    return s;
  }

  get totalCalls(): number {
    return this.total;
  }

  /**
   * Model versions the API reported serving over all successful calls,
   * de-duplicated in first-seen order; null = a response without one.
   */
  get servedModels(): Array<string | null> {
    return [...this.served];
  }
}

export class LlmQuotaExhaustedError extends Error {
  constructor(detail: string, callsSoFar: number) {
    super(
      `LLM rate limit / quota hit after ${callsSoFar} call(s); stopping so throttled runs are not scored as ` +
        `agent failures. Detail: ${detail.slice(0, 300)}`
    );
    this.name = 'LlmQuotaExhaustedError';
  }
}
