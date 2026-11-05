/**
 * Unit Tests – RQ3 generation driver (src/rq3/generate-cli.ts)
 * Stubbed LLM and observer only: no network, no browser. Output and run
 * records go to temp folders.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  DEFAULT_OUT_ROOT,
  GenerateArgs,
  GenerateDeps,
  isTruncatedResponse,
  parseGenerateArgs,
  resolveSpecSets,
  RQ3_GENERATOR_CONFIG_VERSION,
  RQ3_MAX_OUTPUT_TOKENS,
  runGenerate,
} from '../../src/rq3/generate-cli';
import { LLMClient, LLMRequest, LLMResponse, RateLimitError } from '../../src/llm/types';
import { DEFAULT_GENERATOR_MAX_TOKENS, PROMPT_VERSION, RequirementTestGenerator } from '../../src/generator/requirement-generator';
import { uniqueTempDir } from '../helpers/temp-dir';

const SPECS = path.resolve(__dirname, '../../experiments/specs/demo-site');
const VAGUE_SPECS = path.resolve(__dirname, '../../experiments/specs/demo-site-vague');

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

type Behaviour = 'ok' | '429' | 'bad-json' | 'truncated' | 'truncated-parses';

class StubLlm implements LLMClient {
  calls = 0;
  requests: LLMRequest[] = [];
  constructor(private readonly behaviour: (call: number) => Behaviour = () => 'ok') {}
  async complete(request: LLMRequest): Promise<LLMResponse> {
    this.calls++;
    this.requests.push(request);
    const b = this.behaviour(this.calls);
    if (b === '429') throw new RateLimitError('[429 Too Many Requests] quota exceeded');
    return {
      content: b === 'bad-json' ? 'not json at all' : b === 'truncated' ? SCENARIO_JSON.slice(0, 120) : SCENARIO_JSON,
      model: 'stub-model-001',
      requestedModel: 'stub-model',
      servedModelVersion: 'stub-model-001',
      usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
      ...(b === 'truncated' || b === 'truncated-parses' ? { stopReason: 'MAX_TOKENS' } : {}),
    } as LLMResponse;
  }
  getEffectiveModel(): string {
    return 'stub-model';
  }
}

function setup(extra: string[] = [], behaviour?: (call: number) => Behaviour) {
  const out = uniqueTempDir('rq3-out');
  const runs = uniqueTempDir('rq3-runs');
  const args: GenerateArgs = parseGenerateArgs(['--specs', SPECS, '--vague-specs', VAGUE_SPECS, '--out', out, '--runs-dir', runs, ...extra]);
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

const runsLog = (out: string, version = 'demo-site-v1') =>
  fs
    .readFileSync(path.join(out, version, '_runs.jsonl'), 'utf-8')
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

describe('rq3:generate --spec-set', () => {
  it('defaults to the detailed set (unchanged behaviour) and rejects unknown sets', () => {
    expect(parseGenerateArgs([]).specSet).toBe('detailed');
    expect(() => parseGenerateArgs(['--spec-set', 'Not A Set!'])).toThrow(/--spec-set takes detailed \| vague \| independent \| both \| all .*got "Not A Set!"/);
  });

  it('dry run with both: a plan per set and the totals', async () => {
    const t = setup(['--dry-run', '--spec-set', 'both']);
    try {
      const s = await runGenerate(t.args, t.deps);
      expect(s.plans.map((p) => [p.specSet, p.specVersion, p.units.length, p.expectedCalls, p.worstCaseHttpRequests])).toEqual([
        ['detailed', 'demo-site-v1', 15, 15, 45],
        ['vague', 'demo-site-vague-v1', 15, 15, 45],
      ]);
      expect(s.plan).toMatchObject({ specSet: 'both', expectedCalls: 30, worstCaseHttpRequests: 90, runnableUnits: 20 });
      const text = t.lines.join('\n');
      expect(text).toMatch(/\[detailed\] spec version demo-site-v1/);
      expect(text).toMatch(/\[vague\] spec version demo-site-vague-v1/);
      expect(text).toMatch(/Total\s+: 30 unit\(s\), 30 LLM call\(s\) expected, 90 HTTP requests worst case/);
      expect(text).toMatch(/WOULD STOP after 20 unit\(s\)/);
      expect(t.createLlmClient).not.toHaveBeenCalled();
      expect(fs.existsSync(t.out)).toBe(false);
    } finally {
      t.cleanup();
    }
  });

  it('vague: own output folder, set and version in the run meta, sidecars and durable record, no expected outcomes sent', async () => {
    const t = setup(['--spec-set', 'vague', '--only', 'counter', '--repeats', '1']);
    try {
      const s = await runGenerate(t.args, t.deps);
      expect(s.attempted).toEqual([expect.objectContaining({ specSet: 'vague', specId: 'counter', status: 'completed' })]);
      const unit = path.join(t.out, 'demo-site-vague-v1', 'counter', 'r1');
      expect(fs.existsSync(path.join(t.out, 'demo-site-v1'))).toBe(false);
      const meta = JSON.parse(fs.readFileSync(path.join(unit, '_run.meta.json'), 'utf-8'));
      expect(meta).toMatchObject({ specSet: 'vague', specVersion: 'demo-site-vague-v1', specId: 'counter' });
      expect(meta.label).toMatch(/^rq3_vague_demo-site-vague-v1_counter_r1_/);
      const sidecar = fs.readdirSync(unit).find((f) => f.endsWith('.meta.json') && f !== '_run.meta.json')!;
      expect(JSON.parse(fs.readFileSync(path.join(unit, sidecar), 'utf-8')).rq3).toMatchObject({
        specSet: 'vague',
        specVersion: 'demo-site-vague-v1',
        specId: 'counter',
        repeat: 1,
      });
      const record = JSON.parse(fs.readFileSync(meta.runRecordFile, 'utf-8'));
      expect(record.rq3).toMatchObject({ specSet: 'vague', specVersion: 'demo-site-vague-v1' });
      expect(record.expectedOutcomes).toBe('');
      expect(runsLog(t.out, 'demo-site-vague-v1')).toEqual([expect.objectContaining({ specSet: 'vague', status: 'completed' })]);
    } finally {
      t.cleanup();
    }
  });

  it('both: one budget for the whole run, detailed units first', async () => {
    const t = setup(['--spec-set', 'both', '--only', 'login', '--repeats', '1', '--max-calls', '1']);
    try {
      const s = await runGenerate(t.args, t.deps);
      expect(s.attempted.map((a) => `${a.specSet}/${a.specId}`)).toEqual(['detailed/login']);
      expect(s.stoppedBy).toBe('budget');
      expect(t.llm.calls).toBe(1);
    } finally {
      t.cleanup();
    }
  });
});

/** A temporary independent set: the vague login/counter specs plus authorship (or not) */
function writeIndependentSet(withAuthorship: boolean | 'partial'): string {
  const dir = uniqueTempDir('rq3-independent');
  fs.mkdirSync(dir, { recursive: true });
  for (const id of ['counter', 'login']) {
    const spec: any = {
      specVersion: 'demo-site-independent-v1',
      id,
      requirement: `Người dùng kiểm tra ${id}.`,
      testData: 'valid: admin@example.com / password123',
      expectedOutcomes: ['Sau khi thao tác, trang hiển thị kết quả tương ứng'],
    };
    if (withAuthorship === true) spec.authorship = { author: 'Test Author', date: '2026-11-05', hasSeenDefectCatalog: false };
    if (withAuthorship === 'partial') spec.authorship = { author: 'Test Author' };
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(spec, null, 2));
  }
  return dir;
}

