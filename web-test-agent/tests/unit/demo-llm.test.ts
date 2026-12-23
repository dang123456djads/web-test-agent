import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PROJECT_ROOT } from '../../src/experiment/project-paths';
import { LLMTimeoutError } from '../../src/llm/types';
import { createDashboardLlmClient, dashboardLlmName } from '../../src/server/dashboard-llm';
import { DEMO_MODEL_ID, demoBridgeDir, DemoBridgeClient, demoGenerationRunsDir } from '../../src/server/demo-llm';

const KEYS = ['DEMO_LLM_BRIDGE_DIR', 'DB_PATH', 'PRODUCT_GEN_OUT_ROOT', 'GEMINI_API_KEY'] as const;

describe('demo LLM bridge', () => {
  let tmp: string;
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-llm-'));
    for (const k of KEYS) saved[k] = process.env[k];
  });
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const waitForRequest = async (): Promise<any> => {
    const dir = path.join(tmp, 'requests');
    for (let i = 0; i < 200; i++) {
      const f = fs.readdirSync(dir).find((n) => n.endsWith('.json'));
      if (f) return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8'));
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error('no request written');
  };

  test('writes the request and returns the answer, labelled as not Gemini', async () => {
    const pending = new DemoBridgeClient(tmp, { pollMs: 5, timeoutMs: 5000 }).complete({ systemPrompt: 'S', userPrompt: 'U', maxTokens: 10 });
    const req = await waitForRequest();
    expect(req).toMatchObject({ systemPrompt: 'S', userPrompt: 'U', maxTokens: 10 });
    fs.writeFileSync(req.answerFile, '{"ok":true}');
    const res = await pending;
    expect(res.content).toBe('{"ok":true}');
    expect(res.model).toBe(DEMO_MODEL_ID);
    expect(res.servedModelVersion).toBe(DEMO_MODEL_ID);
    expect(DEMO_MODEL_ID).toMatch(/not Gemini/);
  });

  test('times out with LLMTimeoutError when nobody answers', async () => {
    await expect(new DemoBridgeClient(tmp, { pollMs: 5, timeoutMs: 40 }).complete({ userPrompt: 'U' })).rejects.toBeInstanceOf(LLMTimeoutError);
  });

  test('an error file fails the call', async () => {
    const pending = new DemoBridgeClient(tmp, { pollMs: 5, timeoutMs: 5000 }).complete({ userPrompt: 'U' });
    const req = await waitForRequest();
    fs.writeFileSync(req.answerFile.replace(/\.txt$/, '.error.txt'), 'declined');
    await expect(pending).rejects.toThrow('declined');
  });

  test('is off by default: the dashboard keeps its normal client and record folder', () => {
    delete process.env['DEMO_LLM_BRIDGE_DIR'];
    delete process.env['GEMINI_API_KEY'];
    expect(createDashboardLlmClient()).toBeNull();
    expect(demoGenerationRunsDir()).toBeUndefined();
    expect(dashboardLlmName()).toBe('Gemini');
  });

  test('when on, it wins over a configured Gemini key', () => {
    process.env['DEMO_LLM_BRIDGE_DIR'] = tmp;
    process.env['DB_PATH'] = path.join(tmp, 'demo.db');
    process.env['PRODUCT_GEN_OUT_ROOT'] = path.join(tmp, 'gen');
    process.env['GEMINI_API_KEY'] = 'unit-test-placeholder';
    expect(createDashboardLlmClient()).toBeInstanceOf(DemoBridgeClient);
    expect(dashboardLlmName()).toMatch(/Claude.*demo/);
    expect(demoGenerationRunsDir()).toBe(path.join(tmp, 'generation-runs'));
  });

  test('refuses to start when any demo output would land in the project data', () => {
    const ok = { DEMO_LLM_BRIDGE_DIR: tmp, DB_PATH: path.join(tmp, 'd.db'), PRODUCT_GEN_OUT_ROOT: path.join(tmp, 'g') };
    expect(demoBridgeDir(ok)).toBe(path.resolve(tmp));
    expect(() => demoBridgeDir({ ...ok, DB_PATH: undefined })).toThrow(/DB_PATH/);
    expect(() => demoBridgeDir({ ...ok, DB_PATH: path.join(PROJECT_ROOT, 'data', 'agent.db') })).toThrow(/DB_PATH/);
    expect(() => demoBridgeDir({ ...ok, PRODUCT_GEN_OUT_ROOT: undefined })).toThrow(/PRODUCT_GEN_OUT_ROOT/);
    expect(() => demoBridgeDir({ ...ok, DEMO_LLM_BRIDGE_DIR: path.join(PROJECT_ROOT, 'data', 'generation-runs') })).toThrow(/DEMO_LLM_BRIDGE_DIR/);
  });

  test('research code never imports the bridge', () => {
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (p.endsWith('.ts') && /demo-llm|DEMO_LLM_BRIDGE_DIR/.test(fs.readFileSync(p, 'utf-8'))) offenders.push(p);
      }
    };
    for (const d of fs.readdirSync(path.join(PROJECT_ROOT, 'src'), { withFileTypes: true })) {
      if (d.isDirectory() && d.name !== 'server') walk(path.join(PROJECT_ROOT, 'src', d.name));
    }
    expect(offenders).toEqual([]);
  });
});
