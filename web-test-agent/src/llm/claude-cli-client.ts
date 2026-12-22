import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { LLMClient, LLMError, LLMRequest, LLMResponse, LLMTimeoutError, RateLimitError } from './types';

// ============================================================
// Claude Code CLI client – web-test-agent / src/llm/claude-cli-client.ts
// One request = one new `claude -p` process with the author's own Claude login
// (no API key). The process gets the caller's system prompt instead of Claude
// Code's, no tools, no CLAUDE.md / memory / MCP / settings, an empty working
// folder, and is not saved, so it knows nothing about this project.
// Registered for RQ1/RQ3 generation in docs/rq3-analysis-plan-v1.5-addendum.md.
// ============================================================

export const CLAUDE_CLI_MODEL = 'claude-opus-5-6';
export const CLAUDE_CLI_EFFORT = 'high';

export interface CliResult {
  code: number | null;
  stdout: string;
  stderr: string;
}
export type CliExec = (args: string[], stdin: string, opts: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number }) => Promise<CliResult>;

/** The parent session's Claude/Anthropic variables must not reach the child */
export function cleanEnv(env: NodeJS.ProcessEnv, maxTokens?: number): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!/^(CLAUDE|ANTHROPIC|GEMINI)/i.test(k)) out[k] = v;
  if (maxTokens) out['CLAUDE_CODE_MAX_OUTPUT_TOKENS'] = String(maxTokens);
  return out;
}

/** Gemini's `format: "enum"` marker is not JSON Schema; everything else is kept */
export function toJsonSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toJsonSchema);
  if (!schema || typeof schema !== 'object') return schema;
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([k, v]) => !(k === 'format' && v === 'enum'))
      .map(([k, v]) => [k, toJsonSchema(v)])
  );
}

const defaultExec: CliExec = (args, stdin, opts) =>
  new Promise((resolve, reject) => {
    const child = spawn('claude', args, { cwd: opts.cwd, env: opts.env, windowsHide: true });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, opts.timeoutMs);
    child.stdout.setEncoding('utf-8').on('data', (d) => (stdout += d));
    child.stderr.setEncoding('utf-8').on('data', (d) => (stderr += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new LLMError(`claude CLI could not start: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) reject(new LLMTimeoutError(`claude CLI gave no answer within ${Math.round(opts.timeoutMs / 1000)}s`));
      else resolve({ code, stdout, stderr });
    });
    child.stdin.on('error', () => undefined); // a dead child is reported by 'close'
    child.stdin.end(stdin, 'utf-8');
  });

export class ClaudeCliClient implements LLMClient {
  constructor(private readonly options: { exec?: CliExec; timeoutMs?: number } = {}) {}

  getEffectiveModel(): string {
    return CLAUDE_CLI_MODEL;
  }

  async complete(request: LLMRequest): Promise<LLMResponse> {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-cli-'));
    try {
      const systemFile = path.join(cwd, 'system.txt');
      fs.writeFileSync(systemFile, request.systemPrompt ?? '', 'utf-8');
      const args = [
        '-p', '--model', CLAUDE_CLI_MODEL, '--effort', CLAUDE_CLI_EFFORT, '--output-format', 'json',
        '--system-prompt-file', systemFile, '--tools', '', '--safe-mode', '--strict-mcp-config',
        '--disable-slash-commands', '--no-session-persistence',
      ];
      if (request.responseSchema) args.push('--json-schema', JSON.stringify(toJsonSchema(request.responseSchema)));
      const run = await (this.options.exec ?? defaultExec)(args, request.userPrompt, {
        cwd,
        env: cleanEnv(process.env, request.maxTokens),
        timeoutMs: this.options.timeoutMs ?? 15 * 60_000,
      });
      return this.parse(run, Boolean(request.responseSchema));
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  }

  private parse(run: CliResult, structured: boolean): LLMResponse {
    let r: any;
    try {
      r = JSON.parse(run.stdout);
    } catch {
      throw new LLMError(`claude CLI exit ${run.code}, output is not JSON: ${(run.stderr || run.stdout).slice(0, 300)}`);
    }
    if (run.code !== 0 || r.is_error || r.subtype !== 'success') {
      const message = `claude CLI ${r.subtype ?? 'error'}: ${String(r.result ?? run.stderr).slice(0, 300)}`;
      if (r.api_error_status === 429 || /usage limit|session limit|weekly limit|rate limit/i.test(message)) throw new RateLimitError(message);
      throw new LLMError(message, r.api_error_status ?? undefined);
    }
    // Refuse an answer from any other model (fallback): it would mix two generators
    const models = Object.keys(r.modelUsage ?? {});
    const served = models.find((m) => m.startsWith(CLAUDE_CLI_MODEL));
    if (!served) throw new LLMError(`claude CLI answered with ${models.join(', ') || 'an unknown model'}, expected ${CLAUDE_CLI_MODEL}`);
    if (structured && r.structured_output == null) throw new LLMError('claude CLI returned no structured output');
    const u = r.usage ?? {};
    const inputTokens = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    const outputTokens = u.output_tokens ?? 0;
    return {
      content: structured ? JSON.stringify(r.structured_output, null, 2) : String(r.result ?? ''),
      model: served,
      requestedModel: CLAUDE_CLI_MODEL,
      servedModelVersion: served,
      usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
      stopReason: r.stop_reason ?? undefined,
    };
  }
}
