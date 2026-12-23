/**
 * Unit Tests – product generator (src/product-gen), stubbed LLM only.
 * Boundary / equivalence design per constraint type, oracle rules, no
 * invented credentials, the existing validator is called unchanged, the
 * LLM-assisted mode (repair loop, near-duplicate merging, budget), run
 * records in their own folder, and that the module never reads the
 * defect catalog, seeded-defect docs or defect results.
 */

import * as fs from 'fs';
import * as path from 'path';
import { designForForm, patternSample } from '../../src/product-gen/design';
import { DEFAULT_PRODUCT_OUT_ROOT, generateProductTests, mergeNearDuplicates, parseLlmAnswer, similarity } from '../../src/product-gen/generate';
import { loadProductPrompt, PRODUCT_GEN_VERSION } from '../../src/product-gen/context';
import { parseProductArgs } from '../../src/product-gen/cli';
import { RequirementScenarioValidator } from '../../src/generator/requirement-validator';
import { FieldInfo, FormInfo, SiteMap, SITE_MAP_VERSION } from '../../src/explorer/sitemap/model';
import { DEFAULT_BUDGETS } from '../../src/explorer/sitemap/crawler';
import { LLMClient, LLMRequest, LLMResponse } from '../../src/llm/types';
import { uniqueTempDir } from '../helpers/temp-dir';

const ROOT = path.resolve(__dirname, '../..');
const URL0 = 'http://127.0.0.1:1/form.html';

const field = (over: Partial<FieldInfo>): FieldInfo => ({
  selector: `#${over.id}`,
  tag: 'input',
  type: 'text',
  name: over.id ?? null,
  id: null,
  label: null,
  placeholder: null,
  required: false,
  pattern: null,
  minLength: null,
  maxLength: null,
  min: null,
  max: null,
  step: null,
  options: [],
  autocomplete: null,
  checked: null,
  ...over,
});

const form = (formId: string, kind: FormInfo['classification']['kind'], fields: FieldInfo[], heading = 'Form'): FormInfo => ({
  formId,
  stateId: 's0',
  url: URL0,
  selector: `#${formId}`,
  isFormElement: true,
  name: null,
  action: null,
  method: 'post',
  heading,
  fields,
  submit: { selector: `#${formId}-submit`, tag: 'button', type: 'submit', label: 'Gửi', role: null, submitsForm: true, href: null },
  classification: { kind, evidence: [] },
});

const loginForm = form('login', 'login', [
  field({ id: 'email', type: 'email', label: 'Email', required: true }),
  field({ id: 'password', type: 'password', label: 'Mật khẩu', required: true, minLength: 8 }),
]);

const bookingForm = form('booking', 'other', [
  field({ id: 'people', type: 'number', label: 'Số người', required: true, min: '1', max: '10' }),
  field({ id: 'room', type: 'select', tag: 'select', label: 'Phòng', required: true, options: [{ value: '', text: '--' }, { value: 'a', text: 'Phòng A' }, { value: 'b', text: 'Phòng B' }] }),
  field({ id: 'agree', type: 'checkbox', label: 'Đồng ý', required: true }),
  field({ id: 'code', label: 'Mã', pattern: '[0-9]{3}' }),
  field({ id: 'nick', label: 'Biệt danh', maxLength: 5, minLength: 2 }),
], 'Đặt lịch');

