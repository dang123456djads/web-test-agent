/**
 * Unit Tests – dashboard runner planning (src/server/runner.ts planTestCases)
 * Mode handling without a browser or a live LLM: the library, the LLM
 * factory and the page observer are stubs.
 */

import * as path from 'path';
import { loadLibrary } from '../../src/server/command-planner';
import { DEMO_SITE_URL } from '../../src/experiment/project-paths';
import { pathToFileURL } from 'url';
import { createRunGuard, planTestCases, PlanDeps } from '../../src/server/runner';
import { loadOriginPolicy } from '../../src/safety/origin-policy';
import { SafetyGuard } from '../../src/safety/safety-guard';
import { BudgetedLlmClient } from '../../src/safety/budgeted-llm-client';
import { RequirementTestGenerator } from '../../src/generator/requirement-generator';
import { LLMClient } from '../../src/llm/types';

const ROOT = path.resolve(__dirname, '../..');
const DEMO_URL = DEMO_SITE_URL;
const library = loadLibrary(ROOT);

function stubDeps() {
  const llm: LLMClient = {
    complete: jest.fn(async () => {
      throw new Error('stub LLM must not be called directly in this test');
    }),
    getEffectiveModel: () => 'stub-model',
  };
  const deps: PlanDeps = {
    library: jest.fn(() => library),
    createLlmClient: jest.fn(() => llm),
    observePage: jest.fn(async () => ({ title: 'Demo', elements: [], pageSignals: [] })),
  };
  return { llm, deps };
}

/** A generator result built from a library scenario, renamed so it cannot pass as a library test */
function fakeGeneration() {
  const base = library.find((e) => e.scenario.id === 'ref-login-valid')!.scenario;
  const scenario = { ...base, id: 'generated-login-1', testCase: { ...base.testCase, name: 'Generated login' } };
  return {
    scenarios: [{ scenario, verdict: { accepted: true, runnable: true } }],
  } as any;
}

