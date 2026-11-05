/**
 * Unit Test – the product generator reads no defect files at run time.
 * fs is replaced by a pass-through that records every path the module
 * touches (readFileSync / existsSync / readdirSync / statSync); a full
 * AI-mode run (stubbed LLM) plus a heuristic run with records must touch
 * nothing under src/defects, experiments/defects, reports/defects or
 * docs/seeded_defects.md.
 */

const mockTouched: string[] = [];
jest.mock('fs', () => {
  const real = jest.requireActual('fs');
  const wrap = (name: string) => (p: unknown, ...rest: unknown[]) => {
    mockTouched.push(String(p));
    return real[name](p, ...rest);
  };
  return { ...real, readFileSync: wrap('readFileSync'), existsSync: wrap('existsSync'), readdirSync: wrap('readdirSync'), statSync: wrap('statSync') };
});

import * as path from 'path';
import * as realFs from 'fs';
import { generateProductTests } from '../../src/product-gen/generate';
import { SITE_MAP_VERSION, SiteMap } from '../../src/explorer/sitemap/model';
import { DEFAULT_BUDGETS } from '../../src/explorer/sitemap/crawler';
import { LLMClient, LLMResponse } from '../../src/llm/types';
import { uniqueTempDir } from '../helpers/temp-dir';

const URL0 = 'http://127.0.0.1:1/login.html';
const field = (id: string, type: string, extra: object = {}) => ({
  selector: `#${id}`, tag: 'input', type, name: id, id, label: id, placeholder: null, required: true, pattern: null,
  minLength: null, maxLength: null, min: null, max: null, step: null, options: [], autocomplete: null, checked: null, ...extra,
});
const map: SiteMap = {
  version: SITE_MAP_VERSION,
  startUrl: URL0,
  origin: 'http://127.0.0.1:1',
  ownSite: false,
  readOnlyNetwork: true,
  startedAt: '',
  finishedAt: '',
  durationMs: 0,
  budgets: DEFAULT_BUDGETS,
  used: { pages: 1, states: 1, actions: 0, maxDepthReached: 0, seconds: 0 },
  stopReason: 'frontier_exhausted',
  requests: { total: 1, byMethod: {}, blocked: 0, robotsTxt: 'absent' },
  states: [{ stateId: 's0', url: URL0, title: 'Login', depth: 0, via: { kind: 'start', fromStateId: null, label: null, selector: null }, headings: [], links: [], buttons: [], formIds: ['f'], feedback: [], elementCount: 3 }],
  forms: [
    {
      formId: 'f', stateId: 's0', url: URL0, selector: '#f', isFormElement: true, name: null, action: null, method: 'post', heading: 'Đăng nhập',
      fields: [field('email', 'email'), field('password', 'password', { minLength: 8 }), field('age', 'number', { min: '18', max: '99', required: false })] as any,
      submit: { selector: '#go', tag: 'button', type: 'submit', label: 'Đăng nhập', role: null, submitsForm: true, href: null },
      classification: { kind: 'login', evidence: [] },
    },
  ],
  skipped: [],
  duplicateStates: 0,
  safety: { halted: false, haltReason: null, usage: { actions: 0, llmCalls: 0, elapsedMs: 0 }, limits: { maxActions: 0, maxLlmCalls: 0, maxDurationMs: 0 }, violations: [] },
  coverage: { elementsDiscovered: 0, elementsExercised: 0, ratio: 0, discovered: [], exercised: [], testsCompared: [] },
};

const stub: LLMClient = {
  complete: async () => ({ content: JSON.stringify({ scenarios: [], renames: [] }), model: 'stub', usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } }) as LLMResponse,
  getEffectiveModel: () => 'stub',
};

it('touches no defect file during heuristic and AI-mode runs', async () => {
  const out = uniqueTempDir('product-gen-reads');
  try {
    mockTouched.length = 0;
    await generateProductTests(map, { mode: 'heuristic', outRoot: out });
    await generateProductTests(map, { mode: 'ai', llm: stub, outRoot: out });
    // the prompt file was read through the mocked fs, so recording works
    expect(mockTouched.some((p) => p.endsWith(`prompts${path.sep}product-v2.0.txt`) || p.endsWith('prompts/product-v2.0.txt'))).toBe(true);
    expect(mockTouched.filter((p) => /defect/i.test(p))).toEqual([]);
  } finally {
    realFs.rmSync(out, { recursive: true, force: true });
  }
});