function siteMap(forms: FormInfo[], feedback = false): SiteMap {
  const s0 = {
    stateId: 's0',
    url: URL0,
    title: 'Form',
    depth: 0,
    via: { kind: 'start' as const, fromStateId: null, label: null, selector: null },
    headings: [{ level: 1, text: 'Form' }],
    links: [],
    buttons: forms.map((f) => f.submit!),
    formIds: forms.map((f) => f.formId),
    feedback: [{ selector: '#error', role: 'alert', text: '', visible: false }],
    elementCount: 5,
  };
  const s1 = { ...s0, stateId: 's1', depth: 1, via: { kind: 'click' as const, fromStateId: 's0', label: 'Gửi', selector: '#login-submit' }, feedback: [{ selector: '#error', role: 'alert', text: 'Vui lòng nhập đủ thông tin.', visible: true }] };
  return {
    version: SITE_MAP_VERSION,
    startUrl: URL0,
    origin: 'http://127.0.0.1:1',
    ownSite: true,
    readOnlyNetwork: false,
    startedAt: '',
    finishedAt: '',
    durationMs: 0,
    budgets: DEFAULT_BUDGETS,
    used: { pages: 1, states: 1, actions: 0, maxDepthReached: 0, seconds: 0 },
    stopReason: 'frontier_exhausted',
    requests: { total: 1, byMethod: {}, blocked: 0, robotsTxt: 'absent' },
    states: feedback ? [s0, s1] : [s0],
    forms,
    skipped: [],
    duplicateStates: 0,
    safety: { halted: false, haltReason: null, usage: { actions: 0, llmCalls: 0, elapsedMs: 0 }, limits: { maxActions: 0, maxLlmCalls: 0, maxDurationMs: 0 }, violations: [] },
    coverage: { elementsDiscovered: 0, elementsExercised: 0, ratio: 0, discovered: [], exercised: [], testsCompared: [] },
  };
}

const valueOf = (raw: any, sel: string) => raw.steps.find((s: any) => s.action.target_description === sel)?.action.value;

describe('deterministic design: equivalence classes and boundaries per constraint', () => {
  const { cases, skipped } = designForForm(siteMap([bookingForm]), bookingForm);
  const names = cases.map((c) => c.raw.name);

  it('number: below min, min, max, above max, not a number', () => {
    const people = cases.filter((c) => c.field === '#people').map((c) => valueOf(c.raw, '#people'));
    expect(people).toEqual(expect.arrayContaining(['0', '1', '10', '11', 'abc']));
    expect(names).toContain('[Form "Đặt lịch"] "Số người" = 0 (nhỏ hơn min 1)');
  });

  it('select: every non-empty option, and the empty option when required', () => {
    const rooms = cases.filter((c) => c.technique === 'select-option').map((c) => valueOf(c.raw, '#room'));
    // "a" is the success path's own value, so it is not designed twice
    expect(rooms).toEqual(['b', '']);
    expect(valueOf(cases.find((c) => c.technique === 'success-path')!.raw, '#room')).toBe('a');
  });

  it('checkbox: checked and (required) unchecked', () => {
    // the required checkbox is ticked in the success path; the variant is "not ticked"
    const cb = cases.filter((c) => c.technique === 'checkbox');
    expect(cb.map((c) => c.raw.steps.some((s) => s.action.target_description === '#agree'))).toEqual([false]);
    expect(cb[0].raw.category).toBe('negative_empty');
    expect(cases.find((c) => c.technique === 'success-path')!.raw.steps.some((s) => s.action.target_description === '#agree')).toBe(true);
  });

  it('pattern violation, length min-1 / min / max / max+1, required missing, all empty', () => {
    expect(cases.find((c) => c.technique === 'pattern')!.raw.steps.find((s) => s.action.target_description === '#code')!.action.value).toBe('!!!');
    const nick = cases.filter((c) => c.field === '#nick').map((c) => valueOf(c.raw, '#nick'));
    expect(nick).toEqual(['a', 'aa', 'aaaaa', 'aaaaaa']);
    expect(cases.filter((c) => c.technique === 'required-missing').map((c) => c.field)).toEqual(['#people']);
    expect(cases.map((c) => c.technique).slice(0, 2)).toEqual(['success-path', 'all-empty']);
  });

  it('success path uses derived valid values (pattern sample, first option, min) when no credentials are involved', () => {
    const ok = cases.find((c) => c.technique === 'success-path')!;
    expect(valueOf(ok.raw, '#people')).toBe('5');
    expect(valueOf(ok.raw, '#room')).toBe('a');
    expect(valueOf(ok.raw, '#code')).toBe('111');
    expect(skipped).toEqual([]);
  });

  it('pattern samples are checked, never guessed', () => {
    expect(patternSample('[a-z]{2}\\d{2}', field({ id: 'x' }))).toBeNull();
    expect(patternSample('[0-9]+', field({ id: 'x' }))).toBe('111');
  });

  it('only the four supported assertion types are used', () => {
    const types = new Set(cases.flatMap((c) => c.raw.assertions.map((a) => a.type)));
    for (const t of types) expect(['url_contains', 'element_visible', 'element_text', 'no_error']).toContain(t);
  });
});

