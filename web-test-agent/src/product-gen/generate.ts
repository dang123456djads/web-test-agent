import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { RequirementScenarioValidator, ValidationContext } from '../generator/requirement-validator';
import type { RawGeneratedAssertion, RawGeneratedScenario, ScenarioValidationVerdict, TestCase } from '../generator/types';
import type { LLMClient } from '../llm/types';
import { BudgetedLlmClient } from '../safety/budgeted-llm-client';
import { SafetyGuard } from '../safety/safety-guard';
import { LlmUsageRecorder } from '../report-v2/llm-usage';
import type { FormInfo, SiteMap } from '../explorer/sitemap/model';
import { userFields } from '../explorer/sitemap/classify';
import { isContentSignal } from '../rq3/content-observer';
import { loadProductPrompt, PRODUCT_GEN_VERSION, PRODUCT_PROMPT_VERSION, siteMapHash, validationInputs } from './context';
import { provenance, Provenance } from './provenance';
import { DesignedCase, designForSiteMap, DesignOptions, SkippedDesign } from './design';

// ============================================================
// Product generator – web-test-agent / src/product-gen/generate.ts
// Separate from the frozen RQ1/RQ3 generator (it only IMPORTS the existing
// RequirementScenarioValidator and calls it unchanged).
//   heuristic: deterministic design from the site map (design.ts), every
//              case validated by the existing validator;
//   ai:        heuristic + the LLM proposes extra scenarios / better names
//              (prompt docs/prompts/product-v2.0.txt); every LLM scenario
//              goes through the validator; rejected ones get ONE repair
//              call with the validator's reasons; near-duplicates are
//              merged (the deterministic case is kept). All LLM calls go
//              through BudgetedLlmClient (SafetyGuard budget).
// Records: experiments/generated-product/<site>/<stamp>_<mode>/
//   _run.meta.json (generator version, prompt hash, site-map hash, served
//   model, tokens, flags, counts), cases.json, scenarios/<id>.json
//   (accepted, runnable cases in the ExperimentScenario format, so
//   `npm run defects -- --scenarios <folder>/scenarios` can replay them).
// ============================================================

export const DEFAULT_PRODUCT_OUT_ROOT = path.resolve(__dirname, '..', '..', 'experiments', 'generated-product');

export type ProductMode = 'heuristic' | 'ai';

export interface ProductCase {
  caseId: string;
  origin: 'deterministic' | 'llm' | 'llm-repaired';
  formId: string | null;
  technique: string;
  name: string;
  rationale: string;
  raw: RawGeneratedScenario;
  verdict: Pick<ScenarioValidationVerdict, 'accepted' | 'runnable' | 'rejectionReason' | 'validationFlags' | 'oracleConfidence' | 'groundedStepRatio' | 'isPositive'>;
  testCase: TestCase | null;
  /** caseIds merged into this one as near-duplicates */
  mergedFrom: string[];
  /** Set when the user completed a positive case on the review screen: the case it was made from */
  completedFrom?: string;
}

export interface ProductGenOptions extends DesignOptions {
  mode: ProductMode;
  /** Required for mode "ai"; never built here */
  llm?: LLMClient | null;
  /** LLM call budget for mode "ai" (propose + repair). Default 2 */
  maxLlmCalls?: number;
  /** Write the records (default true) */
  record?: boolean;
  outRoot?: string;
  /** Folder name of the site under outRoot (default: from the start URL, e.g. file_demo-site, 127_0_0_1_5173) */
  siteKey?: string;
  /** Similarity at or above which two cases are near-duplicates. Default 0.9 */
  duplicateThreshold?: number;
  now?: () => Date;
}

export interface ProductGenResult {
  generatorVersion: typeof PRODUCT_GEN_VERSION;
  /** Code that produced this result (commit + whether src/ or prompts were modified) */
  provenance: Provenance;
  mode: ProductMode;
  siteMapHash: string;
  prompt: { version: string; sha256: string } | null;
  cases: ProductCase[];
  skipped: SkippedDesign[];
  llm: { calls: number; repairCalls: number; usage: ReturnType<LlmUsageRecorder['snapshot']>; renamed: number; proposed: number; accepted: number; repaired: number; error: string | null } | null;
  merged: number;
  outDir: string | null;
}

