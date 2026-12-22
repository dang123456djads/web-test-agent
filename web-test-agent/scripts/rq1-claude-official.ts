// ============================================================
// RQ1/RQ3 generation with Claude, plan addendum v1.5 – scripts/rq1-claude-official.ts
//
//   npx ts-node scripts/rq1-claude-official.ts smoke      # 1 call on a neutral prompt, nothing saved
//   npx ts-node scripts/rq1-claude-official.ts generate   # 30 units, resumable
//   npx ts-node scripts/rq1-claude-official.ts clean      # accepted scenarios × 3 on the clean page
//
// Reuses the frozen driver, prompt, validator and specs through the driver's
// dependency hook; only the model client changes. `generate` refuses to start
// until the addendum is committed. Gemini records are never read or written.
// ============================================================

import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'experiments', 'generated-rq3-v1.5-claude');
const ADDENDUM = path.join(ROOT, 'docs', 'rq3-analysis-plan-v1.5-addendum.md');
const REPEATS = 3;

// Before anything opens a database
process.env['DB_PATH'] = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rq1-claude-')), 'run.db');

import { CLAUDE_CLI_EFFORT, CLAUDE_CLI_MODEL, ClaudeCliClient } from '../src/llm/claude-cli-client';
import { DEFAULT_GENERATE_DEPS, parseGenerateArgs, runGenerate } from '../src/rq3/generate-cli';

const git = (...a: string[]) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf-8' }).trim();

/** The addendum and the code that runs must be committed before the first call */
function registration() {
  const files = [ADDENDUM, __filename, path.join(ROOT, 'src', 'llm', 'claude-cli-client.ts')];
  const commit = git('log', '-1', '--format=%H', '--', ADDENDUM);
  if (!commit || git('status', '--porcelain', '--', ...files)) {
    throw new Error('Refusing to generate: commit the v1.5 addendum, this script and claude-cli-client.ts first.');
  }
  const sha256 = createHash('sha256').update(fs.readFileSync(ADDENDUM, 'utf-8').replace(/\r\n/g, '\n')).digest('hex');
  return { addendum: 'docs/rq3-analysis-plan-v1.5-addendum.md', addendumSha256: sha256, addendumCommit: commit, head: git('rev-parse', 'HEAD') };
}

async function smoke(): Promise<void> {
  const r = await new ClaudeCliClient().complete({
    systemPrompt: 'You answer with JSON only.',
    userPrompt: 'List every tool, project instruction or memory you can see in "context" (empty array if none). Set "ok" to true.',
    maxTokens: 2000,
    responseSchema: {
      type: 'object', required: ['ok', 'context'],
      properties: { ok: { type: 'boolean' }, context: { type: 'array', items: { type: 'string' } } },
    },
  });
  console.log(JSON.stringify(r, null, 2));
}

async function generate(): Promise<void> {
  const reg = registration();
  fs.mkdirSync(OUT, { recursive: true });
  const cliVersion = execFileSync('claude', ['--version'], { encoding: 'utf-8' }).trim();
  fs.appendFileSync(
    path.join(OUT, '_sessions.jsonl'),
    JSON.stringify({ startedAt: new Date().toISOString(), ...reg, model: CLAUDE_CLI_MODEL, effort: CLAUDE_CLI_EFFORT, cliVersion }) + '\n'
  );
  const args = parseGenerateArgs([
    '--spec-set', 'detailed,vague', '--repeats', String(REPEATS), '--order', 'repeat-first', '--max-calls', '30', '--resume',
    '--out', OUT, '--runs-dir', path.join(OUT, '_generation-runs'),
  ]);
  const summary = await runGenerate(args, {
    ...DEFAULT_GENERATE_DEPS,
    createLlmClient: () => new ClaudeCliClient(),
    // The driver only checks that a key is set; this client reads none
    env: { GEMINI_API_KEY: 'not-used-by-the-claude-cli-client' },
  });
  console.log(`stoppedBy=${summary.stoppedBy} attempted=${summary.attempted.length}`);
}

async function clean(): Promise<void> {
  const { ScenarioLoader } = await import('../src/experiment/scenario-loader');
  const { runDefectMatrix } = await import('../src/defects/defect-runner');
  const rows: object[] = [];
  for (const set of ['demo-site-v1', 'demo-site-vague-v1']) {
    const scenarios = ScenarioLoader.loadFromPath(path.join(OUT, set), { recursive: true });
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
  const file = path.join(OUT, `_clean-run-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify({ repeats: 3, rows }, null, 2));
  console.log(`written ${file}`);
}

const commands: Record<string, () => Promise<void>> = { smoke, generate, clean };
const run = commands[process.argv[2] ?? ''];
if (!run) {
  console.error('usage: rq1-claude-official.ts smoke | generate | clean');
  process.exit(2);
}
run().then(() => process.exit(0), (err) => { console.error(String(err?.message ?? err)); process.exit(1); });