describe('oracle rules', () => {
  it('without expected outcomes: success path is no_error + outcome_unobservable + low (RQ1 rule)', () => {
    const ok = designForForm(siteMap([bookingForm]), bookingForm).cases.find((c) => c.technique === 'success-path')!;
    expect(ok.raw.assertions).toEqual([{ type: 'no_error', description: 'Không có thông báo lỗi hiển thị' }]);
    expect(ok.raw.validationFlags).toEqual(['outcome_unobservable']);
    expect(ok.raw.oracle_confidence).toBe('low');
  });

  it('with user-supplied expected outcomes: those assertions, high', () => {
    const expected = { success: [{ type: 'url_contains', expected: '#ok', description: 'đến trang xác nhận' }], failure: [{ type: 'element_visible', target: '#error', description: 'lỗi' }] };
    const cs = designForForm(siteMap([bookingForm]), bookingForm, { expected }).cases;
    expect(cs.find((c) => c.technique === 'success-path')!.raw).toMatchObject({ assertions: expected.success, oracle_confidence: 'high' });
    expect(cs.find((c) => c.technique === 'pattern')!.raw).toMatchObject({ assertions: expected.failure, oracle_confidence: 'high' });
  });

  it('feedback observed after submitting during exploration: visible + observed text for the empty form, visible only for others', () => {
    const map = siteMap([loginForm], true);
    const cs = designForForm(map, loginForm).cases;
    expect(cs[0].raw.assertions.map((a) => [a.type, a.expected ?? null])).toEqual([
      ['element_visible', null],
      ['element_text', 'Vui lòng nhập đủ thông tin.'],
    ]);
    const fmt = cs.find((c) => c.technique === 'format-email')!;
    expect(fmt.raw.assertions).toEqual([{ type: 'element_visible', target: '#error', description: 'Vùng thông báo #error hiện ra' }]);
    expect(fmt.raw.oracle_confidence).toBe('medium');
  });

  it('nothing observed, constraint present: stays on the page (url_contains), low', () => {
    const cs = designForForm(siteMap([loginForm]), loginForm).cases;
    expect(cs.find((c) => c.technique === 'format-email')!.raw).toMatchObject({ assertions: [{ type: 'url_contains', expected: '/form.html' }], oracle_confidence: 'low' });
  });
});

describe('credentials are never invented', () => {
  it('login without testData: no success case, and it says why', () => {
    const { cases, skipped } = designForForm(siteMap([loginForm]), loginForm);
    expect(cases.some((c) => c.raw.isPositive)).toBe(false);
    expect(skipped[0].reason).toMatch(/cần tài khoản do người dùng cung cấp \(Email, Mật khẩu\)/);
    // negative cases only use values that are visibly not real accounts
    const values = cases.flatMap((c) => c.raw.steps.map((s) => s.action.value).filter(Boolean));
    expect(values.every((v) => !/admin|password123|student/i.test(String(v)))).toBe(true);
  });

  it('login with user-supplied testData: the success case uses exactly those values', () => {
    const { cases } = designForForm(siteMap([loginForm]), loginForm, { testData: { '#email': 'qa@example.org', '#password': 'Secret-123' } });
    const ok = cases.find((c) => c.technique === 'success-path')!;
    expect(valueOf(ok.raw, '#email')).toBe('qa@example.org');
    expect(valueOf(ok.raw, '#password')).toBe('Secret-123');
  });
});