function formOf(map: SiteMap, formId: string | null): FormInfo | undefined {
  return formId ? map.forms.find((f) => f.formId === formId) : map.forms[0];
}

function contextFor(map: SiteMap, form: FormInfo | undefined, opts: ProductGenOptions): ValidationContext {
  const inputs = form ? validationInputs(map, form) : { elements: [], signals: [], observedTexts: [] };
  const testData = opts.testData ? Object.entries(opts.testData).map(([k, v]) => `${k}: ${v}`).join('\n') : undefined;
  const expectations = [...(opts.expected?.success ?? []), ...(opts.expected?.failure ?? [])];
  return {
    url: form?.url ?? map.startUrl,
    requirement: `Kiểm thử form ${form?.heading ?? form?.classification.kind ?? ''} trên ${form?.url ?? map.startUrl}`,
    testData,
    expectedOutcomes: expectations.length ? expectations.map((a) => `${a.type} ${a.target ?? ''} ${a.expected ?? ''}`.trim()).join('\n') : undefined,
    observedElements: inputs.elements,
    pageSignals: inputs.signals,
  };
}

/** Every step gets a locator: the real selector from the design's map, else the target itself */
function withLocators(tc: TestCase | undefined, startUrl: string, map: Record<number, string> = {}): TestCase | null {
  if (!tc) return null;
  return { ...tc, startUrl, steps: tc.steps.map((s) => (s.locator ? s : { ...s, locator: map[s.order] ?? s.action.target_description })) };
}

// ─── Near-duplicate detection ─────────────────────────────────

function tokens(raw: RawGeneratedScenario): Set<string> {
  const t = new Set<string>();
  for (const s of raw.steps) t.add(`s:${s.action.type}|${s.action.target_description}|${(s.action.value ?? '').trim().toLowerCase()}`);
  for (const a of raw.assertions) t.add(`a:${a.type}|${a.target ?? ''}|${(a.expected ?? '').trim().toLowerCase()}`);
  t.add(`c:${raw.category}`);
  return t;
}

export function similarity(a: RawGeneratedScenario, b: RawGeneratedScenario): number {
  const x = tokens(a);
  const y = tokens(b);
  let inter = 0;
  for (const v of x) if (y.has(v)) inter++;
  const union = x.size + y.size - inter;
  return union ? inter / union : 1;
}

/** Keeps the first of each near-duplicate group (deterministic cases come first) */
export function mergeNearDuplicates(cases: ProductCase[], threshold = 0.9): { kept: ProductCase[]; merged: number } {
  const kept: ProductCase[] = [];
  let merged = 0;
  for (const c of cases) {
    const twin = kept.find((k) => similarity(k.raw, c.raw) >= threshold);
    if (twin) {
      twin.mergedFrom.push(c.caseId);
      merged++;
    } else kept.push(c);
  }
  return { kept, merged };
}

// ─── LLM response parsing ─────────────────────────────────────

export function parseLlmAnswer(content: string): { scenarios: RawGeneratedScenario[]; renames: Array<{ caseId: string; name: string }> } {
  const cleaned = content.replace(/^```(?:json)?\s*/m, '').replace(/\s*```\s*$/m, '').trim();
  const parsed = JSON.parse(cleaned);
  const scenarios = Array.isArray(parsed?.scenarios) ? parsed.scenarios : [];
  const renames = Array.isArray(parsed?.renames) ? parsed.renames.filter((r: any) => typeof r?.caseId === 'string' && typeof r?.name === 'string' && r.name.trim()) : [];
  return { scenarios, renames };
}