describe('rq3:generate spec set selection', () => {
  it('accepts comma-separated sets, keeps "both", expands "all" to every set folder', () => {
    expect(parseGenerateArgs(['--spec-set', 'detailed, vague']).specSet).toBe('detailed,vague');
    expect(resolveSpecSets('both').map((r) => r.name)).toEqual(['detailed', 'vague']);
    expect(resolveSpecSets('vague,detailed,vague').map((r) => r.name)).toEqual(['vague', 'detailed']);
    const all = resolveSpecSets('all').map((r) => r.name);
    expect(all).toEqual(expect.arrayContaining(['detailed', 'vague']));
    expect(resolveSpecSets('independent')[0].dir).toBe(path.resolve(__dirname, '../../experiments/specs/demo-site-independent'));
    expect(resolveSpecSets('demo-site-vague')[0].dir).toBe(VAGUE_SPECS);
  });

  it('fails clearly when the independent set does not exist (dry run too)', async () => {
    const missing = path.join(uniqueTempDir('rq3-none'), 'demo-site-independent');
    const t = setup(['--dry-run', '--spec-set', 'detailed,independent', '--independent-specs', missing]);
    try {
      await expect(runGenerate(t.args, t.deps)).rejects.toThrow(
        /Spec set "independent" not found: .*demo-site-independent\/ does not exist\. The independent set is written by a person who has not seen the defect catalog/
      );
      expect(t.createLlmClient).not.toHaveBeenCalled();
    } finally {
      t.cleanup();
    }
  });

  it('rejects an independent spec without the authorship fields', async () => {
    for (const variant of [false, 'partial'] as const) {
      const dir = writeIndependentSet(variant);
      const t = setup(['--dry-run', '--spec-set', 'independent', '--independent-specs', dir]);
      try {
        await expect(runGenerate(t.args, t.deps)).rejects.toThrow(
          variant === false
            ? /counter\.json: missing authorship field\(s\) author, date, hasSeenDefectCatalog/
            : /counter\.json: missing authorship field\(s\) date, hasSeenDefectCatalog/
        );
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
        t.cleanup();
      }
    }
  });

  it('records the independent authorship in the run meta, sidecars and durable record', async () => {
    const dir = writeIndependentSet(true);
    const t = setup(['--spec-set', 'independent', '--independent-specs', dir, '--only', 'login', '--repeats', '1']);
    try {
      await runGenerate(t.args, t.deps);
      expect(t.lines.join('\n')).toMatch(/Authorship\s+: Test Author, 2026-11-05, has seen the defect catalog: no/);
      const unit = path.join(t.out, 'demo-site-independent-v1', 'login', 'r1');
      const meta = JSON.parse(fs.readFileSync(path.join(unit, '_run.meta.json'), 'utf-8'));
      const authorship = { author: 'Test Author', date: '2026-11-05', hasSeenDefectCatalog: false };
      expect(meta).toMatchObject({ specSet: 'independent', specVersion: 'demo-site-independent-v1', authorship });
      const sidecar = fs.readdirSync(unit).find((f) => f.endsWith('.meta.json') && f !== '_run.meta.json')!;
      expect(JSON.parse(fs.readFileSync(path.join(unit, sidecar), 'utf-8')).rq3).toMatchObject({ specSet: 'independent', authorship });
      expect(JSON.parse(fs.readFileSync(meta.runRecordFile, 'utf-8')).rq3).toMatchObject({ specSet: 'independent', authorship });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      t.cleanup();
    }
  });

  it('records authorship as null for sets without it', async () => {
    const t = setup(['--only', 'login', '--repeats', '1']);
    try {
      await runGenerate(t.args, t.deps);
      const meta = JSON.parse(fs.readFileSync(path.join(t.out, 'demo-site-v1', 'login', 'r1', '_run.meta.json'), 'utf-8'));
      expect(meta.authorship).toBeNull();
    } finally {
      t.cleanup();
    }
  });
});