describe('heuristic mode uses the existing validator, records in its own folder', () => {
  it('every designed case is validated by RequirementScenarioValidator; accepted cases become replayable scenarios', async () => {
    const out = uniqueTempDir('product-gen');
    const spy = jest.spyOn(RequirementScenarioValidator.prototype, 'validate');
    try {
      const r = await generateProductTests(siteMap([bookingForm, loginForm], true), { mode: 'heuristic', outRoot: out, now: () => new Date('2026-11-05T10:00:00Z') });
      expect(spy).toHaveBeenCalledTimes(r.cases.length + r.merged);
      expect(r.llm).toBeNull();
      expect(r.prompt).toBeNull();
      expect(r.cases.filter((c) => c.verdict.accepted).length).toBeGreaterThan(5);
      const meta = JSON.parse(fs.readFileSync(path.join(r.outDir!, '_run.meta.json'), 'utf-8'));
      expect(meta).toMatchObject({ generatorVersion: 'product-v2.0.2', mode: 'heuristic', siteMap: { version: SITE_MAP_VERSION, hash: r.siteMapHash }, llmCalls: 0 });
      // traceability: every record carries the commit that produced it (and whether src/ or prompts were modified)
      expect(meta.commit).toMatch(/^[0-9a-f]{40}$/);
      expect(typeof meta.codeDirty).toBe('boolean');
      expect(r.provenance).toEqual({ commit: meta.commit, dirty: meta.codeDirty });
      expect(path.relative(out, r.outDir!).replace(/\\/g, '/')).toBe('127_0_0_1_1/2026-11-05T10-00-00-000Z_heuristic');
      const files = fs.readdirSync(path.join(r.outDir!, 'scenarios'));
      expect(files.length).toBe(r.cases.filter((c) => c.verdict.runnable).length);
      const sc = JSON.parse(fs.readFileSync(path.join(r.outDir!, 'scenarios', files[0]), 'utf-8'));
      expect(sc).toMatchObject({ category: 'generated', mutation: null, testCase: { startUrl: URL0 }, generator: { version: 'product-v2.0.2', commit: meta.commit } });
      // a fixed folder name for local fixtures on random ports
      const named = await generateProductTests(siteMap([bookingForm], true), { mode: 'heuristic', outRoot: out, siteKey: 'fixture_booking', now: () => new Date('2026-11-05T10:00:00Z') });
      expect(path.relative(out, named.outDir!).replace(/\\/g, '/')).toBe('fixture_booking/2026-11-05T10-00-00-000Z_heuristic');
      expect(sc.testCase.steps.every((s: any) => s.locator)).toBe(true);
    } finally {
      spy.mockRestore();
      fs.rmSync(out, { recursive: true, force: true });
    }
  });

  it('the default output folder is experiments/generated-product, apart from the RQ1/RQ3 folders', () => {
    expect(path.relative(ROOT, DEFAULT_PRODUCT_OUT_ROOT).replace(/\\/g, '/')).toBe('experiments/generated-product');
  });
});

class StubLlm implements LLMClient {
  requests: LLMRequest[] = [];
  constructor(private readonly answers: string[]) {}
  async complete(request: LLMRequest): Promise<LLMResponse> {
    this.requests.push(request);
    const content = this.answers[this.requests.length - 1] ?? '{"scenarios":[]}';
    return { content, model: 'stub-model', servedModelVersion: 'stub-model-002', usage: { inputTokens: 100, outputTokens: 40, totalTokens: 140 } } as LLMResponse;
  }
  getEffectiveModel() {
    return 'stub-model';
  }
}

