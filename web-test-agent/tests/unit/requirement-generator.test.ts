import { RequirementTestGenerator } from '../../src/generator/requirement-generator';
import { LLMClient } from '../../src/llm/llm-client';
import { GeminiClient } from '../../src/llm/gemini-client';
import { LLMResponse } from '../../src/llm/types';

describe('RequirementTestGenerator - Generation Run Reliability (Bước 3)', () => {
  const sampleFencedResponse = '```json\n' + JSON.stringify({
    scenarios: [
      {
        name: 'Valid Login',
        description: 'User logs in with valid credentials',
        category: 'positive',
        isPositive: true,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [
          { type: 'element_visible', target: '#dashboard-page', description: 'Dashboard visible' },
        ],
        oracle_confidence: 'high',
      },
    ],
  }) + '\n```';

  const mockElements: any[] = [
    { id: 'email', selector: '#email', tagName: 'input', role: 'textbox' },
    { id: 'password', selector: '#password', tagName: 'input', role: 'textbox' },
    { id: 'login-btn', selector: '#login-btn', tagName: 'button', role: 'button' },
    { id: 'dashboard-page', selector: '#dashboard-page', tagName: 'div', role: 'generic' },
  ];

  it('3a. when recordGenerationRun throws on write, generate still returns LLM result and no error run is recorded', async () => {
    const mockLlmClient: LLMClient = {
      complete: jest.fn().mockResolvedValue({
        content: sampleFencedResponse,
        model: 'gemini-1.5-pro-mock',
        usage: { inputTokens: 100, outputTokens: 50, thinkingTokens: 0, totalTokens: 150 },
      } as LLMResponse),
    } as unknown as LLMClient;

    const generator = new RequirementTestGenerator(mockLlmClient);

    const recordSpy = jest.spyOn(generator as any, 'recordGenerationRun').mockImplementation(() => {
      throw new Error('EACCES: permission denied or disk error');
    });

    // Should NOT throw! The LLM result must be preserved and returned to caller
    const result = await generator.generateFromRequirement(
      'http://localhost:3000',
      'Demo Site',
      'User can log in with valid credentials',
      mockElements,
      [],
      'admin@example.com / password123',
      'valid login -> #dashboard-page',
      { saveScenarios: false }
    );

    expect(result).toBeDefined();
    expect(result.scenarios.length).toBe(1);
    expect(result.scenarios[0].scenario.testCase.name).toBe('Valid Login');
    // Step 3a: failed write is not silent, populated in runRecordError
    expect(result.runRecordError).toBe('EACCES: permission denied or disk error');

    // recordGenerationRun should have been called for success, but NEVER for error
    expect(recordSpy).toHaveBeenCalledTimes(1);
    expect((recordSpy.mock.calls[0][0] as any).error).toBeNull();
  });

  it('3b. rawResponse retains verbatim markdown fence, and cleanedResponse contains stripped JSON', async () => {
    const mockLlmClient: LLMClient = {
      complete: jest.fn().mockResolvedValue({
        content: sampleFencedResponse,
        model: 'gemini-1.5-pro-mock',
        usage: { inputTokens: 100, outputTokens: 50, thinkingTokens: 0, totalTokens: 150 },
      } as LLMResponse),
    } as unknown as LLMClient;

    const generator = new RequirementTestGenerator(mockLlmClient);

    let capturedRun: any = null;
    jest.spyOn(generator as any, 'recordGenerationRun').mockImplementation((data: any) => {
      capturedRun = data;
    });

    await generator.generateFromRequirement(
      'http://localhost:3000',
      'Demo Site',
      'User can log in with valid credentials',
      mockElements,
      [],
      'admin@example.com / password123',
      'valid login -> #dashboard-page',
      { saveScenarios: false }
    );

    expect(capturedRun).toBeDefined();
    // rawResponse must contain verbatim markdown code fences
    expect(capturedRun.rawResponse).toBe(sampleFencedResponse);
    expect(capturedRun.rawResponse).toContain('```json');
    // cleanedResponse must have markdown code fences stripped
    expect(capturedRun.cleanedResponse).toBeDefined();
    expect(capturedRun.cleanedResponse).not.toBeNull();
    expect(capturedRun.cleanedResponse).not.toContain('```');
  });

  it('3c. a client without getEffectiveModel method gives requestedModel null', async () => {
    const mockLlmClient: LLMClient = {
      complete: jest.fn().mockResolvedValue({
        content: sampleFencedResponse,
        model: 'gemini-1.5-flash-actual',
        usage: { inputTokens: 100, outputTokens: 50, thinkingTokens: 0, totalTokens: 150 },
      } as LLMResponse),
      // getEffectiveModel is deliberately omitted
    };

    const generator = new RequirementTestGenerator(mockLlmClient);

    let capturedRun: any = null;
    jest.spyOn(generator as any, 'recordGenerationRun').mockImplementation((data: any) => {
      capturedRun = data;
    });

    await generator.generateFromRequirement(
      'http://localhost:3000',
      'Demo Site',
      'User can log in with valid credentials',
      mockElements,
      [],
      'admin@example.com / password123',
      'valid login -> #dashboard-page',
      { saveScenarios: false }
    );

    expect(capturedRun).toBeDefined();
    expect(capturedRun.requestedModel).toBeNull();
    expect(capturedRun.servedModelVersion).toBe('gemini-1.5-flash-actual');
  });

  it('3d. requestedModel uses getEffectiveModel from GeminiClient when not explicitly set in request', async () => {
    const geminiClient = new GeminiClient({ apiKey: 'fake-key', defaultModel: 'gemini-custom-model' });
    jest.spyOn(geminiClient, 'complete').mockResolvedValue({
      content: sampleFencedResponse,
      model: 'gemini-custom-model-served',
      usage: { inputTokens: 100, outputTokens: 50, thinkingTokens: 0, totalTokens: 150 },
    } as LLMResponse);

    const generator = new RequirementTestGenerator(geminiClient);

    let capturedRun: any = null;
    jest.spyOn(generator as any, 'recordGenerationRun').mockImplementation((data: any) => {
      capturedRun = data;
    });

    const result = await generator.generateFromRequirement(
      'http://localhost:3000',
      'Demo Site',
      'User can log in with valid credentials',
      mockElements,
      [],
      'admin@example.com / password123',
      'valid login -> #dashboard-page',
      { saveScenarios: false }
    );

    expect(capturedRun).toBeDefined();
    expect(capturedRun.requestedModel).toBe('gemini-custom-model');
    expect(capturedRun.servedModelVersion).toBe('gemini-custom-model-served');
    expect(result.runRecordError).toBeNull();
  });
});
