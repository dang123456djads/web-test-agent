import { GeminiClient } from './gemini-client';
import { LLMClient } from './types';

// ============================================================
// Default LLM client – web-test-agent / src/llm/default-client.ts
// Grounding (M3) and Self-Healing (M9) only use their LLM fallback when
// an LLMClient is passed in; `enableLlmFallback: true` alone is a no-op.
// Callers that want the fallback build the client here.
// ============================================================

/** Gemini client when GEMINI_API_KEY is set, otherwise null (deterministic only). */
export function createDefaultLlmClient(): LLMClient | null {
  const key = process.env['GEMINI_API_KEY'];
  return key && key.trim().length > 0 ? new GeminiClient() : null;
}

export function describeLlmClient(client: LLMClient | null): string | null {
  if (!client) return null;
  return client.getEffectiveModel?.() ?? 'unknown-model';
}