describe('planTestCases modes', () => {
  let generateSpy: jest.SpyInstance;

  beforeEach(() => {
    generateSpy = jest.spyOn(RequirementTestGenerator.prototype, 'generateFromRequirement').mockResolvedValue(fakeGeneration());
  });

  afterEach(() => {
    generateSpy.mockRestore();
  });

  it("mode 'library' never builds or calls an LLM when nothing matches", async () => {
    const { llm, deps } = stubDeps();
    await expect(planTestCases('run-lib-empty', DEMO_URL, 'kiểm thử giỏ hàng', 'library', deps)).rejects.toThrow(
      /No tests to run: .*library-only mode does not call the LLM/
    );
    expect(deps.createLlmClient).not.toHaveBeenCalled();
    expect(llm.complete).not.toHaveBeenCalled();
    expect(deps.observePage).not.toHaveBeenCalled();
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it("mode 'library' runs matching hand-written tests without an LLM", async () => {
    const { llm, deps } = stubDeps();
    const planned = await planTestCases('run-lib', DEMO_URL, 'đăng xuất', 'library', deps);
    expect(planned.source).toBe('library');
    expect(planned.scenarioIds.sort()).toEqual(['ref-counter-reset-after-logout', 'ref-logout']);
    expect(planned.testCases.every((t) => t.startUrl === DEMO_URL)).toBe(true);
    expect(deps.createLlmClient).not.toHaveBeenCalled();
    expect(llm.complete).not.toHaveBeenCalled();
  });

  it("mode 'generate' ignores the library and uses the generator", async () => {
    const { deps } = stubDeps();
    const guard = new SafetyGuard({ startUrl: DEMO_URL, maxLlmCalls: 5 });
    const planned = await planTestCases('run-gen', DEMO_URL, 'Kiểm thử trang Login', 'generate', deps, guard);
    expect(planned).toMatchObject({ source: 'generate', scenarioIds: ['generated-login-1'], partial: false, uncoveredTerms: [] });
    expect(generateSpy).toHaveBeenCalledTimes(1);
    expect(generateSpy.mock.calls[0][2]).toBe('Kiểm thử trang Login');
    expect(deps.observePage).toHaveBeenCalledWith(DEMO_URL, guard, undefined);
    expect(generateSpy.mock.calls[0][5]).toBeUndefined();
    // The generator gets the run's budgeted client, not the raw one
    expect((generateSpy.mock.instances[0] as any).llmClient).toBeInstanceOf(BudgetedLlmClient);
  });

  it('a test account reaches the page observer and the generator', async () => {
    const { deps } = stubDeps();
    const guard = new SafetyGuard({ startUrl: DEMO_URL, maxLlmCalls: 5 });
    const login = { username: 'admin@example.com', password: 'password123' };
    await planTestCases('run-login', DEMO_URL, 'Counter', 'generate', deps, guard, login);
    expect(deps.observePage).toHaveBeenCalledWith(DEMO_URL, guard, login);
    expect(generateSpy.mock.calls[0][5]).toBe('username: admin@example.com\npassword: password123');
  });

  it('the chosen AI reaches the client factory, raw answers stay out of the research records', async () => {
    const { deps } = stubDeps();
    await planTestCases('run-claude', DEMO_URL, 'Counter', 'generate', deps, undefined, undefined, 'claude');
    expect(deps.createLlmClient).toHaveBeenCalledWith('claude');
    const { runsDir } = generateSpy.mock.calls[0][7];
    expect(path.relative(ROOT, runsDir).split(path.sep)[0]).toBe('tmp');

    deps.createLlmClient = jest.fn(() => null);
    await expect(planTestCases('run-no-claude', DEMO_URL, 'Counter', 'generate', deps, undefined, undefined, 'claude')).rejects.toThrow(/Claude Code/);
  });

  it('says why generated tests were dropped', async () => {
    const { deps } = stubDeps();
    generateSpy.mockResolvedValue({
      scenarios: [
        { scenario: {}, verdict: { name: 'A', accepted: false, runnable: false, rejectionReason: 'Invented exact oracle text wording: "1"' } },
        { scenario: {}, verdict: { name: 'B', accepted: true, runnable: false } },
      ],
    } as any);
    await expect(planTestCases('run-dropped', DEMO_URL, 'Counter', 'generate', deps)).rejects.toThrow(
      /none passed validation \(Invented exact oracle text wording: "1"; it needs test data \(a test account\)/
    );
  });

  it("mode 'auto' uses the library when it matches and reports partial coverage", async () => {
    const { deps } = stubDeps();
    const planned = await planTestCases('run-auto', DEMO_URL, 'đăng nhập và giỏ hàng', 'auto', deps);
    expect(planned).toMatchObject({ source: 'library', partial: true, uncoveredTerms: ['cart'] });
    expect(planned.testCases).toHaveLength(7);
    expect(deps.createLlmClient).not.toHaveBeenCalled();
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it("mode 'auto' falls back to the generator when nothing matches", async () => {
    const { deps } = stubDeps();
    const planned = await planTestCases('run-auto-gen', DEMO_URL, 'kiểm thử giỏ hàng', 'auto', deps);
    expect(planned.source).toBe('generate');
    expect(deps.createLlmClient).toHaveBeenCalledTimes(1);
  });
});

describe('createRunGuard', () => {
  const policy = loadOriginPolicy(ROOT, {});

  it('allows same-origin writes on the project demo site', () => {
    const own = pathToFileURL(path.join(ROOT, 'demo-site/index.html')).href;
    expect(createRunGuard(own, policy).readOnlyNetwork).toBe(false);
  });

  it('keeps localhost read-only until it is listed in ownOrigins', () => {
    expect(createRunGuard('http://localhost:4000/', policy).readOnlyNetwork).toBe(true);
    const withOwn = { ...policy, ownOrigins: ['http://localhost:4000'] };
    expect(createRunGuard('http://localhost:4000/', withOwn).readOnlyNetwork).toBe(false);
    expect(createRunGuard('http://localhost:4001/', withOwn).readOnlyNetwork).toBe(true);
  });

  it('turns on the read-only network for every other target', () => {
    for (const url of ['https://practicetestautomation.com/practice-test-login/', 'http://localhost:5173/', 'http://127.0.0.1:3001/']) {
      expect(createRunGuard(url, policy).readOnlyNetwork).toBe(true);
    }
  });
});
