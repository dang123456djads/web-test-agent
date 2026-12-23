import * as fs from 'fs';
import * as path from 'path';
import { PROJECT_ROOT } from '../experiment/project-paths';
import { ClaudeCliClient, CLAUDE_CLI_MODEL } from '../llm/claude-cli-client';
import { createDefaultLlmClient } from '../llm/default-client';
import { LLMClient, LLMError, LLMRequest, LLMResponse, LLMTimeoutError, RateLimitError } from '../llm/types';
import { DemoBridgeClient, demoBridgeDir, demoGenerationRunsDir } from './demo-llm';

// ============================================================
// Which AI answers the dashboard – web-test-agent / src/server/dashboard-llm.ts
//   gemini  GEMINI_API_KEY (as before; also what an omitted choice means)
//   claude  the Claude Code CLI with the user's own login, no API key; the
//           same isolated client as the research runs (claude-cli-client.ts)
// Demo mode (demo-llm.ts) replaces both. The choice is made per run by the
// user: nothing here ever falls back from one AI to the other.
// ============================================================

export const LLM_CHOICES = ['gemini', 'claude'] as const;
export type LlmChoice = (typeof LLM_CHOICES)[number];

export interface LlmOption {
  id: LlmChoice;
  name: string;
  model: string | null;
  available: boolean;
}

/** One request of the recorded runs took 26 s (median) and 42 s at most; a run is limited to 10 minutes */
const CLAUDE_TIMEOUT_MS = 3 * 60_000;

/** undefined = omitted (Gemini, as before the choice existed), null = not a known AI */
export function parseLlmChoice(value: unknown): LlmChoice | undefined | null {
  if (value === undefined || value === null || value === '') return undefined;
  return (LLM_CHOICES as readonly unknown[]).includes(value) ? (value as LlmChoice) : null;
}

/** Is the CLI on PATH? No process is started, so a missing login only shows at the first call */
export function claudeCliInstalled(env: NodeJS.ProcessEnv = process.env): boolean {
  // Node starts a bare "claude" on Windows only when it is an .exe
  const file = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const dirs = Object.entries(env).find(([k]) => k.toUpperCase() === 'PATH')?.[1] ?? '';
  return dirs.split(path.delimiter).some((d) => d.trim() !== '' && fs.existsSync(path.join(d, file)));
}

/** Tells the user what to do about the two failures only they can fix */
export class DashboardClaudeClient implements LLMClient {
  constructor(private readonly inner: LLMClient = new ClaudeCliClient({ timeoutMs: CLAUDE_TIMEOUT_MS })) {}

  getEffectiveModel(): string {
    return CLAUDE_CLI_MODEL;
  }

  async complete(request: LLMRequest): Promise<LLMResponse> {
    try {
      return await this.inner.complete(request);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof RateLimitError) throw new RateLimitError(`Claude đã hết hạn mức của gói đang dùng, hãy thử lại sau. (${message})`);
      if (err instanceof LLMTimeoutError) throw new LLMTimeoutError(`Claude không trả lời kịp. (${message})`);
      if (/not logged in|please run \/login|authentication|oauth/i.test(message)) {
        throw new LLMError(`Claude Code chưa đăng nhập: chạy lệnh "claude auth login" rồi thử lại. (${message})`, undefined, 'NOT_LOGGED_IN');
      }
      throw err;
    }
  }
}

/** Client of the chosen AI, or null when it is not set up */
export function createDashboardLlmClient(choice: LlmChoice = 'gemini'): LLMClient | null {
  const demo = demoBridgeDir();
  if (demo) return new DemoBridgeClient(demo);
  if (choice === 'claude') return claudeCliInstalled() ? new DashboardClaudeClient() : null;
  return createDefaultLlmClient();
}

/** Name for UI texts, so a demo never claims to be a real AI call */
export function dashboardLlmName(choice: LlmChoice = 'gemini'): string {
  if (demoBridgeDir()) return 'Claude, chế độ demo';
  return choice === 'claude' ? 'Claude' : 'Gemini';
}

export function missingLlmMessage(choice: LlmChoice = 'gemini'): string {
  return choice === 'claude' ? 'Chưa cài Claude Code trên máy này (không tìm thấy lệnh "claude")' : 'Chưa cấu hình Gemini (GEMINI_API_KEY)';
}

export function dashboardLlmOptions(): { demo: boolean; options: LlmOption[] } {
  return {
    demo: demoBridgeDir() !== null,
    options: LLM_CHOICES.map((id) => {
      const client = createDashboardLlmClient(id);
      return { id, name: dashboardLlmName(id), model: client?.getEffectiveModel?.() ?? null, available: client !== null };
    }),
  };
}

/**
 * Raw answers of dashboard generations. Git-ignored and outside data/generation-runs:
 * they are not research records and may hold the test account the user typed.
 */
export function dashboardGenerationRunsDir(): string {
  return demoGenerationRunsDir() ?? path.join(PROJECT_ROOT, 'tmp', 'dashboard', 'generation-runs');
}