describe('rq3:generate ordering', () => {
  const order = (s: { plan: { todo: Array<{ specSet: string; specId: string; repeat: number }> } }) =>
    s.plan.todo.map((u) => `${u.specSet[0]}:${u.specId}:r${u.repeat}`);

  it('repeat-first (default): repeat 1 of every spec of every set, then repeat 2, …', async () => {
    const t = setup(['--dry-run', '--spec-set', 'detailed,vague', '--only', 'counter,login', '--repeats', '2']);
    try {
      expect(t.args.order).toBe('repeat-first');
      expect(order(await runGenerate(t.args, t.deps))).toEqual([
        'd:counter:r1', 'd:login:r1', 'v:counter:r1', 'v:login:r1',
        'd:counter:r2', 'd:login:r2', 'v:counter:r2', 'v:login:r2',
      ]);
      expect(t.lines.join('\n')).toMatch(/Order\s+: repeat-first\s+->\s+detailed\/counter\/r1, detailed\/login\/r1, vague\/counter\/r1/);
    } finally {
      t.cleanup();
    }
  });

  it('--order set-first keeps the old order (one set after the other)', async () => {
    const t = setup(['--dry-run', '--spec-set', 'both', '--only', 'counter,login', '--repeats', '2', '--order', 'set-first']);
    try {
      expect(order(await runGenerate(t.args, t.deps))).toEqual([
        'd:counter:r1', 'd:login:r1', 'd:counter:r2', 'd:login:r2',
        'v:counter:r1', 'v:login:r1', 'v:counter:r2', 'v:login:r2',
      ]);
    } finally {
      t.cleanup();
    }
  });

  it('a budget stop under repeat-first leaves balanced data across sets', async () => {
    const t = setup(['--spec-set', 'both', '--only', 'counter,login', '--repeats', '3', '--max-calls', '4']);
    try {
      const s = await runGenerate(t.args, t.deps);
      expect(s.attempted.map((a) => `${a.specSet[0]}:${a.specId}:r${a.repeat}`)).toEqual(['d:counter:r1', 'd:login:r1', 'v:counter:r1', 'v:login:r1']);
      expect(s.stoppedBy).toBe('budget');
    } finally {
      t.cleanup();
    }
  });

  it('--resume continues in repeat-first order after a stop', async () => {
    const t = setup(['--spec-set', 'both', '--only', 'counter,login', '--repeats', '2', '--max-calls', '3']);
    try {
      await runGenerate(t.args, t.deps);
      const resumeArgs = parseGenerateArgs([
        '--specs', SPECS, '--vague-specs', VAGUE_SPECS, '--out', t.out, '--runs-dir', t.runs,
        '--spec-set', 'both', '--only', 'counter,login', '--repeats', '2', '--resume',
      ]);
      const s = await runGenerate(resumeArgs, t.deps);
      expect(order(s)).toEqual(['v:login:r1', 'd:counter:r2', 'd:login:r2', 'v:counter:r2', 'v:login:r2']);
      expect(s.attempted.map((a) => a.status)).toEqual(['completed', 'completed', 'completed', 'completed', 'completed']);
      const again = await runGenerate(resumeArgs, t.deps);
      expect(again.plan.todo).toEqual([]);
    } finally {
      t.cleanup();
    }
  });
});