function siteMapForPrompt(map: SiteMap, opts: ProductGenOptions) {
  return {
    startUrl: map.startUrl,
    forms: map.forms.map((f) => ({
      formId: f.formId,
      kind: f.classification.kind,
      heading: f.heading,
      url: f.url,
      submit: f.submit ? { selector: f.submit.selector, label: f.submit.label } : null,
      fields: userFields(f).map((x) => ({ selector: x.selector, type: x.type, label: x.label, required: x.required, pattern: x.pattern, minLength: x.minLength, maxLength: x.maxLength, min: x.min, max: x.max, options: x.options.map((o) => o.value) })),
      feedback: validationInputs(map, f).signals.filter((s) => s.type === 'feedback').map((s) => s.selector),
      displayed: validationInputs(map, f).signals.filter(isContentSignal).map((s) => ({ selector: s.selector, text: s.text })),
      observedTexts: validationInputs(map, f).observedTexts,
    })),
    testData: opts.testData ?? null,
    expectedOutcomes: opts.expected ?? null,
  };
}

// ─── Main entry ───────────────────────────────────────────────

export async function generateProductTests(map: SiteMap, opts: ProductGenOptions): Promise<ProductGenResult> {
  const validator = new RequirementScenarioValidator();
  const verdicts = new Map<string, ScenarioValidationVerdict[]>();
  const validate = (raw: RawGeneratedScenario, formId: string | null): ScenarioValidationVerdict => {
    const form = formOf(map, formId);
    const key = form?.formId ?? '-';
    const prev = verdicts.get(key) ?? [];
    const v = validator.validate(raw, contextFor(map, form, opts), prev);
    verdicts.set(key, [...prev, v]);
    return v;
  };
  const toCase = (
    d: { caseId: string; formId: string | null; technique: string; rationale: string; raw: RawGeneratedScenario; locators?: Record<number, string> },
    origin: ProductCase['origin']
  ): ProductCase => {
    const v = validate(d.raw, d.formId);
    const form = formOf(map, d.formId);
    return {
      caseId: d.caseId,
      origin,
      formId: d.formId,
      technique: d.technique,
      name: d.raw.name,
      rationale: d.rationale,
      raw: d.raw,
      verdict: {
        accepted: v.accepted,
        runnable: v.runnable,
        rejectionReason: v.rejectionReason,
        validationFlags: v.validationFlags,
        oracleConfidence: v.oracleConfidence,
        groundedStepRatio: v.groundedStepRatio,
        isPositive: v.isPositive,
      },
      testCase: v.accepted ? withLocators(v.testCase, (form?.url ?? map.startUrl).split('#')[0], d.locators) : null,
      mergedFrom: [],
    };
  };

  const design = designForSiteMap(map, opts);
  let cases: ProductCase[] = design.cases.map((d: DesignedCase) => toCase(d, 'deterministic'));
  let llmInfo: ProductGenResult['llm'] = null;
  let validatorMerged = 0;
  let prompt: ProductGenResult['prompt'] = null;

  if (opts.mode === 'ai') {
    if (!opts.llm) throw new Error('AI mode needs an LLM client (GEMINI_API_KEY); use mode "heuristic" without AI');
    const p = loadProductPrompt();
    prompt = { version: PRODUCT_PROMPT_VERSION, sha256: p.sha256 };
    const guard = new SafetyGuard({ maxLlmCalls: opts.maxLlmCalls ?? 2, maxActions: 0 });
    const usage = new LlmUsageRecorder();
    const llm = new BudgetedLlmClient(usage.wrap(opts.llm), guard);
    llmInfo = { calls: 0, repairCalls: 0, usage: usage.snapshot(), renamed: 0, proposed: 0, accepted: 0, repaired: 0, error: null };
    const formIdFor = (raw: RawGeneratedScenario): string | null => {
      const sels = new Set(raw.steps.map((s) => s.action?.target_description));
      return map.forms.find((f) => f.fields.some((x) => sels.has(x.selector)) || (f.submit && sels.has(f.submit.selector)))?.formId ?? null;
    };
    try {
      llmInfo.calls++;
      const res = await llm.complete({
        systemPrompt: p.text,
        userPrompt: JSON.stringify({ siteMap: siteMapForPrompt(map, opts), existingCases: cases.map((c) => ({ caseId: c.caseId, name: c.name, technique: c.technique, formId: c.formId })) }),
        temperature: 0,
        maxTokens: 16384,
      });
      const answer = parseLlmAnswer(res.content);
      for (const r of answer.renames) {
        const c = cases.find((x) => x.caseId === r.caseId);
        if (c) {
          c.name = r.name.trim();
          llmInfo.renamed++;
        }
      }
      llmInfo.proposed = answer.scenarios.length;
      const fresh = answer.scenarios.map((raw, i) => {
        const formId = formIdFor(raw);
        return toCase({ caseId: `llm-${i + 1}`, formId, technique: 'llm', rationale: raw.oracle_confidence_reason ?? 'Đề xuất của LLM.', raw }, 'llm');
      });
      // A validator "duplicate" is a near-duplicate of an existing case: merged, not repaired
      let dupMerged = 0;
      for (const c of fresh.filter((x) => !x.verdict.accepted && x.verdict.validationFlags.includes('duplicate_scenario'))) {
        const twin = [...cases].sort((a, b) => similarity(b.raw, c.raw) - similarity(a.raw, c.raw))[0];
        if (twin) {
          twin.mergedFrom.push(c.caseId);
          dupMerged++;
        }
      }
      validatorMerged = dupMerged;
      const rejected = fresh.filter((c) => !c.verdict.accepted && !c.verdict.validationFlags.includes('duplicate_scenario'));
      let repairedOk: ProductCase[] = [];
      if (rejected.length) {
        // ONE repair attempt for all rejected scenarios, with the validator's reasons
        llmInfo.repairCalls++;
        llmInfo.calls++;
        const fix = await llm.complete({
          systemPrompt: p.text,
          userPrompt: JSON.stringify({
            repair: rejected.map((c) => ({ caseId: c.caseId, scenario: c.raw, reasons: [c.verdict.rejectionReason, ...c.verdict.validationFlags].filter(Boolean) })),
            siteMap: siteMapForPrompt(map, opts),
          }),
          temperature: 0,
          maxTokens: 16384,
        });
        const again = parseLlmAnswer(fix.content).scenarios.map((raw, i) =>
          toCase({ caseId: `llm-repair-${i + 1}`, formId: formIdFor(raw), technique: 'llm', rationale: raw.oracle_confidence_reason ?? 'Đề xuất của LLM, đã sửa theo lý do của validator.', raw }, 'llm-repaired')
        );
        repairedOk = again.filter((c) => c.verdict.accepted);
        llmInfo.repaired = repairedOk.length;
      }
      const llmAccepted = [...fresh.filter((c) => c.verdict.accepted), ...repairedOk];
      llmInfo.accepted = llmAccepted.length;
      cases = [...cases, ...llmAccepted];
    } catch (err) {
      llmInfo.error = String((err as Error)?.message ?? err);
    }
    llmInfo.usage = usage.snapshot();
  }

  const { kept, merged: similarMerged } = mergeNearDuplicates(cases, opts.duplicateThreshold ?? 0.9);
  const merged = similarMerged + validatorMerged;
  const result: ProductGenResult = {
    generatorVersion: PRODUCT_GEN_VERSION,
    provenance: provenance(),
    mode: opts.mode,
    siteMapHash: siteMapHash(map),
    prompt,
    cases: kept,
    skipped: design.skipped,
    llm: llmInfo,
    merged,
    outDir: null,
  };
  if (opts.record !== false) result.outDir = recordRun(map, result, opts);
  return result;
}

