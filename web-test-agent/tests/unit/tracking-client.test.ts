/**
 * Unit Tests – TrackingLlmClient (per-run LLM call / error accounting)
 */

import { LLMClient, LLMError, RateLimitError } from '../../src/llm/types';
import { TrackingLlmClient } from '../../src/llm/tracking-client';

function fakeClient(behaviour: Array<'ok' | 'error' | 'rate'>): LLMClient {
  let i = 0;
  return {
    async complete() {
      const b = behaviour[i++];
      if (b === 'error') throw new LLMError('boom', 500);
      if (b === 'rate') throw new RateLimitError('429 quota');
      return { content: '{}', model: 'm', usage: { inputTokens: 1, outputTokens: 1 } } as any;
    },
    getEffectiveModel: () => 'fake-model',
  };
}

const REQ = { userPrompt: 'x' } as any;

describe('TrackingLlmClient', () => {
  it('counts calls and errors, and take() resets the per-run window', async () => {
    const t = new TrackingLlmClient(fakeClient(['ok', 'error', 'ok']));
    await t.complete(REQ);
    await expect(t.complete(REQ)).rejects.toThrow('boom');
    expect(t.take()).toMatchObject({ calls: 2, errors: 1, rateLimited: false });
    await t.complete(REQ);
    expect(t.take()).toEqual({ calls: 1, errors: 0, rateLimited: false, lastError: null });
    expect(t.totalCalls).toBe(3);
    expect(t.getEffectiveModel()).toBe('fake-model');
  });

  it('flags rate limiting so the CLI can stop instead of scoring throttled runs', async () => {
    const t = new TrackingLlmClient(fakeClient(['rate']));
    await expect(t.complete(REQ)).rejects.toBeInstanceOf(RateLimitError);
    const stats = t.take();
    expect(stats.rateLimited).toBe(true);
    expect(stats.lastError).toContain('429');
  });
});
