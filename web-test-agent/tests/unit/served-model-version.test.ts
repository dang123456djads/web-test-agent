/**
 * Unit Tests – served model version (Gemini modelVersion) is recorded next to
 * the requested model id, through GeminiClient, TrackingLlmClient and the
 * mutation matrix report. The Gemini SDK is mocked; no real API call is made.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { GeminiClient } from '../../src/llm/gemini-client';
import { TrackingLlmClient } from '../../src/llm/tracking-client';
import { buildMutationMarkdown, writeMutationReport, MutationReportInput } from '../../src/mutations/mutation-report';

const mockGenerateContent = jest.fn();

jest.mock('@google/generative-ai', () => ({
  GoogleGenerativeAI: jest.fn().mockImplementation(() => ({
    getGenerativeModel: () => ({ generateContent: mockGenerateContent }),
  })),
}));

const REQUESTED = 'gemini-3.6-flash';

/** Shape of a generateContent() result; modelVersion omitted when undefined */
function apiResponse(modelVersion?: string) {
  return {
    response: {
      text: () => '{"ok":true}',
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 2, totalTokenCount: 17 },
      candidates: [{ finishReason: 'STOP' }],
      ...(modelVersion !== undefined ? { modelVersion } : {}),
    },
  };
}

const client = () => new GeminiClient({ apiKey: 'test-key-not-real', defaultModel: REQUESTED, maxRetries: 0 });
const REQ = { userPrompt: 'x' };

beforeEach(() => mockGenerateContent.mockReset());

describe('GeminiClient: served model version', () => {
  it('records the served version next to the requested id when they differ', async () => {
    mockGenerateContent.mockResolvedValueOnce(apiResponse('gemini-3.6-flash-002'));
    const res = await client().complete(REQ);
    expect(res.requestedModel).toBe(REQUESTED);
    expect(res.servedModelVersion).toBe('gemini-3.6-flash-002');
    expect(res.model).toBe('gemini-3.6-flash-002'); // unchanged behaviour: model = served when reported
  });

  it('records null when the API omits modelVersion, without crashing', async () => {
    mockGenerateContent.mockResolvedValueOnce(apiResponse());
    const res = await client().complete(REQ);
    expect(res.requestedModel).toBe(REQUESTED);
    expect(res.servedModelVersion).toBeNull();
    expect(res.model).toBe(REQUESTED); // unchanged behaviour: falls back to the requested id
    expect(res.content).toBe('{"ok":true}');
  });
});

describe('TrackingLlmClient: servedModels', () => {
  it('keeps a de-duplicated list of served versions, null for responses without one', async () => {
    mockGenerateContent
      .mockResolvedValueOnce(apiResponse('gemini-3.6-flash-002'))
      .mockResolvedValueOnce(apiResponse('gemini-3.6-flash-002'))
      .mockResolvedValueOnce(apiResponse())
      .mockResolvedValueOnce(apiResponse('gemini-3.6-flash-003'));
    const t = new TrackingLlmClient(client());
    for (let i = 0; i < 4; i++) await t.complete(REQ);

    expect(t.servedModels).toEqual(['gemini-3.6-flash-002', null, 'gemini-3.6-flash-003']);
    expect(t.getEffectiveModel()).toBe(REQUESTED);
    expect(t.take()).toEqual({ calls: 4, errors: 0, rateLimited: false, lastError: null });
  });

  it('is empty before any successful call and ignores failed calls', async () => {
    mockGenerateContent.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 500 }));
    const t = new TrackingLlmClient(client());
    expect(t.servedModels).toEqual([]);
    await expect(t.complete(REQ)).rejects.toThrow('boom');
    expect(t.servedModels).toEqual([]);
  });
});

describe('Mutation report: llmRequestedModel / llmServedModels', () => {
  const input: MutationReportInput = {
    generatedAt: '2026-10-29T00:00:00.000Z',
    scenariosPath: 'suite.json',
    repeat: 1,
    llmModel: REQUESTED,
    llmRequestedModel: REQUESTED,
    llmServedModels: ['gemini-3.6-flash-002', null],
    catalog: [],
    records: [],
    metrics: [],
  };

  it('stores both fields in the JSON and lists served versions in the Markdown', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'served-model-'));
    try {
      const { jsonPath } = writeMutationReport(input, dir);
      const json = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      expect(json.llmRequestedModel).toBe(REQUESTED);
      expect(json.llmServedModels).toEqual(['gemini-3.6-flash-002', null]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    expect(buildMutationMarkdown(input)).toContain('- LLM served model versions: gemini-3.6-flash-002, not reported');
  });

  it('omits the served line when no LLM was used', () => {
    const md = buildMutationMarkdown({ ...input, llmModel: null, llmRequestedModel: null, llmServedModels: [] });
    expect(md).not.toContain('served model versions');
    expect(md).toContain('LLM fallback: disabled');
  });
});
