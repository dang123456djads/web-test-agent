/**
 * The AI choice of the dashboard (src/server/dashboard-llm.ts). Stub clients
 * and a fake PATH only: no process is started and no model is called.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { CLAUDE_CLI_MODEL } from '../../src/llm/claude-cli-client';
import { LLMClient, LLMError, LLMTimeoutError, RateLimitError } from '../../src/llm/types';
import { reproduceCommand } from '../../src/report-v2/builder';
import {
  claudeCliInstalled,
  createDashboardLlmClient,
  dashboardLlmOptions,
  DashboardClaudeClient,
  missingLlmMessage,
  parseLlmChoice,
} from '../../src/server/dashboard-llm';

const failing = (err: unknown): LLMClient => ({ complete: async () => { throw err; } });

describe('dashboard AI choice', () => {
  let bin: string;
  const saved = { ...process.env };
  beforeEach(() => {
    bin = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-choice-'));
    for (const k of Object.keys(process.env)) if (k.toUpperCase() === 'PATH') delete process.env[k];
    delete process.env['GEMINI_API_KEY'];
    delete process.env['DEMO_LLM_BRIDGE_DIR'];
    process.env['PATH'] = bin;
  });
  afterEach(() => {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
    fs.rmSync(bin, { recursive: true, force: true });
  });
  const install = () => fs.writeFileSync(path.join(bin, process.platform === 'win32' ? 'claude.exe' : 'claude'), '');

  it('omitted means Gemini, anything unknown is refused', () => {
    expect([undefined, null, ''].map(parseLlmChoice)).toEqual([undefined, undefined, undefined]);
    expect(['gemini', 'claude'].map(parseLlmChoice)).toEqual(['gemini', 'claude']);
    expect(['gpt', 1, {}].map(parseLlmChoice)).toEqual([null, null, null]);
  });

  it('Claude is offered only when its command line tool is on PATH, and never replaces a missing Gemini', () => {
    expect(claudeCliInstalled()).toBe(false);
    expect(createDashboardLlmClient('claude')).toBeNull();
    install();
    expect(createDashboardLlmClient('claude')).toBeInstanceOf(DashboardClaudeClient);
    expect(createDashboardLlmClient()).toBeNull();
    expect(createDashboardLlmClient('gemini')).toBeNull();
    expect(dashboardLlmOptions()).toEqual({
      demo: false,
      options: [
        { id: 'gemini', name: 'Gemini', model: null, available: false },
        { id: 'claude', name: 'Claude', model: CLAUDE_CLI_MODEL, available: true },
      ],
    });
    expect(missingLlmMessage('claude')).toMatch(/Claude Code/);
    expect(missingLlmMessage()).toMatch(/Gemini/);
  });

  it('passes answers through and explains the failures the user can fix', async () => {
    const answer = { content: 'x', model: CLAUDE_CLI_MODEL, usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
    expect(await new DashboardClaudeClient({ complete: async () => answer }).complete({ userPrompt: 'U' })).toBe(answer);

    const call = (err: unknown) => new DashboardClaudeClient(failing(err)).complete({ userPrompt: 'U' });
    await expect(call(new RateLimitError('session limit'))).rejects.toThrow(/hết hạn mức.*session limit/);
    await expect(call(new RateLimitError('session limit'))).rejects.toBeInstanceOf(RateLimitError);
    await expect(call(new LLMTimeoutError('180s'))).rejects.toThrow(/không trả lời kịp/);
    await expect(call(new LLMError('claude CLI success: Not logged in · Please run /login'))).rejects.toThrow(/claude auth login/);
    await expect(call(new LLMError('other'))).rejects.toThrow(/^other$/);
  });

  it('the reproduce command names the AI, except when no AI is used', () => {
    expect(reproduceCommand('u', 'c', 'generate', 'claude').command).toMatch(/--mode generate --llm claude$/);
    expect(reproduceCommand('u', 'c', 'library', 'claude').command).toMatch(/--mode library$/);
    expect(reproduceCommand('u', 'c', 'generate').command).toMatch(/--mode generate$/);
  });
});