const goodLlmScenario = {
  name: 'Đặt lịch: số người là số thập phân',
  description: 'Giá trị 2.5 cho số người',
  category: 'negative_invalid_input',
  isPositive: false,
  preconditions: [],
  steps: [
    { order: 1, action: { type: 'fill', target_description: '#people', value: '2.5' }, targetDescription: 'Số người' },
    { order: 2, action: { type: 'click', target_description: '#booking-submit' }, targetDescription: 'Gửi' },
  ],
  assertions: [{ type: 'url_contains', expected: '/form.html', description: 'Vẫn ở trang' }],
  oracle_confidence: 'low',
  oracle_confidence_reason: 'step mismatch',
  validationFlags: [],
};
const badLlmScenario = { ...goodLlmScenario, name: 'Kiểm tra màu nút', steps: [{ ...goodLlmScenario.steps[0], action: { type: 'fill', target_description: '#people', value: '7' } }, goodLlmScenario.steps[1]], assertions: [{ type: 'element_color', target: '#booking-submit', expected: 'red', description: 'màu' }] };
const fixedLlmScenario = { ...goodLlmScenario, name: 'Kiểm tra số người âm', steps: [{ ...goodLlmScenario.steps[0], action: { type: 'fill', target_description: '#people', value: '-3' } }, goodLlmScenario.steps[1]] };

