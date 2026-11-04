/**
 * Unit Tests – RQ3 generation driver (src/rq3/generate-cli.ts)
 * Stubbed LLM and observer only: no network, no browser. Output and run
 * records go to temp folders.
 */

import * as fs from 'fs';
import * as path from 'path';
import { GenerateArgs, GenerateDeps, parseGenerateArgs, runGenerate } from '../../src/rq3/generate-cli';
import { LLMClient, LLMRequest, LLMResponse, RateLimitError } from '../../src/llm/types';
import { PROMPT_VERSION } from '../../src/generator/requirement-generator';
import { uniqueTempDir } from '../helpers/temp-dir';

const SPECS = path.resolve(__dirname, '../../experiments/specs/demo-site');

const SCENARIO_JSON = JSON.stringify({
  scenarios: [
    {
      name: 'Đăng nhập hợp lệ',
      description: 'Tài khoản hợp lệ vào Dashboard',
      category: 'positive',
      isPositive: true,
      preconditions: [],
      steps: [
        { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Ô Email' },
        { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Ô Password' },
        { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Nút Đăng nhập' },
      ],
      assertions: [{ type: 'url_contains', expected: '#dashboard', description: 'URL chứa #dashboard' }],
      oracle_confidence: 'high',
      oracle_confidence_reason: 'Expected outcome given',
      validationFlags: [],
    },
  ],
});

class StubLlm implements LLMClient {
  calls = 0;
  constructor(private readonly behaviour: (call: number) => 'ok' | '429' | 'bad-json' = () => 'ok') {}
  async complete(_request: LLMRequest): Promise<LLMResponse> {
    this.calls++;
    const b = this.behaviour(this.calls);
    if (b === '429') throw new RateLimitError('[429 Too Many Requests] quota exceeded');
    return {
      content: b === 'bad-json' ? 'not json at all' : SCENARIO_JSON,
      model: 'stub-model-001',
      requestedModel: 'stub-model',
      servedModelVersion: 'stub-model-001',
      usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
    } as LLMResponse;
  }
  getEffectiveModel(): string {
    return 'stub-model';
  }
}

function setup(extra: string[] = [], behaviour?: (call: number) => 'ok' | '429' | 'bad-json') {
  const out = uniqueTempDir('rq3-out');
  const runs = uniqueTempDir('rq3-runs');
  const args: GenerateArgs = parseGenerateArgs(['--specs', SPECS, '--out', out, '--runs-dir', runs, ...extra]);
  const llm = new StubLlm(behaviour);
  const observe = jest.fn(async () => ({
    title: 'Demo Site – Web Test Agent',
    elements: [
      { tag: 'input', id: 'email', name: 'email', type: 'email', placeholder: 'admin@example.com' },
      { tag: 'input', id: 'password', name: 'password', type: 'password' },
      { tag: 'button', id: 'login-btn', accessibleName: 'Đăng nhập', visibleText: 'Đăng nhập' },
    ],
    pageSignals: [],
    states: ['load', 'after-login'],
  }));
  const lines: string[] = [];
  const createLlmClient = jest.fn(() => llm);
  const deps: GenerateDeps = { createLlmClient, observe, env: { GEMINI_API_KEY: 'test-key-not-real' }, log: (l) => lines.push(l) };
  const cleanup = () => {
    fs.rmSync(out, { recursive: true, force: true });
    fs.rmSync(runs, { recursive: true, force: true });
  };
  return { out, runs, args, llm, observe, createLlmClient, deps, lines, cleanup };
}

const runsLog = (out: string) =>
  fs
    .readFileSync(path.join(out, 'demo-site-v1', '_runs.jsonl'), 'utf-8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));

describe('rq3:generate dry run', () => {
  it('prints the plan: 5 specs × 3 repeats = 15 calls, 45 worst-case requests, and calls or writes nothing', async () => {
    const t = setup(['--dry-run']);
    try {
      const s = await runGenerate(t.args, t.deps);
      expect(s.stoppedBy).toBe('dry_run');
      expect(s.plan.units).toHaveLength(15);
      expect(s.plan.expectedCalls).toBe(15);
      expect(s.plan.worstCaseHttpRequests).toBe(45);
      expect(s.plan.runnableUnits).toBe(15);
      expect(t.createLlmClient).not.toHaveBeenCalled();
      expect(t.observe).not.toHaveBeenCalled();
      expect(fs.existsSync(t.out)).toBe(false);
      expect(fs.existsSync(t.runs)).toBe(false);
      expect(t.lines.join('\n')).toMatch(/LLM calls\s+: 15 expected/);
    } finally {
      t.cleanup();
    }
  });

  it('says when the plan would exceed --max-calls', async () => {
    const t = setup(['--dry-run', '--max-calls', '4']);
    try {
      const s = await runGenerate(t.args, t.deps);
      expect(s.plan.runnableUnits).toBe(4);
      expect(t.lines.join('\n')).toMatch(/WOULD STOP after 4 unit\(s\)/);
    } finally {
      t.cleanup();
    }
  });

  it('writes the plan file only when asked', async () => {
    const t = setup(['--dry-run', '--only', 'login', '--repeats', '2']);
    const planFile = path.join(t.out + '-plan', 'plan.json');
    t.args.planFile = planFile;
    try {
      await runGenerate(t.args, t.deps);
      const plan = JSON.parse(fs.readFileSync(planFile, 'utf-8'));
      expect(plan.todo.map((u: any) => `${u.specId}/r${u.repeat}`)).toEqual(['login/r1', 'login/r2']);
    } finally {
      fs.rmSync(path.dirname(planFile), { recursive: true, force: true });
      t.cleanup();
    }
  });
});

describe('rq3:generate safeguards', () => {
  it('refuses to run without GEMINI_API_KEY', async () => {
    const t = setup(['--only', 'login', '--repeats', '1']);
    try {
      await expect(runGenerate(t.args, { ...t.deps, env: { GEMINI_API_KEY: '  ' } })).rejects.toThrow(
        'GEMINI_API_KEY is empty: refusing to run RQ3 generation'
      );
      expect(t.llm.calls).toBe(0);
    } finally {
      t.cleanup();
    }
  });

  it('stops at --max-calls and says so', async () => {
    const t = setup(['--repeats', '1', '--max-calls', '2']);
    try {
      const s = await runGenerate(t.args, t.deps);
      expect(s.stoppedBy).toBe('budget');
      expect(s.llmCalls).toBe(2);
      expect(t.llm.calls).toBe(2);
      expect(s.attempted.map((a) => a.status)).toEqual(['completed', 'completed']);
      expect(t.lines.join('\n')).toMatch(/STOP: --max-calls 2 reached after 2 call\(s\); 3 unit\(s\) left, continue with --resume/);
    } finally {
      t.cleanup();
    }
  });

  it('records HTTP 429 / quota as invalid_quota, not as a generation failure, and stops', async () => {
    const t = setup(['--only', 'counter,login', '--repeats', '1'], () => '429');
    try {
      const s = await runGenerate(t.args, t.deps);
      expect(s.stoppedBy).toBe('quota');
      expect(s.attempted).toEqual([expect.objectContaining({ specId: 'counter', repeat: 1, status: 'invalid_quota' })]);
      expect(t.llm.calls).toBe(1);
      expect(fs.existsSync(path.join(t.out, 'demo-site-v1', 'counter', 'r1'))).toBe(false);
      const log = runsLog(t.out);
      expect(log).toHaveLength(1);
      expect(log[0]).toMatchObject({ specId: 'counter', status: 'invalid_quota' });
      expect(log.some((l) => l.status === 'generation_error')).toBe(false);
    } finally {
      t.cleanup();
    }
  });

  it('records an unusable generator answer as generation_error (a real result)', async () => {
    const t = setup(['--only', 'login', '--repeats', '1'], () => 'bad-json');
    try {
      const s = await runGenerate(t.args, t.deps);
      expect(s.attempted).toEqual([expect.objectContaining({ status: 'generation_error' })]);
      const meta = JSON.parse(fs.readFileSync(path.join(t.out, 'demo-site-v1', 'login', 'r1', '_run.meta.json'), 'utf-8'));
      expect(meta).toMatchObject({ status: 'generation_error', servedModelVersion: 'stub-model-001' });
      expect(meta.error).toMatch(/not valid JSON/);
    } finally {
      t.cleanup();
    }
  });

  it('--resume skips completed spec/repeats and retries a quota-invalid one', async () => {
    const t = setup(['--only', 'login', '--repeats', '2']);
    try {
      await runGenerate(t.args, t.deps);
      expect(t.llm.calls).toBe(2);

      // Third repeat added later, plus a quota hit on it the first time
      let hit = false;
      const flaky = new StubLlm(() => (hit ? 'ok' : ((hit = true), '429')));
      const resumeArgs = parseGenerateArgs(['--specs', SPECS, '--out', t.out, '--runs-dir', t.runs, '--only', 'login', '--repeats', '3', '--resume']);
      const first = await runGenerate(resumeArgs, { ...t.deps, createLlmClient: () => flaky });
      expect(first.plan.todo.map((u) => u.repeat)).toEqual([3]);
      expect(first.stoppedBy).toBe('quota');

      const second = await runGenerate(resumeArgs, { ...t.deps, createLlmClient: () => flaky });
      expect(second.plan.todo.map((u) => u.repeat)).toEqual([3]);
      expect(second.attempted).toEqual([expect.objectContaining({ repeat: 3, status: 'completed' })]);
      expect(flaky.calls).toBe(2);

      const third = await runGenerate(resumeArgs, { ...t.deps, createLlmClient: () => flaky });
      expect(third.plan.todo).toEqual([]);
      expect(flaky.calls).toBe(2);
    } finally {
      t.cleanup();
    }
  });
});

describe('rq3:generate records', () => {
  it('stores scenarios, a sidecar and a run meta with every required field, plus a durable run record', async () => {
    const t = setup(['--only', 'login', '--repeats', '1']);
    try {
      await runGenerate(t.args, t.deps);
      const unit = path.join(t.out, 'demo-site-v1', 'login', 'r1');
      const meta = JSON.parse(fs.readFileSync(path.join(unit, '_run.meta.json'), 'utf-8'));
      expect(meta).toMatchObject({
        status: 'completed',
        specVersion: 'demo-site-v1',
        specId: 'login',
        repeat: 1,
        promptVersion: PROMPT_VERSION,
        requestedModel: 'stub-model',
        servedModelVersion: 'stub-model-001',
        tokenUsage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
        llmCalls: 1,
        observation: { mode: 'states', states: ['load', 'after-login'], elementCount: 3 },
      });
      expect(meta.specHash).toMatch(/^[0-9a-f]{64}$/);
      expect(meta.systemPromptHash).toMatch(/^[0-9a-f]{64}$/);
      expect(typeof meta.generatedAt).toBe('string');
      expect(typeof meta.latencyMs).toBe('number');
      expect(meta.verdicts).toHaveLength(1);
      expect(meta.verdicts[0]).toEqual(
        expect.objectContaining({ scenarioId: expect.any(String), accepted: expect.any(Boolean), validationFlags: expect.any(Array) })
      );

      const files = fs.readdirSync(unit);
      expect(meta.verdicts[0]).toMatchObject({ accepted: true, runnable: true, groundedStepRatio: 1 });
      expect(files.sort()).toEqual([`${meta.verdicts[0].scenarioId}.json`, `${meta.verdicts[0].scenarioId}.meta.json`, '_run.meta.json'].sort());
      expect(files.some((f) => f.endsWith('.partial'))).toBe(false);

      expect(meta.runRecordFile).toBeTruthy();
      const record = JSON.parse(fs.readFileSync(meta.runRecordFile, 'utf-8'));
      expect(path.dirname(meta.runRecordFile)).toBe(t.runs);
      expect(record).toMatchObject({ promptVersion: PROMPT_VERSION, label: meta.label, error: null, requestedModel: 'stub-model' });
      expect(record.expectedOutcomes.split('\n')).toHaveLength(7);
      expect(runsLog(t.out)).toEqual([expect.objectContaining({ specId: 'login', repeat: 1, status: 'completed' })]);
    } finally {
      t.cleanup();
    }
  });
});
