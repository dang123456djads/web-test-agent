/**
 * Unit Tests – LlmUsageRecorder (src/report-v2/llm-usage.ts)
 * Hand-written stub LLMClient tests: call counting, token sums, requested and
 * served model deduplication/precedence, delegation, error propagation, and
 * snapshot isolation. Pure unit tests with no real LLM or network.
 */

import { LlmUsageRecorder } from '../../src/report-v2/llm-usage';
import { LLMClient, LLMRequest, LLMResponse } from '../../src/llm/types';

function makeStubClient(
  handler: (req: LLMRequest) => Promise<LLMResponse>,
  effectiveModel?: () => string
): LLMClient {
  const client: LLMClient = { complete: handler };
  if (effectiveModel) {
    client.getEffectiveModel = effectiveModel;
  }
  return client;
}

describe('LlmUsageRecorder (src/report-v2/llm-usage.ts)', () => {
  it('counts calls and sums input/output/total tokens across calls, adding 0 when usage is absent', async () => {
    const responses: LLMResponse[] = [
      {
        content: 'first answer',
        model: 'gemini-2.5-flash',
        servedModelVersion: 'gemini-2.5-flash-001',
        usage: { inputTokens: 12, outputTokens: 8, totalTokens: 20 },
      },
      {
        content: 'second answer',
        model: 'gemini-2.5-flash',
        servedModelVersion: 'gemini-2.5-flash-001',
        usage: { inputTokens: 30, outputTokens: 15, totalTokens: 45 },
      },
      {
        content: 'answer without usage',
        model: 'gemini-2.5-flash',
        servedModelVersion: 'gemini-2.5-flash-001',
      } as unknown as LLMResponse,
    ];

    let idx = 0;
    const inner = makeStubClient(
      async () => responses[idx++],
      () => 'gemini-2.5-flash'
    );

    const recorder = new LlmUsageRecorder();
    expect(recorder.snapshot()).toEqual({
      calls: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      requestedModels: [],
      servedModels: [],
    });

    const wrapped = recorder.wrap(inner);
    const r1 = await wrapped.complete({ userPrompt: 'prompt 1' });
    const r2 = await wrapped.complete({ userPrompt: 'prompt 2' });
    const r3 = await wrapped.complete({ userPrompt: 'prompt 3' });

    expect(r1.content).toBe('first answer');
    expect(r2.content).toBe('second answer');
    expect(r3.content).toBe('answer without usage');
    expect(recorder.snapshot()).toEqual({
      calls: 3,
      inputTokens: 42,
      outputTokens: 23,
      totalTokens: 65,
      requestedModels: ['gemini-2.5-flash'],
      servedModels: ['gemini-2.5-flash-001'],
    });
  });

  it('records requestedModels using request.model, then inner.getEffectiveModel(), then unknown-model, each once', async () => {
    const canned: LLMResponse = {
      content: 'ok',
      model: 'served-m',
      usage: { inputTokens: 5, outputTokens: 5, totalTokens: 10 },
    };

    const innerWithEffective = makeStubClient(
      async () => canned,
      () => 'effective-default-model'
    );
    const innerWithoutEffective = makeStubClient(async () => canned);

    const recorder = new LlmUsageRecorder();
    const wrappedWithEffective = recorder.wrap(innerWithEffective);
    const wrappedWithoutEffective = recorder.wrap(innerWithoutEffective);

    await wrappedWithEffective.complete({ userPrompt: 'u1', model: 'explicit-model-a' });
    await wrappedWithEffective.complete({ userPrompt: 'u2', model: 'explicit-model-a' });
    await wrappedWithEffective.complete({ userPrompt: 'u3' });
    await wrappedWithEffective.complete({ userPrompt: 'u4' });
    await wrappedWithoutEffective.complete({ userPrompt: 'u5' });
    await wrappedWithoutEffective.complete({ userPrompt: 'u6' });

    const snap = recorder.snapshot();
    expect(snap.calls).toBe(6);
    expect(snap.requestedModels).toEqual([
      'explicit-model-a',
      'effective-default-model',
      'unknown-model',
    ]);
  });

  it('records servedModels preferring servedModelVersion over model, falling back to model, ignoring when both absent, each once', async () => {
    const responses: LLMResponse[] = [
      {
        content: 'both present',
        model: 'gemini-2.5-flash-alias',
        servedModelVersion: 'gemini-2.5-flash-001',
        usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
      },
      {
        content: 'duplicate servedModelVersion',
        model: 'other-alias',
        servedModelVersion: 'gemini-2.5-flash-001',
        usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
      },
      {
        content: 'servedModelVersion absent (undefined)',
        model: 'gemini-2.5-pro',
        usage: { inputTokens: 2, outputTokens: 3, totalTokens: 5 },
      },
      {
        content: 'servedModelVersion null falls back to model (duplicate)',
        model: 'gemini-2.5-pro',
        servedModelVersion: null,
        usage: { inputTokens: 2, outputTokens: 3, totalTokens: 5 },
      },
      {
        content: 'both absent (empty string)',
        model: '',
        servedModelVersion: undefined,
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
      {
        content: 'both absent (undefined)',
        model: undefined as unknown as string,
        servedModelVersion: undefined,
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    ];

    let idx = 0;
    const inner = makeStubClient(async () => responses[idx++]);
    const recorder = new LlmUsageRecorder();
    const wrapped = recorder.wrap(inner);

    for (let i = 0; i < responses.length; i++) {
      await wrapped.complete({ userPrompt: `req-${i}` });
    }

    const snap = recorder.snapshot();
    expect(snap.calls).toBe(6);
    expect(snap.servedModels).toEqual(['gemini-2.5-flash-001', 'gemini-2.5-pro']);
  });

  it('returns the inner response unchanged from complete() and delegates getEffectiveModel() with unknown-model fallback', async () => {
    const receivedRequests: LLMRequest[] = [];
    const exactResponse: LLMResponse = {
      content: '{"status":"ok"}',
      model: 'gemini-2.5-flash',
      requestedModel: 'gemini-2.5-flash',
      servedModelVersion: 'gemini-2.5-flash-002',
      usage: { inputTokens: 11, outputTokens: 7, totalTokens: 18, thinkingTokens: 4 },
      stopReason: 'end_turn',
    };

    const innerWithModel = makeStubClient(
      async (req) => {
        receivedRequests.push(req);
        return exactResponse;
      },
      () => 'configured-model-v1'
    );
    const innerWithoutModel = makeStubClient(async () => exactResponse);

    const recorder = new LlmUsageRecorder();
    const wrappedWithModel = recorder.wrap(innerWithModel);
    const wrappedWithoutModel = recorder.wrap(innerWithoutModel);

    const request: LLMRequest = {
      systemPrompt: 'sys',
      userPrompt: 'hello',
      maxTokens: 256,
      temperature: 0,
    };
    const actual = await wrappedWithModel.complete(request);

    expect(actual).toBe(exactResponse);
    expect(receivedRequests).toEqual([request]);
    expect(wrappedWithModel.getEffectiveModel?.()).toBe('configured-model-v1');
    expect(wrappedWithoutModel.getEffectiveModel?.()).toBe('unknown-model');
  });

  it('propagates errors when inner.complete rejects while still counting the call and leaving tokens unchanged', async () => {
    let shouldFail = false;
    const inner = makeStubClient(
      async () => {
        if (shouldFail) {
          throw new Error('simulated LLM timeout');
        }
        return {
          content: 'success',
          model: 'gemini-2.5-flash',
          servedModelVersion: 'gemini-2.5-flash-001',
          usage: { inputTokens: 20, outputTokens: 10, totalTokens: 30 },
        };
      },
      () => 'default-model'
    );

    const recorder = new LlmUsageRecorder();
    const wrapped = recorder.wrap(inner);

    await wrapped.complete({ userPrompt: 'first call succeeds' });
    shouldFail = true;
    await expect(
      wrapped.complete({ userPrompt: 'second call fails', model: 'failing-req-model' })
    ).rejects.toThrow('simulated LLM timeout');

    expect(recorder.snapshot()).toEqual({
      calls: 2,
      inputTokens: 20,
      outputTokens: 10,
      totalTokens: 30,
      requestedModels: ['default-model', 'failing-req-model'],
      servedModels: ['gemini-2.5-flash-001'],
    });
  });

  it('returns defensive copies from snapshot() so mutating a snapshot or its arrays does not affect future snapshots', async () => {
    const inner = makeStubClient(
      async () => ({
        content: 'done',
        model: 'base-model',
        servedModelVersion: 'served-v1',
        usage: { inputTokens: 8, outputTokens: 4, totalTokens: 12 },
      }),
      () => 'requested-v1'
    );

    const recorder = new LlmUsageRecorder();
    const wrapped = recorder.wrap(inner);
    await wrapped.complete({ userPrompt: 'test snapshot isolation' });

    const snap1 = recorder.snapshot();
    snap1.calls = 999;
    snap1.inputTokens = 999;
    snap1.outputTokens = 999;
    snap1.totalTokens = 999;
    snap1.requestedModels.push('tampered-requested');
    snap1.servedModels.push('tampered-served');

    const snap2 = recorder.snapshot();
    expect(snap2).toEqual({
      calls: 1,
      inputTokens: 8,
      outputTokens: 4,
      totalTokens: 12,
      requestedModels: ['requested-v1'],
      servedModels: ['served-v1'],
    });
  });
});
