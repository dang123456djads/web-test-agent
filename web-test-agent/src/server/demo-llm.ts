import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { createDefaultLlmClient } from '../llm/default-client';
import { LLMClient, LLMError, LLMRequest, LLMResponse, LLMTimeoutError } from '../llm/types';
import { getLogger } from '../logger';
import { PROJECT_ROOT } from '../experiment/project-paths';

// ============================================================
// Demo LLM bridge – web-test-agent / src/server/demo-llm.ts
// DEMO / DEVELOPMENT ONLY. Its answers are not Gemini output and are never
// research data. Every LLM request of the dashboard is written to
//   <bridge>/requests/<id>.json
// and answered by a Claude Code session that writes the raw answer text to
//   <bridge>/responses/<id>.txt      (or <id>.error.txt to fail the call)
// No API key and no network. Runs are labelled with DEMO_MODEL_ID.
//
// Only the dashboard (src/server) uses this factory. The research CLIs
// (rq3, mutations, defects, experiment) build their client elsewhere and
// cannot reach the bridge. The bridge also refuses to start unless the
// database and the generated-test records are redirected out of the
// project's data folders. Started by src/server/demo-dashboard.ts.
// ============================================================

const log = getLogger('demo-llm');

export const DEMO_MODEL_ID = 'demo-claude-session (not Gemini)';
const DEFAULT_TIMEOUT_MS = 4 * 60_000;
const DEFAULT_POLL_MS = 500;

type Env = Record<string, string | undefined>;

export interface DemoBridgeOptions {
  timeoutMs?: number;
  pollMs?: number;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class DemoBridgeClient implements LLMClient {
  private readonly requests: string;
  private readonly responses: string;
  private readonly timeoutMs: number;
  private readonly pollMs: number;

  constructor(dir: string, options: DemoBridgeOptions = {}) {
    this.requests = path.join(dir, 'requests');
    this.responses = path.join(dir, 'responses');
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.pollMs = options.pollMs ?? DEFAULT_POLL_MS;
    fs.mkdirSync(this.requests, { recursive: true });
    fs.mkdirSync(this.responses, { recursive: true });
  }

  getEffectiveModel(): string {
    return DEMO_MODEL_ID;
  }

  async complete(request: LLMRequest): Promise<LLMResponse> {
    const id = `${new Date().toISOString().replace(/[:.]/g, '-')}_${randomUUID().slice(0, 8)}`;
    const requestFile = path.join(this.requests, `${id}.json`);
    const answerFile = path.join(this.responses, `${id}.txt`);
    const errorFile = path.join(this.responses, `${id}.error.txt`);
    // Rename so a watcher never sees a half-written request
    fs.writeFileSync(`${requestFile}.tmp`, JSON.stringify({ id, answerFile, ...request }, null, 2));
    fs.renameSync(`${requestFile}.tmp`, requestFile);
    log.info({ event: 'demo_request_waiting', id, timeoutMs: this.timeoutMs }, 'Waiting for the Claude session to answer');

    const deadline = Date.now() + this.timeoutMs;
    let lastSize = -1;
    while (Date.now() < deadline) {
      if (fs.existsSync(errorFile)) {
        throw new LLMError(`Demo bridge: ${fs.readFileSync(errorFile, 'utf-8').trim()}`, undefined, 'DEMO_ERROR');
      }
      if (fs.existsSync(answerFile)) {
        // Read only once the size is stable over two polls (the writer has finished)
        const size = fs.statSync(answerFile).size;
        if (size > 0 && size === lastSize) {
          return {
            content: fs.readFileSync(answerFile, 'utf-8').replace(/^\uFEFF/, ''),
            model: DEMO_MODEL_ID,
            requestedModel: DEMO_MODEL_ID,
            servedModelVersion: DEMO_MODEL_ID,
            // Not measured: a chat session reports no token usage per answer
            usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
            stopReason: 'demo',
          };
        }
        lastSize = size;
      }
      await sleep(this.pollMs);
    }
    throw new LLMTimeoutError(`Demo bridge: no answer for request ${id} within ${Math.round(this.timeoutMs / 1000)}s`);
  }
}

function isInside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Bridge folder when demo mode is on, else null. Throws when demo output would land in the project's data. */
export function demoBridgeDir(env: Env = process.env): string | null {
  const dir = env['DEMO_LLM_BRIDGE_DIR']?.trim();
  if (!dir) return null;
  const protectedDirs = ['data', 'experiments'].map((d) => path.join(PROJECT_ROOT, d));
  const outputs: Array<[string, string | undefined]> = [
    ['DEMO_LLM_BRIDGE_DIR', dir],
    ['DB_PATH', env['DB_PATH']],
    ['PRODUCT_GEN_OUT_ROOT', env['PRODUCT_GEN_OUT_ROOT']],
  ];
  for (const [name, value] of outputs) {
    if (!value?.trim() || protectedDirs.some((p) => isInside(p, value))) {
      throw new Error(`Demo LLM bridge refused: ${name} must point outside data/ and experiments/ (use "npm run dashboard:demo")`);
    }
  }
  return path.resolve(dir);
}

/** LLM client of the dashboard: the demo bridge when demo mode is on, else the default (Gemini or null) */
export function createDashboardLlmClient(): LLMClient | null {
  const dir = demoBridgeDir();
  return dir ? new DemoBridgeClient(dir) : createDefaultLlmClient();
}

/** Name of the answering model for UI texts, so a demo never claims to be Gemini */
export function dashboardLlmName(): string {
  return demoBridgeDir() ? 'Claude, chế độ demo' : 'Gemini';
}

/** Where demo mode puts the requirement generator's run records; undefined = default data/generation-runs */
export function demoGenerationRunsDir(): string | undefined {
  const dir = demoBridgeDir();
  return dir ? path.join(dir, 'generation-runs') : undefined;
}