function siteKey(map: SiteMap): string {
  try {
    const u = new URL(map.startUrl);
    if (u.protocol === 'file:') return `file_${path.basename(path.dirname(decodeURIComponent(u.pathname)))}`;
    return u.host.replace(/[^a-z0-9]+/gi, '_');
  } catch {
    return 'site';
  }
}

export function recordRun(map: SiteMap, r: ProductGenResult, opts: ProductGenOptions): string {
  const now = (opts.now ?? (() => new Date()))();
  const dir = path.join(opts.outRoot ?? DEFAULT_PRODUCT_OUT_ROOT, opts.siteKey ?? siteKey(map), `${now.toISOString().replace(/[:.]/g, '-')}_${r.mode}`);
  fs.mkdirSync(path.join(dir, 'scenarios'), { recursive: true });
  const accepted = r.cases.filter((c) => c.verdict.accepted);
  const runnable = accepted.filter((c) => c.verdict.runnable && c.testCase);
  const flagCounts: Record<string, number> = {};
  for (const c of r.cases) for (const f of c.verdict.validationFlags) flagCounts[f] = (flagCounts[f] ?? 0) + 1;
  const meta = {
    generatorVersion: r.generatorVersion,
    commit: r.provenance.commit,
    codeDirty: r.provenance.dirty,
    mode: r.mode,
    createdAt: now.toISOString(),
    siteMap: { version: map.version, startUrl: map.startUrl, hash: r.siteMapHash, forms: map.forms.length },
    prompt: r.prompt,
    requestedModels: r.llm?.usage.requestedModels ?? [],
    servedModels: r.llm?.usage.servedModels ?? [],
    tokens: r.llm ? { input: r.llm.usage.inputTokens, output: r.llm.usage.outputTokens, total: r.llm.usage.totalTokens } : null,
    llmCalls: r.llm?.calls ?? 0,
    llmError: r.llm?.error ?? null,
    counts: {
      cases: r.cases.length,
      deterministic: r.cases.filter((c) => c.origin === 'deterministic').length,
      llm: r.cases.filter((c) => c.origin !== 'deterministic').length,
      accepted: accepted.length,
      runnable: runnable.length,
      merged: r.merged,
      llmProposed: r.llm?.proposed ?? 0,
      llmAccepted: r.llm?.accepted ?? 0,
      llmRepaired: r.llm?.repaired ?? 0,
      llmRenamed: r.llm?.renamed ?? 0,
    },
    flags: flagCounts,
    oracleConfidence: { high: r.cases.filter((c) => c.verdict.oracleConfidence === 'high').length, medium: r.cases.filter((c) => c.verdict.oracleConfidence === 'medium').length, low: r.cases.filter((c) => c.verdict.oracleConfidence === 'low').length },
    skipped: r.skipped,
    note: 'Product generator, separate from the RQ1/RQ3 pre-registered generator; not part of any RQ3 analysis.',
  };
  fs.writeFileSync(path.join(dir, '_run.meta.json'), JSON.stringify(meta, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'cases.json'), JSON.stringify(r.cases, null, 2) + '\n');
  for (const c of runnable) {
    const scenario = { id: c.caseId, category: 'generated', mutation: null, testCase: c.testCase, generator: { version: r.generatorVersion, ...r.provenance } };
    fs.writeFileSync(path.join(dir, 'scenarios', `${c.caseId}.json`), JSON.stringify(scenario, null, 2) + '\n');
  }
  return dir;
}

