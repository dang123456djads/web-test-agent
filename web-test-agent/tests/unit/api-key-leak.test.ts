import * as fs from 'fs';
import * as path from 'path';
import { GeminiClient } from '../../src/llm/gemini-client';
import { RequirementTestGenerator } from '../../src/generator/requirement-generator';
import { CompactElement } from '../../src/observer/types';

describe('BƯỚC 4: Xác minh khẳng định về API key (Leak Verification)', () => {
  const FAKE_SECRET_KEY = 'TEST_SECRET_KEY_12345';
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  const mockElements: CompactElement[] = [
    { tag: 'input', id: 'email', role: 'textbox' },
    { tag: 'input', id: 'password', role: 'textbox' },
    { tag: 'button', id: 'login-btn', role: 'button' },
  ];

  it('does NOT leak API key on HTTP 503 (Service Unavailable) across error.message, error.stack, and generation-run record', async () => {
    global.fetch = jest.fn().mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          error: {
            code: 503,
            message: 'The model is overloaded. Please try again later.',
            status: 'UNAVAILABLE',
          },
        }),
        {
          status: 503,
          statusText: 'Service Unavailable',
          headers: { 'Content-Type': 'application/json' },
        }
      );
    });

    const client = new GeminiClient({ apiKey: FAKE_SECRET_KEY, maxRetries: 0 });
    const generator = new RequirementTestGenerator(client);

    let recordedRun: any = null;
    jest.spyOn(generator as any, 'recordGenerationRun').mockImplementation((data: any) => {
      recordedRun = data;
    });

    let caughtError: any = null;
    try {
      await generator.generateFromRequirement(
        'http://localhost:3000',
        'Demo Site',
        'User logs in',
        mockElements,
        [],
        'admin@example.com / password123',
        'valid login -> #dashboard-page',
        { saveScenarios: false }
      );
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeDefined();
    // 1. Verify error.message does not leak secret key
    expect(caughtError.message).not.toContain(FAKE_SECRET_KEY);
    // 2. Verify error.stack does not leak secret key
    expect(caughtError.stack ?? '').not.toContain(FAKE_SECRET_KEY);
    // 3. Verify recorded run JSON does not leak secret key
    expect(recordedRun).toBeDefined();
    const runJsonString = JSON.stringify(recordedRun);
    expect(runJsonString).not.toContain(FAKE_SECRET_KEY);
    expect(recordedRun.error).not.toBeNull();
    expect(recordedRun.error).not.toContain(FAKE_SECRET_KEY);
    // 4. Verify request URL passed to mocked fetch does not leak secret key
    const fetchMock = global.fetch as jest.Mock;
    expect(fetchMock).toHaveBeenCalled();
    for (const call of fetchMock.mock.calls) {
      const urlArg = call[0];
      const urlString = typeof urlArg === 'string' ? urlArg : (urlArg?.url ?? String(urlArg));
      expect(urlString).not.toContain(FAKE_SECRET_KEY);
    }
  });

  it('does NOT leak API key on HTTP 400 (Bad Request) across error.message, error.stack, and generation-run record', async () => {
    global.fetch = jest.fn().mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          error: {
            code: 400,
            message: 'API key not valid. Please pass a valid API key.',
            status: 'INVALID_ARGUMENT',
          },
        }),
        {
          status: 400,
          statusText: 'Bad Request',
          headers: { 'Content-Type': 'application/json' },
        }
      );
    });

    const client = new GeminiClient({ apiKey: FAKE_SECRET_KEY, maxRetries: 0 });
    const generator = new RequirementTestGenerator(client);

    let recordedRun: any = null;
    jest.spyOn(generator as any, 'recordGenerationRun').mockImplementation((data: any) => {
      recordedRun = data;
    });

    let caughtError: any = null;
    try {
      await generator.generateFromRequirement(
        'http://localhost:3000',
        'Demo Site',
        'User logs in',
        mockElements,
        [],
        'admin@example.com / password123',
        'valid login -> #dashboard-page',
        { saveScenarios: false }
      );
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeDefined();
    // 1. Verify error.message does not leak secret key
    expect(caughtError.message).not.toContain(FAKE_SECRET_KEY);
    // 2. Verify error.stack does not leak secret key
    expect(caughtError.stack ?? '').not.toContain(FAKE_SECRET_KEY);
    // 3. Verify recorded run JSON does not leak secret key
    expect(recordedRun).toBeDefined();
    const runJsonString = JSON.stringify(recordedRun);
    expect(runJsonString).not.toContain(FAKE_SECRET_KEY);
    expect(recordedRun.error).not.toBeNull();
    expect(recordedRun.error).not.toContain(FAKE_SECRET_KEY);
    // 4. Verify request URL passed to mocked fetch does not leak secret key
    const fetchMock = global.fetch as jest.Mock;
    expect(fetchMock).toHaveBeenCalled();
    for (const call of fetchMock.mock.calls) {
      const urlArg = call[0];
      const urlString = typeof urlArg === 'string' ? urlArg : (urlArg?.url ?? String(urlArg));
      expect(urlString).not.toContain(FAKE_SECRET_KEY);
    }
  });

  it('does NOT contain API key-like strings (AIza..., AQ.Ab...) in .env.example', () => {
    const envExamplePath = path.resolve(__dirname, '../../.env.example');
    expect(fs.existsSync(envExamplePath)).toBe(true);
    const content = fs.readFileSync(envExamplePath, 'utf8');

    // Key-like strings: AIza..., AQ.Ab...
    const keyPattern = /(?:AIza|AQ\.Ab)[0-9A-Za-z_-]{10,}/g;
    const matches = content.match(keyPattern) || [];
    expect(matches).toEqual([]);
  });
});
