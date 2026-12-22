// ============================================================
// RQ2 locator recovery with the Claude fallback, plan addendum v1.7 – scripts/rq2-claude-official.ts
//
//   npx ts-node scripts/rq2-claude-official.ts check   # wiring only: no browser, no call
//   npx ts-node scripts/rq2-claude-official.ts smoke   # 1 call on a neutral prompt, nothing saved
//   npx ts-node scripts/rq2-claude-official.ts run     # 25 mutations × 2 configurations × 3 repeats
//
// Runs the unchanged mutation CLI (src/mutations/cli.ts); only the default LLM
// client is replaced. Every request and answer is kept in _llm-calls.jsonl.
// `run` refuses to start until the addendum and this code are committed.
// ============================================================

import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'reports', 'mutations-v1.7-claude');
const ADDENDUM = path.join(ROOT, 'docs', 'rq2-addendum-v1.7.md');

// Before anything opens a database
process.env['DB_PATH'] = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rq2-claude-')), 'run.db');

import { CLAUDE_CLI_EFFORT, ClaudeCliClient } from '../src/llm/claude-cli-client';
import * as defaultClient from '../src/llm/default-client';
import { LLMClient, LLMRequest, LLMResponse } from '../src/llm/types';
import { resolveLlm, runMutationCli } from '../src/mutations/cli';

/** Keeps the raw answers: the matrix report stores only call counts */
class RecordingClient implements LLMClient {
  constructor(private readonly inner: ClaudeCliClient, private readonly file: string) {}
  getEffectiveModel(): string {
    return this.inner.getEffectiveModel();
  }
  async complete(request: LLMRequest): Promise<LLMResponse> {
    const at = new Date().toISOString();
    try {
      const response = await this.inner.complete(request);
      fs.appendFileSync(this.file, JSON.stringify({ at, request, response }) + '\n');
      return response;
    } catch (err) {
      fs.appendFileSync(this.file, JSON.stringify({ at, request, error: String((err as Error)?.message ?? err) }) + '\n');
      throw err;
    }
  }
}

function useClaude(callsFile: string): void {
  (defaultClient as { createDefaultLlmClient: () => LLMClient | null }).createDefaultLlmClient = () =>
    new RecordingClient(new ClaudeCliClient(), callsFile);
}

const git = (...a: string[]) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf-8' }).trim();

async function run(): Promise<void> {
  const files = [ADDENDUM, __filename, 'src/llm', 'src/mutations', 'src/grounding', 'src/healing', 'src/experiment', 'demo-site', 'experiments/mutations'];
  const commit = git('log', '-1', '--format=%H', '--', ADDENDUM);
  if (!commit || git('status', '--porcelain', '--', ...files)) {
    throw new Error('Refusing to run: commit the v1.7 addendum and the RQ2 code first.');
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.appendFileSync(
    path.join(OUT, '_sessions.jsonl'),
    JSON.stringify({
      startedAt: new Date().toISOString(),
      addendumCommit: commit,
      addendumSha256: createHash('sha256').update(fs.readFileSync(ADDENDUM, 'utf-8').replace(/\r\n/g, '\n')).digest('hex'),
      head: git('rev-parse', 'HEAD'),
      effort: CLAUDE_CLI_EFFORT,
      cliVersion: execFileSync('claude', ['--version'], { encoding: 'utf-8' }).trim(),
    }) + '\n'
  );
  useClaude(path.join(OUT, '_llm-calls.jsonl'));
  await runMutationCli(['--config', 'grounding-only,full-agent', '--repeat', '3', '--output', OUT]);
}

async function check(): Promise<void> {
  useClaude(path.join(os.tmpdir(), 'unused.jsonl'));
  console.log(`mutation CLI would use: ${resolveLlm(['full-agent'], false).llmModel}`);
}

async function smoke(): Promise<void> {
  const r = await new ClaudeCliClient().complete({ systemPrompt: 'Answer with one JSON object only.', userPrompt: 'Return {"ok": true}.', maxTokens: 4096 });
  console.log(JSON.stringify(r));
}

const commands: Record<string, () => Promise<void>> = { check, smoke, run };
const command = commands[process.argv[2] ?? ''];
if (!command) {
  console.error('usage: rq2-claude-official.ts check | smoke | run');
  process.exit(2);
}
command().then(() => process.exit(0), (err) => { console.error(String(err?.message ?? err)); process.exit(1); });
