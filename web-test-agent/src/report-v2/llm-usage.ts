import { LLMClient, LLMRequest, LLMResponse } from '../llm/types';
import { LlmUsage } from './model';

// ============================================================
// LLM usage recorder – web-test-agent / src/report-v2/llm-usage.ts
// Decorator that adds up calls, tokens and requested / served models of
// every LLM call of a dashboard run, for the report. It changes nothing
// about the call; budgets stay with BudgetedLlmClient (wrap this inside it).
// ============================================================

export class LlmUsageRecorder {
  private usage: LlmUsage = { calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, requestedModels: [], servedModels: [] };

  wrap(inner: LLMClient): LLMClient {
    const rec = this;
    return {
      async complete(request: LLMRequest): Promise<LLMResponse> {
        rec.usage.calls++;
        const requested = request.model ?? inner.getEffectiveModel?.() ?? 'unknown-model';
        if (!rec.usage.requestedModels.includes(requested)) rec.usage.requestedModels.push(requested);
        const res = await inner.complete(request);
        rec.usage.inputTokens += res.usage?.inputTokens ?? 0;
        rec.usage.outputTokens += res.usage?.outputTokens ?? 0;
        rec.usage.totalTokens += res.usage?.totalTokens ?? 0;
        const served = res.servedModelVersion ?? res.model;
        if (served && !rec.usage.servedModels.includes(served)) rec.usage.servedModels.push(served);
        return res;
      },
      getEffectiveModel(): string {
        return inner.getEffectiveModel?.() ?? 'unknown-model';
      },
    };
  }

  snapshot(): LlmUsage {
    return { ...this.usage, requestedModels: [...this.usage.requestedModels], servedModels: [...this.usage.servedModels] };
  }
}