describe('rq3:generate plan v1.3 (A12): output budget and truncated answers', () => {
  it('asks the generator for the v1.3 output budget and records the generator config in the run meta', async () => {
    const t = setup(['--only', 'login', '--repeats', '1']);
    try {
      await runGenerate(t.args, t.deps);
      expect(t.llm.requests.map((r) => r.maxTokens)).toEqual([RQ3_MAX_OUTPUT_TOKENS]);
      expect(RQ3_MAX_OUTPUT_TOKENS).toBe(32768);
      const meta = JSON.parse(fs.readFileSync(path.join(t.out, 'demo-site-v1', 'login', 'r1', '_run.meta.json'), 'utf-8'));
      expect(meta.generatorConfig).toEqual({ version: 'rq3-gen-v1.3', maxOutputTokens: 32768 });
      expect(RQ3_GENERATOR_CONFIG_VERSION).toBe('rq3-gen-v1.3');
    } finally {
      t.cleanup();
    }
  });

  it('writes to experiments/generated-rq3-v1.3 by default, never to the v1.2 folder', () => {
    const a = parseGenerateArgs([]);
    expect(path.relative(path.resolve(__dirname, '../..'), a.outRoot).split(path.sep).join('/')).toBe('experiments/generated-rq3-v1.3');
    expect(DEFAULT_OUT_ROOT).toBe(a.outRoot);
  });

  it('an answer cut off at MAX_TOKENS is invalid_truncated (not generation_error), leaves no unit and stops the run', async () => {
    const t = setup(['--only', 'counter,login', '--repeats', '1'], () => 'truncated');
    try {
      const s = await runGenerate(t.args, t.deps);
      expect(s.stoppedBy).toBe('truncated');
      expect(s.attempted).toEqual([expect.objectContaining({ specId: 'counter', repeat: 1, status: 'invalid_truncated' })]);
      expect(s.attempted[0].detail).toMatch(/finishReason MAX_TOKENS.*limit 32768.*not valid JSON/);
      expect(t.llm.calls).toBe(1);
      expect(fs.existsSync(path.join(t.out, 'demo-site-v1', 'counter', 'r1'))).toBe(false);
      const log = runsLog(t.out);
      expect(log).toEqual([expect.objectContaining({ specId: 'counter', status: 'invalid_truncated' })]);
      // The durable record is kept and marked
      const files = fs.readdirSync(t.runs);
      expect(files).toHaveLength(1);
      const record = JSON.parse(fs.readFileSync(path.join(t.runs, files[0]), 'utf-8'));
      expect(record.rq3).toMatchObject({ specId: 'counter', repeat: 1, invalid: 'invalid_truncated' });
      expect(t.lines.join('\n')).toMatch(/STOP: answer cut off at the output token limit/);
    } finally {
      t.cleanup();
    }
  });

  it('a truncated answer that still parses is not a result either (no scenarios kept)', async () => {
    const t = setup(['--only', 'login', '--repeats', '1'], () => 'truncated-parses');
    try {
      const s = await runGenerate(t.args, t.deps);
      expect(s.attempted).toEqual([expect.objectContaining({ status: 'invalid_truncated' })]);
      expect(fs.existsSync(path.join(t.out, 'demo-site-v1', 'login', 'r1'))).toBe(false);
    } finally {
      t.cleanup();
    }
  });

  it('--resume retries an invalid_truncated unit (it is not done)', async () => {
    const t = setup(['--only', 'login', '--repeats', '1'], () => 'truncated');
    try {
      await runGenerate(t.args, t.deps);
      const again = await runGenerate(parseGenerateArgs(['--specs', SPECS, '--out', t.out, '--runs-dir', t.runs, '--only', 'login', '--repeats', '1', '--resume']), {
        ...t.deps,
        createLlmClient: () => new StubLlm(),
      });
      expect(again.plan.todo.map((u) => u.specId)).toEqual(['login']);
      expect(again.attempted).toEqual([expect.objectContaining({ status: 'completed' })]);
    } finally {
      t.cleanup();
    }
  });

  it('isTruncatedResponse reads the finish reason in either spelling', () => {
    expect(isTruncatedResponse({ stopReason: 'MAX_TOKENS' } as LLMResponse)).toBe(true);
    expect(isTruncatedResponse({ stopReason: 'max_tokens' } as LLMResponse)).toBe(true);
    expect(isTruncatedResponse({ stopReason: 'STOP' } as LLMResponse)).toBe(false);
    expect(isTruncatedResponse(null)).toBe(false);
  });
});

describe('requirement generator output budget', () => {
  it('keeps 4096 when no maxTokens option is given (RQ1 unchanged) and uses the option when given', async () => {
    const runs = uniqueTempDir('gen-runs');
    try {
      const llm = new StubLlm();
      const gen = new RequirementTestGenerator(llm);
      await gen.generateFromRequirement('http://x/', 't', 'req', [], [], undefined, undefined, { runsDir: runs });
      await gen.generateFromRequirement('http://x/', 't', 'req', [], [], undefined, undefined, { runsDir: runs, maxTokens: 9000 });
      expect(DEFAULT_GENERATOR_MAX_TOKENS).toBe(4096);
      expect(llm.requests.map((r) => r.maxTokens)).toEqual([4096, 9000]);
    } finally {
      fs.rmSync(runs, { recursive: true, force: true });
    }
  });
});