describe('AI-assisted mode (stubbed LLM)', () => {
  const map = siteMap([bookingForm]);

  it('gives the LLM the displayed values and accepts an assertion on their observed text only', async () => {
    const withTotal: SiteMap = { ...map, states: [{ ...map.states[0], displayed: [{ selector: '#total', tag: 'span', text: 'Tổng: 0 đồng' }] }] };
    const check = (name: string, value: string, expected: string) => ({
      ...goodLlmScenario,
      name,
      steps: [{ ...goodLlmScenario.steps[0], action: { type: 'fill', target_description: '#people', value } }, goodLlmScenario.steps[1]],
      assertions: [{ type: 'element_text', target: '#total', expected, description: 'Tổng tiền' }],
    });
    const answer = JSON.stringify({ scenarios: [check('Số người âm giữ tổng tiền', '-4', 'Tổng: 0 đồng'), check('Tổng tiền tự đoán', '-5', 'Tổng: 99 đồng')] });
    const run = async (m: SiteMap) => {
      const llm = new StubLlm([answer]);
      const r = await generateProductTests(m, { mode: 'ai', llm, record: false });
      return { form: JSON.parse(llm.requests[0].userPrompt).siteMap.forms[0], accepted: r.cases.filter((c) => c.origin === 'llm' && c.verdict.accepted).map((c) => c.name) };
    };
    const seen = await run(withTotal);
    expect(seen.form.displayed).toEqual([{ selector: '#total', text: 'Tổng: 0 đồng' }]);
    expect(seen.form.observedTexts).toContain('Tổng: 0 đồng');
    expect(seen.accepted).toEqual(['Số người âm giữ tổng tiền']);
    // Older maps have no displayed values: same answer, nothing to check against
    const blind = await run(map);
    expect(blind.form.displayed).toEqual([]);
    expect(blind.accepted).toEqual([]);
  });

  it('validates every LLM scenario, repairs rejected ones ONCE with the reasons, merges near-duplicates, applies renames, records model and tokens', async () => {
    const out = uniqueTempDir('product-gen-ai');
    try {
      const det = designForForm(map, bookingForm).cases;
      const dup = det.find((c) => c.technique === 'pattern')!.raw;
      const llm = new StubLlm([
        JSON.stringify({ scenarios: [goodLlmScenario, badLlmScenario, { ...dup, name: 'Trùng lặp' }], renames: [{ caseId: det[0].caseId, name: 'Gửi form đặt lịch khi để trống mọi ô' }] }),
        JSON.stringify({ scenarios: [fixedLlmScenario] }),
      ]);
      const r = await generateProductTests(map, { mode: 'ai', llm, outRoot: out });
      expect(llm.requests).toHaveLength(2);
      const prompt = loadProductPrompt();
      expect(llm.requests[0].systemPrompt).toBe(prompt.text);
      // only the scenario rejected for a fixable reason is sent back, with the validator's reasons
      const repair = JSON.parse(llm.requests[1].userPrompt).repair;
      expect(repair.map((x: any) => x.scenario.name)).toEqual(['Kiểm tra màu nút']);
      expect(repair[0].reasons.join(' ')).toMatch(/unsupported type "element_color"/);
      expect(r.llm).toMatchObject({ calls: 2, repairCalls: 1, proposed: 3, repaired: 1, renamed: 1, error: null });
      expect(r.llm!.usage).toMatchObject({ calls: 2, totalTokens: 280, servedModels: ['stub-model-002'], requestedModels: ['stub-model'] });
      // the near-duplicate was merged into the deterministic pattern case
      const pattern = r.cases.find((c) => c.technique === 'pattern')!;
      expect(pattern.mergedFrom.length).toBe(1);
      expect(r.cases.find((c) => c.name === 'Trùng lặp')).toBeUndefined();
      expect(r.cases.find((c) => c.caseId === det[0].caseId)!.name).toBe('Gửi form đặt lịch khi để trống mọi ô');
      expect(r.cases.filter((c) => c.origin === 'llm').map((c) => c.name)).toEqual(['Đặt lịch: số người là số thập phân']);
      expect(r.cases.filter((c) => c.origin === 'llm-repaired').map((c) => c.name)).toEqual(['Kiểm tra số người âm']);
      expect(r.cases.every((c) => c.verdict.accepted || c.origin === 'deterministic')).toBe(true);
      const meta = JSON.parse(fs.readFileSync(path.join(r.outDir!, '_run.meta.json'), 'utf-8'));
      const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/prompts/product-index.json'), 'utf-8'));
      expect(meta).toMatchObject({
        generatorVersion: PRODUCT_GEN_VERSION,
        mode: 'ai',
        prompt: { version: 'product-v2.0', sha256: index['product-v2.0'].sha256 },
        servedModels: ['stub-model-002'],
        tokens: { input: 200, output: 80, total: 280 },
        llmCalls: 2,
        counts: { llmProposed: 3, llmRepaired: 1, llmRenamed: 1, merged: 1 },
      });
      expect(Object.keys(meta.flags).length).toBeGreaterThan(0);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });

  it('every call goes through the budget: with 1 call allowed, the repair is refused and reported', async () => {
    const llm = new StubLlm([JSON.stringify({ scenarios: [badLlmScenario] }), JSON.stringify({ scenarios: [fixedLlmScenario] })]);
    const r = await generateProductTests(map, { mode: 'ai', llm, maxLlmCalls: 1, record: false });
    expect(llm.requests).toHaveLength(1);
    expect(r.llm!.error).toMatch(/budget/i);
    expect(r.cases.every((c) => c.origin === 'deterministic')).toBe(true);
  });

  it('AI mode without an LLM fails clearly; malformed answers are handled', async () => {
    await expect(generateProductTests(map, { mode: 'ai', record: false })).rejects.toThrow(/needs an LLM client/);
    const r = await generateProductTests(map, { mode: 'ai', llm: new StubLlm(['not json']), record: false });
    expect(r.llm!.error).toMatch(/JSON/);
    expect(parseLlmAnswer('```json\n{"scenarios":[],"renames":[{"caseId":"a","name":"b"}]}\n```').renames).toEqual([{ caseId: 'a', name: 'b' }]);
  });

  it('similarity and merging', () => {
    const a = designForForm(map, bookingForm).cases.map((c) => ({ caseId: c.caseId, origin: 'deterministic' as const, formId: c.formId, technique: c.technique, name: c.raw.name, rationale: '', raw: c.raw, verdict: {} as any, testCase: null, mergedFrom: [] as string[] }));
    expect(similarity(a[0].raw, a[0].raw)).toBe(1);
    const { kept, merged } = mergeNearDuplicates([...a, { ...a[1], caseId: 'copy', mergedFrom: [] }]);
    expect(merged).toBe(1);
    expect(kept).toHaveLength(a.length);
  });
});

describe('the product generator does not read defect files', () => {
  const MODULE = path.join(ROOT, 'src/product-gen');
  const FORBIDDEN = /src[\\/]defects|seeded_defects|experiments[\\/]defects|reports[\\/]defects|defects\/catalog|\.\.\/defects/i;

  it('no source file of the module names them', () => {
    for (const f of fs.readdirSync(MODULE).filter((x) => x.endsWith('.ts'))) {
      const text = fs.readFileSync(path.join(MODULE, f), 'utf-8');
      expect({ file: f, hit: FORBIDDEN.exec(text)?.[0] ?? null }).toEqual({ file: f, hit: null });
    }
  });

  it('no module it imports (transitively, inside src/) is under src/defects', () => {
    const seen = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const text = fs.readFileSync(file, 'utf-8');
      for (const m of text.matchAll(/(?:import|export)[^'"]*from\s+'(\.[^']+)'|require\('(\.[^']+)'\)/g)) {
        const rel = m[1] ?? m[2];
        const base = path.resolve(path.dirname(file), rel);
        const target = [`${base}.ts`, path.join(base, 'index.ts')].find((p) => fs.existsSync(p));
        if (target) visit(target);
      }
    };
    for (const f of fs.readdirSync(MODULE).filter((x) => x.endsWith('.ts'))) visit(path.join(MODULE, f));
    const offending = [...seen].map((f) => path.relative(ROOT, f).replace(/\\/g, '/')).filter((f) => f.startsWith('src/defects/'));
    expect(offending).toEqual([]);
    expect(seen.size).toBeGreaterThan(10);
  });

  // File accesses during a run: tests/unit/product-gen-reads.test.ts (needs a module mock of fs)
});

describe('product:generate arguments', () => {
  it('parses mode, sources and the LLM budget', () => {
    expect(parseProductArgs(['--site-map', 'x.json'])).toMatchObject({ siteMap: 'x.json', mode: 'heuristic', maxLlmCalls: 2 });
    expect(parseProductArgs(['--url', 'http://x/', '--mode', 'ai', '--max-llm-calls', '99'])).toMatchObject({ mode: 'ai', maxLlmCalls: 10 });
    expect(parseProductArgs(['--url', 'http://x/', '--site-key', 'fixture_booking'])).toMatchObject({ siteKey: 'fixture_booking' });
    expect(() => parseProductArgs(['--url', 'http://x/', '--site-key', '../x'])).toThrow(/--site-key/);
    expect(() => parseProductArgs(['--mode', 'ai'])).toThrow(/Usage/);
    expect(() => parseProductArgs(['--url', 'u', '--mode', 'x'])).toThrow(/heuristic or ai/);
  });
});

describe('controls without an id (common on real sites) still pass the existing validator', () => {
  it('the step names something the validator grounds (name / button text); the real selector becomes the locator', async () => {
    const noIds: FormInfo = {
      ...form('noid', 'other', [field({ id: undefined, selector: '#noid > input:nth-of-type(1)', name: 'people', type: 'number', label: 'Số người', min: '1', max: '3' })], 'Đặt chỗ'),
      submit: { selector: '#noid > button', tag: 'button', type: 'submit', label: 'Xác nhận', role: null, submitsForm: true, href: null },
    };
    const r = await generateProductTests(siteMap([noIds]), { mode: 'heuristic', record: false });
    expect(r.cases.length).toBeGreaterThan(3);
    expect(r.cases.every((c) => c.verdict.accepted)).toBe(true);
    const tc = r.cases.find((c) => c.technique === 'success-path')!.testCase!;
    expect(tc.steps.map((s) => [s.action.target_description, s.locator])).toEqual([
      ['[name="people"]', '#noid > input:nth-of-type(1)'],
      ['Xác nhận', '#noid > button'],
    ]);
  });
});