// ─── Completing a positive case on the review screen ─────────

/** Assertion types the user can pick as the expected outcome (all supported by replay) */
export const USER_ASSERTION_TYPES = ['element_visible', 'element_text', 'url_contains'] as const;

export class CompletionError extends Error {}

export interface CaseCompletion {
  /** Value per step target (its target_description or real locator): the user's own data, never invented */
  testData: Record<string, string>;
  /** What must hold after a successful submit: the user's own oracle */
  expected: { success: RawGeneratedAssertion[] };
}

/** Steps that need a value from the user (fill / select; a checkbox click carries no value) */
export function stepsNeedingData(c: ProductCase): Array<{ order: number; target: string; locator: string | null; label: string; suggestion: string | null }> {
  return c.raw.steps
    .filter((s) => s.action.type === 'fill' || s.action.type === 'select')
    .map((s) => ({
      order: s.order,
      target: s.action.target_description,
      locator: c.testCase?.steps.find((t) => t.order === s.order)?.locator ?? null,
      label: s.targetDescription ?? s.action.target_description,
      // the designer's constraint-derived value: shown only as a suggestion the user may accept
      suggestion: s.action.value ?? null,
    }));
}

/**
 * A positive case completed with the user's data and expected outcome. Passed to the
 * existing validator unchanged as testData / expectedOutcomes (the RQ1 rule decides
 * whether it is runnable: every filled value must be one the user supplied).
 */
