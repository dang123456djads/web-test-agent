// ============================================================
// EXPLORATORY RQ1 run answered by a Claude Code session – scripts/rq1-claude-session.ts
//
//   npx ts-node scripts/rq1-claude-session.ts generate   # writes requests, waits for the answers
//   npx ts-node scripts/rq1-claude-session.ts clean      # accepted scenarios × 3 on the clean page
//
// NOT part of the registered plan (docs/rq3-analysis-plan.md fixes Gemini) and
// NOT Gemini output. It reuses the frozen driver, prompt, validator and specs
// unchanged, through the driver's own dependency hook, and swaps only the model.
// Everything lands in experiments/exploratory-rq1-claude/: the official folders
// (experiments/generated-rq3*, data/generation-runs, reports/defects) and the
// project databases are never written. No seeded defect is ever enabled here.
//
// Known differences from the Gemini arm: no temperature control, no enforced
// response schema, no token counts, one repeat only (answers written in one
// session are not independent), and the session has seen project files.
// ============================================================

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'experiments', 'exploratory-rq1-claude');
export const MODEL_LABEL = 'claude-opus-5-6 via Claude Code session (exploratory, not Gemini)';

// Before anything opens a database
process.env['DB_PATH'] = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rq1-claude-')), 'run.db');

import { LLMClient, LLMRequest, LLMResponse } from '../src/llm/types';
import { DemoBridgeClient } from '../src/server/demo-llm';
import { DEFAULT_GENERATE_DEPS, parseGenerateArgs, runGenerate } from '../src/rq3/generate-cli';

/** File bridge that names the model that really answered */
class ClaudeSessionClient implements LLMClient {
  private readonly bridge = new DemoBridgeClient(path.join(OUT, 'bridge'), { timeoutMs: 60 * 60_000 });
  getEffectiveModel(): string {
    return MODEL_LABEL;
  }
  async complete(request: LLMRequest): Promise<LLMResponse> {
    const r = await this.bridge.complete(request);
    return { ...r, model: MODEL_LABEL, requestedModel: MODEL_LABEL, servedModelVersion: MODEL_LABEL, stopReason: 'session' };
  }
}

async function generate(): Promise<void> {
  const args = parseGenerateArgs([
    '--spec-set', 'detailed,vague', '--repeats', '1', '--max-calls', '10', '--resume',
    '--out', path.join(OUT, 'generated'), '--runs-dir', path.join(OUT, 'generation-runs'),
  ]);
  const summary = await runGenerate(args, {
    ...DEFAULT_GENERATE_DEPS,
    createLlmClient: () => new ClaudeSessionClient(),
    // The driver only checks that a key is set; no key is read or used by this client
    env: { GEMINI_API_KEY: 'not-used-by-the-claude-session-client' },
  });
  console.log(JSON.stringify({ stoppedBy: summary.stoppedBy, attempted: summary.attempted }, null, 2));
}

async function clean(): Promise<void> {
  const { ScenarioLoader } = await import('../src/experiment/scenario-loader');
  const { runDefectMatrix } = await import('../src/defects/defect-runner');
  const sets = ['demo-site-v1', 'demo-site-vague-v1'].filter((s) => fs.existsSync(path.join(OUT, 'generated', s)));
  const rows: object[] = [];
  for (const set of sets) {
    const scenarios = ScenarioLoader.loadFromPath(path.join(OUT, 'generated', set), { recursive: true });
    // Empty defect list: the clean page only
    const records = await runDefectMatrix(scenarios, [], {
      configurations: ['baseline'], repeat: 3, runner: { timeoutMs: 3000, llmClient: null },
    });
    for (const s of scenarios) {
      const runs = records.filter((r) => r.scenarioId === s.id);
      rows.push({
        set, scenarioId: s.id, name: s.testCase.name,
        verdicts: runs.map((r) => r.verdict), failureKinds: runs.map((r) => r.failureKind),
        valid: runs.length === 3 && runs.every((r) => r.verdict === 'PASS'),
      });
    }
  }
  const file = path.join(OUT, `clean-run-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify({ model: MODEL_LABEL, exploratory: true, repeats: 3, rows }, null, 2));
  console.log(`written ${file}`);
}

const command = process.argv[2];
const run = command === 'generate' ? generate : command === 'clean' ? clean : null;
if (!run) {
  console.error('usage: rq1-claude-session.ts generate | clean');
  process.exit(2);
}
run().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
