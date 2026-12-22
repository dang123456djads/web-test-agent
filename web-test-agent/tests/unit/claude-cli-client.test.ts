import * as fs from 'fs';
import { ClaudeCliClient, CLAUDE_CLI_MODEL, CliExec, cleanEnv, toJsonSchema } from '../../src/llm/claude-cli-client';
import { LLMError, RateLimitError } from '../../src/llm/types';

// Canned CLI results: no process is started and no model is called
const ok = (over: object = {}) => ({
  type: 'result', subtype: 'success', is_error: false, stop_reason: 'end_turn', result: 'text',
  structured_output: { scenarios: [] }, usage: { input_tokens: 5, cache_read_input_tokens: 7, output_tokens: 3 },
  modelUsage: { [CLAUDE_CLI_MODEL]: {} }, ...over,
});
const client = (body: object, code = 0, seen?: (a: string[], i: string, o: any) => void) => {
  const exec: CliExec = async (a, i, o) => {
    seen?.(a, i, o);
    return { code, stdout: JSON.stringify(body), stderr: '' };
  };
  return new ClaudeCliClient({ exec });
};
const request = { systemPrompt: 'SYS', userPrompt: 'USER', maxTokens: 100, responseSchema: { type: 'object' } };

describe('ClaudeCliClient', () => {
  it('starts an isolated process: own system prompt, no tools, no customizations, empty folder', async () => {
    let checked = false;
    const res = await client(ok(), 0, (args, stdin, opts) => {
      expect(stdin).toBe('USER');
      expect(args[args.indexOf('--tools') + 1]).toBe('');
      for (const flag of ['--safe-mode', '--strict-mcp-config', '--no-session-persistence']) expect(args).toContain(flag);
      expect(fs.readFileSync(args[args.indexOf('--system-prompt-file') + 1], 'utf-8')).toBe('SYS');
      expect(fs.readdirSync(opts.cwd)).toEqual(['system.txt']);
      expect(opts.env['CLAUDE_CODE_MAX_OUTPUT_TOKENS']).toBe('100');
      checked = true;
    }).complete(request);
    expect(checked).toBe(true);
    expect(JSON.parse(res.content)).toEqual({ scenarios: [] });
    expect(res).toMatchObject({ servedModelVersion: CLAUDE_CLI_MODEL, usage: { inputTokens: 12, outputTokens: 3, totalTokens: 15 } });
  });

  it('refuses an answer from another model', async () => {
    await expect(client(ok({ modelUsage: { 'other-model': {} } })).complete(request)).rejects.toThrow(/other-model/);
  });

  it('refuses a missing structured output', async () => {
    await expect(client(ok({ structured_output: undefined })).complete(request)).rejects.toThrow(/no structured output/);
  });

  it('reports a usage limit as a rate limit and other failures as LLM errors', async () => {
    const limit = ok({ is_error: true, result: "You've hit your session limit" });
    await expect(client(limit, 1).complete(request)).rejects.toBeInstanceOf(RateLimitError);
    const login = client(ok({ is_error: true, result: 'Not logged in' }), 1).complete(request);
    await expect(login).rejects.toBeInstanceOf(LLMError);
    await expect(login).rejects.not.toBeInstanceOf(RateLimitError);
  });

  it('strips parent session variables and the non-standard enum format', () => {
    expect(cleanEnv({ CLAUDE_X: '1', ANTHROPIC_BASE_URL: 'u', GEMINI_API_KEY: 'k', PATH: 'p' })).toEqual({ PATH: 'p' });
    expect(toJsonSchema({ type: 'string', format: 'enum', enum: ['a'] })).toEqual({ type: 'string', enum: ['a'] });
  });
});