export function completeCase(map: SiteMap, original: ProductCase, input: CaseCompletion): ProductCase {
  if (!original.verdict.isPositive) throw new CompletionError('Chỉ ca dương tính (gửi thành công) mới cần bổ sung dữ liệu và kết quả mong đợi.');
  if (!original.testCase) throw new CompletionError('Validator đã loại ca này; không bổ sung được.');
  const testData = input?.testData && typeof input.testData === 'object' ? input.testData : {};
  const success = (Array.isArray(input?.expected?.success) ? input.expected.success : [])
    .filter((a) => a && (USER_ASSERTION_TYPES as readonly string[]).includes(a.type))
    .map((a) => ({
      type: a.type,
      ...(a.target?.trim() ? { target: a.target.trim() } : {}),
      ...(a.expected?.trim() ? { expected: a.expected.trim() } : {}),
      description: a.description?.trim() || 'Kết quả mong đợi do người dùng nhập',
    }))
    .filter((a) => (a.type === 'url_contains' ? !!a.expected : !!a.target && (a.type !== 'element_text' || !!a.expected)));
  if (!success.length) {
    throw new CompletionError('Cần ít nhất một kết quả mong đợi do bạn nhập (phần tử hiện ra, phần tử có nội dung, hoặc URL chứa). Hệ thống không tự đặt kết quả mong đợi.');
  }
  const need = stepsNeedingData(original);
  const used: Record<string, string> = {};
  const missing: string[] = [];
  const values = new Map<number, string>();
  for (const n of need) {
    const v = testData[n.target] ?? (n.locator ? testData[n.locator] : undefined);
    if (typeof v !== 'string' || !v.trim()) missing.push(n.label);
    else {
      values.set(n.order, v);
      used[n.target] = v;
    }
  }
  if (missing.length) throw new CompletionError(`Thiếu dữ liệu cho: ${missing.join(', ')}. Mỗi ô phải do bạn nhập hoặc bạn bấm "Dùng gợi ý".`);

  const raw: RawGeneratedScenario = {
    ...original.raw,
    steps: original.raw.steps.map((s) => (values.has(s.order) ? { ...s, action: { ...s.action, value: values.get(s.order) } } : s)),
    assertions: success,
    oracle_confidence: 'high',
    oracle_confidence_reason: 'Dữ liệu và kết quả mong đợi do người dùng cung cấp trên màn hình duyệt.',
    validationFlags: (original.raw.validationFlags ?? []).filter((f) => f !== 'outcome_unobservable'),
  };
  const form = formOf(map, original.formId);
  const v = new RequirementScenarioValidator().validate(raw, contextFor(map, form, { mode: 'heuristic', testData: used, expected: { success } }), []);
  const locators: Record<number, string> = {};
  for (const s of original.testCase.steps) if (s.locator) locators[s.order] = s.locator;
  const caseId = createHash('sha256').update(`${original.caseId}|${JSON.stringify(raw.steps)}|${JSON.stringify(success)}`).digest('hex').slice(0, 16);
  return {
    caseId,
    origin: original.origin,
    formId: original.formId,
    technique: original.technique,
    name: original.name,
    rationale: `${original.rationale} Đã bổ sung dữ liệu và kết quả mong đợi của người dùng.`,
    raw,
    verdict: {
      accepted: v.accepted,
      runnable: v.runnable,
      rejectionReason: v.rejectionReason,
      validationFlags: v.validationFlags,
      oracleConfidence: v.oracleConfidence,
      groundedStepRatio: v.groundedStepRatio,
      isPositive: v.isPositive,
    },
    testCase: v.accepted ? withLocators(v.testCase, (form?.url ?? map.startUrl).split('#')[0], locators) : null,
    mergedFrom: [],
    completedFrom: original.caseId,
  };
}
