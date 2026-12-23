#!/usr/bin/env node
'use strict';
// ============================================================
// tools/baseline-runner/run-baseline.js – run a HAND-WRITTEN Playwright baseline (plan section 5,
// "independent hand-written Playwright baseline") against the demo site, its seeded defects and its UI
// mutations, and write matrices in the same JSON shape as `npm run defects` / `npm run mutations`.
//
//   node tools/baseline-runner/run-baseline.js [--specs baseline-kit/specs] [--defects all|none|<id,id>]
//        [--mutations none|all|<id,id>] [--repeat 3] [--timeout 3000] [--run-timeout 60000]
//        [--out <dir>] [--start-url <url>] [--headed]
//   node tools/baseline-runner/run-baseline.js --clean-only [--specs …] [--repeat 3] --out <dir>
//        (for the test writer: clean app only, nothing injected, no matrices, neutral output)
//
// Writer modules: <specs>/*.js, CommonJS, each exporting { id, specId, title, run(page, helpers) }.
// No healing, no grounding, no LLM. The browser setup, the reset, and the defect / mutation injection are
// the harness's own code (PageManager, ExperimentRunner#applyMutation / #applyDefect), loaded through
// ts-node from web-test-agent/src – nothing is duplicated here. The catalogs are read only to list ids.
// Exit code: 0 = matrices written, 1 = a spec failed on the clean build (check the suite), 2 = usage error.
// ============================================================

const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..');
const WTA = path.join(REPO, 'web-test-agent');

/** ts-node from the project, so the harness's TypeScript runs unchanged */
function loadHarness() {
  if (!process.env.LOG_LEVEL) process.env.LOG_LEVEL = 'warn';
  require(path.join(WTA, 'node_modules', 'ts-node')).register({ transpileOnly: true, project: path.join(WTA, 'tsconfig.json') });
  const src = (p) => require(path.join(WTA, 'src', p));
  return {
    ExperimentRunner: src('experiment/experiment-runner').ExperimentRunner,
    PageManager: src('executor/page-manager').PageManager,
    DEMO_SITE_URL: src('experiment/project-paths').DEMO_SITE_URL,
    SEEDED_DEFECTS: src('defects/catalog').SEEDED_DEFECTS,
    UI_MUTATIONS: src('mutations/catalog').UI_MUTATIONS,
    computeDefectMetrics: src('defects/defect-metrics').computeDefectMetrics,
    writeDefectReport: src('defects/defect-report').writeDefectReport,
    computeMutationMetrics: src('mutations/mutation-metrics').computeMutationMetrics,
    writeMutationReport: src('mutations/mutation-report').writeMutationReport,
  };
}

// ─── helpers given to every spec ─────────────────────────────

class AssertionFailure extends Error {
  constructor(message) {
    super(message);
    this.name = 'AssertionFailure';
  }
}

function makeHelpers({ timeoutMs, startUrl }) {
  const fail = (msg) => {
    throw new AssertionFailure(msg);
  };
  const show = (v) => JSON.stringify(v);
  const expect = (actual) => ({
    toBe: (e) => Object.is(actual, e) || fail(`expected ${show(actual)} to be ${show(e)}`),
    toEqual: (e) => JSON.stringify(actual) === JSON.stringify(e) || fail(`expected ${show(actual)} to equal ${show(e)}`),
    toContain: (e) => (actual != null && actual.includes(e)) || fail(`expected ${show(actual)} to contain ${show(e)}`),
    toMatch: (re) => (typeof actual === 'string' && re.test(actual)) || fail(`expected ${show(actual)} to match ${re}`),
    toBeTruthy: () => !!actual || fail(`expected ${show(actual)} to be truthy`),
    toBeFalsy: () => !actual || fail(`expected ${show(actual)} to be falsy`),
  });
  /** Assertions on the page: wait up to the action timeout, then fail as an ASSERTION (not a step) */
  const within = async (what, check) => {
    const until = Date.now() + timeoutMs;
    let last;
    for (;;) {
      try {
        if (await check()) return;
      } catch (err) {
        last = err;
      }
      if (Date.now() >= until) fail(`${what}${last ? ` (${String(last.message ?? last).split('\n')[0]})` : ''}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  return {
    timeoutMs,
    startUrl,
    AssertionFailure,
    expect,
    assert: (cond, msg = 'assertion failed') => cond || fail(msg),
    fail,
    expectVisible: (locator) => within(`expected ${locator} to be visible`, () => locator.isVisible()),
    expectHidden: (locator) => within(`expected ${locator} to be hidden`, async () => !(await locator.isVisible())),
    expectText: (locator, text) => within(`expected ${locator} to have text ${show(text)}`, async () => (await locator.innerText()).trim() === text),
    expectTextContains: (locator, text) => within(`expected ${locator} to contain text ${show(text)}`, async () => (await locator.innerText()).includes(text)),
    expectUrlContains: (page, part) => within(`expected the URL to contain ${show(part)}`, () => page.url().includes(part)),
  };
}

// ─── writer modules ──────────────────────────────────────────

function loadSpecs(dir) {
  if (!fs.existsSync(dir)) throw new Error(`specs folder not found: ${dir}`);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort();
  const specs = files.map((f) => {
    const m = require(path.resolve(dir, f));
    const errs = [];
    if (typeof m.id !== 'string' || !/^[A-Za-z0-9._-]{1,80}$/.test(m.id)) errs.push('id must be a short string [A-Za-z0-9._-]');
    if (typeof m.title !== 'string' || !m.title.trim()) errs.push('title must be a non-empty string');
    if (typeof m.specId !== 'string' || !m.specId.trim()) errs.push('specId must name the spec it covers (e.g. "login")');
    if (typeof m.run !== 'function') errs.push('run(page, helpers) must be a function');
    if (errs.length) throw new Error(`${f}: ${errs.join('; ')}`);
    return { ...m, file: f };
  });
  const seen = new Set();
  for (const s of specs) {
    if (seen.has(s.id)) throw new Error(`duplicate spec id ${s.id}`);
    seen.add(s.id);
  }
  if (!specs.length) throw new Error(`no *.js specs in ${dir}`);
  return specs;
}

// ─── one run ─────────────────────────────────────────────────

/**
 * The defect / mutation lives in the loaded document, so a spec that opens the page again would go on
 * against the clean app. Repeat the injection after every navigation call of the spec that loaded a new
 * document (not after a same-document #hash change, which keeps it). Returns a function that gives the
 * number of documents loaded without an injection, e.g. through a navigation that is not wrapped here.
 */
function keepInjected(page, inject) {
  let loaded = 0;
  let injected = 0;
  page.on('domcontentloaded', () => {
    if (page.url() !== 'about:blank') loaded++;
  });
  for (const name of ['goto', 'reload', 'goBack', 'goForward']) {
    const original = page[name].bind(page);
    page[name] = async (...args) => {
      const response = await original(...args);
      if (loaded > injected) {
        injected = loaded;
        await inject();
      }
      return response;
    };
  }
  return () => loaded - injected;
}

/**
 * Fresh browser, start page, harness reset, optional mutation and defect, then the spec.
 * Returns { verdict, failureKind, durationMs, error }. A thrown AssertionFailure is an assertion
 * failure; anything else (timeout, missing element, page error) is a step failure.
 */
async function runOne(h, spec, { startUrl, timeoutMs, runTimeoutMs, headless, screenshotDir, defect = null, mutation = null }) {
  const runner = new h.ExperimentRunner({ llmClient: null, timeoutMs, headless });
  // PageManager creates its screenshot folder on launch; keep it inside --out (its default is cwd/reports/screenshots)
  const pm = new h.PageManager({ headless, screenshotDir });
  const t0 = Date.now();
  let timer;
  try {
    const page = await pm.launch();
    await page.goto(startUrl, { waitUntil: 'domcontentloaded' });
    const inject = async () => {
      await runner.applyMutation(page, 'reset', undefined);
      if (mutation) await runner.applyMutation(page, mutation, undefined, true);
      if (defect) await runner.applyDefect(page, defect);
    };
    await inject();
    const uninjected = keepInjected(page, inject);
    page.setDefaultTimeout(timeoutMs);
    page.setDefaultNavigationTimeout(timeoutMs);
    const helpers = makeHelpers({ timeoutMs, startUrl });
    const guard = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`run timeout: the spec did not finish within ${runTimeoutMs} ms`)), runTimeoutMs);
    });
    let specError = null;
    await Promise.race([Promise.resolve().then(() => spec.run(page, helpers)), guard]).catch((err) => {
      specError = err;
    });
    if ((defect || mutation) && uninjected() > 0) throw new Error(`rejected ${defect ? 'seeded defect' : 'UI mutation'} "${defect ?? mutation}": spec ${spec.id} loaded a page that did not get it`);
    if (specError) throw specError;
    return { verdict: 'PASS', failureKind: null, durationMs: Date.now() - t0, error: null };
  } catch (err) {
    const injection = /rejected (seeded defect|UI mutation)/.test(String(err.message));
    if (injection) throw err; // a defect / mutation that did not apply must never count as "not detected"
    return { verdict: 'FAIL', failureKind: err instanceof AssertionFailure || err?.name === 'AssertionFailure' ? 'assertion' : 'step', durationMs: Date.now() - t0, error: String(err.message ?? err).split('\n')[0].slice(0, 300) };
  } finally {
    clearTimeout(timer);
    await pm.close().catch(() => {});
  }
}

// ─── CLI ─────────────────────────────────────────────────────

function parseArgs(argv) {
  const a = { specs: path.join(REPO, 'baseline-kit', 'specs'), defects: 'all', mutations: 'none', repeat: 3, timeoutMs: 3000, runTimeoutMs: 60_000, out: null, startUrl: null, headless: true, cleanOnly: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => {
      if (i + 1 >= argv.length) throw new Error(`missing value for ${k}`);
      return argv[++i];
    };
    const int = (x, min) => {
      const n = Number(x);
      if (!Number.isInteger(n) || n < min) throw new Error(`${k} must be an integer >= ${min}`);
      return n;
    };
    if (k === '--specs') a.specs = path.resolve(v());
    else if (k === '--defects') a.defects = v();
    else if (k === '--mutations') a.mutations = v();
    else if (k === '--repeat') a.repeat = int(v(), 1);
    else if (k === '--timeout') a.timeoutMs = int(v(), 100);
    else if (k === '--run-timeout') a.runTimeoutMs = int(v(), 1000);
    else if (k === '--out') a.out = path.resolve(v());
    else if (k === '--start-url') a.startUrl = v();
    else if (k === '--headed') a.headless = false;
    else if (k === '--clean-only') a.cleanOnly = true;
    else throw new Error(`unknown option ${k}`);
  }
  if (!a.out) throw new Error('--out <dir> is required (never write into reports/)');
  if (a.cleanOnly) {
    a.defects = 'none';
    a.mutations = 'none';
  }
  const rel = path.relative(path.join(WTA, 'reports'), a.out);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('--out must not be inside web-test-agent/reports (records are added there only by the author)');
  return a;
}

/** "all" | "none" | "id,id" against a catalog; unknown ids are an error */
function pick(sel, catalog, what) {
  if (sel === 'none') return [];
  if (sel === 'all') return [...catalog];
  const ids = sel.split(',').map((s) => s.trim()).filter(Boolean);
  const out = ids.map((id) => catalog.find((c) => c.id === id) ?? null);
  const unknown = ids.filter((id, i) => !out[i]);
  if (unknown.length) throw new Error(`unknown ${what} id(s): ${unknown.join(', ')}`);
  return out;
}

/** Writer mode: every spec on the clean app, `repeat` times; prints only PASS / FAIL and the error */
async function cleanOnly(h, a, specs, startUrl, log) {
  fs.mkdirSync(a.out, { recursive: true });
  const opts = { startUrl, timeoutMs: a.timeoutMs, runTimeoutMs: a.runTimeoutMs, headless: a.headless, screenshotDir: path.join(a.out, 'screenshots') };
  const results = [];
  log(`clean app check: ${specs.length} test(s), ${a.repeat} repeat(s), action timeout ${a.timeoutMs} ms`);
  for (let repeat = 1; repeat <= a.repeat; repeat++) {
    for (const spec of specs) {
      const r = await runOne(h, spec, opts);
      results.push({ id: spec.id, repeat, verdict: r.verdict, failureKind: r.failureKind, error: r.error });
      log(`r${repeat} ${spec.id.padEnd(32)} ${r.verdict === 'PASS' ? 'PASS' : `FAIL (${r.failureKind}): ${r.error}`}`);
    }
  }
  fs.writeFileSync(path.join(a.out, 'clean-check.json'), JSON.stringify({ at: new Date().toISOString(), repeat: a.repeat, results }, null, 2) + '\n');
  const failed = results.filter((r) => r.verdict !== 'PASS');
  log(failed.length ? `${failed.length} run(s) FAILED: fix them before the freeze` : 'all runs PASSED');
  return { defectRecords: [], mutationRecords: [], written: {}, cleanFailures: failed.length, results };
}

async function main(argv, { log = (s) => console.log(s), harness } = {}) {
  const a = parseArgs(argv);
  const h = harness ?? loadHarness();
  const specs = loadSpecs(a.specs);
  const startUrl = a.startUrl ?? h.DEMO_SITE_URL;
  if (a.cleanOnly) return cleanOnly(h, a, specs, startUrl, log);
  const defects = pick(a.defects, h.SEEDED_DEFECTS, 'defect');
  const mutations = pick(a.mutations, h.UI_MUTATIONS, 'mutation');
  const opts = { startUrl, timeoutMs: a.timeoutMs, runTimeoutMs: a.runTimeoutMs, headless: a.headless, screenshotDir: path.join(a.out, 'screenshots') };
  fs.mkdirSync(a.out, { recursive: true });
  const runLog = path.join(a.out, 'runs.jsonl'); // per-run error text (the matrices keep the harness shape)
  const note = (o) => fs.appendFileSync(runLog, JSON.stringify({ at: new Date().toISOString(), ...o }) + '\n');
  log(`baseline-runner: ${specs.length} spec(s), ${defects.length} defect(s) + clean, ${mutations.length} mutation(s), repeat ${a.repeat}, action timeout ${a.timeoutMs} ms, start ${startUrl}`);

  const defectRecords = [];
  const mutationRecords = [];
  for (let repeat = 1; repeat <= a.repeat; repeat++) {
    for (const spec of specs) {
      for (const d of [null, ...defects]) {
        const r = await runOne(h, spec, { ...opts, defect: d?.id ?? null });
        defectRecords.push({ scenarioId: spec.id, defectId: d?.id ?? null, configuration: 'baseline', repeat, verdict: r.verdict, failureKind: r.failureKind, healingAttempted: false, durationMs: r.durationMs, llmCalls: 0, llmErrors: 0 });
        note({ kind: 'defect', scenarioId: spec.id, defectId: d?.id ?? null, repeat, verdict: r.verdict, failureKind: r.failureKind, error: r.error });
        log(`r${repeat} ${spec.id.padEnd(28)} ${(d?.id ?? '(clean)').padEnd(28)} ${r.verdict === 'PASS' ? 'PASS' : `FAIL(${r.failureKind})`}`);
      }
      for (const m of mutations) {
        const r = await runOne(h, spec, { ...opts, mutation: m.id });
        mutationRecords.push({ mutationId: m.id, scenarioId: spec.id, configuration: 'baseline', repeat, verdict: r.verdict, failureKind: r.failureKind, healingAttempted: false, healingStatus: null, healingStrategy: null, durationMs: r.durationMs, llmCalls: 0, llmErrors: 0 });
        note({ kind: 'mutation', scenarioId: spec.id, mutationId: m.id, repeat, verdict: r.verdict, failureKind: r.failureKind, error: r.error });
        log(`r${repeat} ${spec.id.padEnd(28)} ${`mutation ${m.id}`.padEnd(28)} ${r.verdict === 'PASS' ? 'PASS' : `FAIL(${r.failureKind})`}`);
      }
    }
  }

  const generatedAt = new Date().toISOString();
  const scenarioIds = specs.map((s) => s.id);
  const written = {};
  if (defectRecords.length) {
    const metrics = [h.computeDefectMetrics(defectRecords, defects, scenarioIds, 'baseline')];
    written.defects = h.writeDefectReport({ generatedAt, scenariosPath: a.specs, repeat: a.repeat, llmModel: null, catalog: defects, scenarioIds, records: defectRecords, metrics }, path.join(a.out, 'defects'));
    const m = metrics[0];
    log(`defects: DDR ${m.detectedDefects}/${m.totalDefects}, valid specs ${m.validScenarios}/${m.totalScenarios}, flaky cells ${m.flakyCells}`);
  }
  if (mutationRecords.length) {
    const metrics = [h.computeMutationMetrics(mutationRecords, mutations, 'baseline')];
    written.mutations = h.writeMutationReport({ generatedAt, scenariosPath: a.specs, repeat: a.repeat, llmModel: null, catalog: mutations, records: mutationRecords, metrics }, path.join(a.out, 'mutations'));
  }
  // one stub scenario per spec, so `npm run rq3:analyze -- --scenarios <out>/scenarios` can load the set (flat layout)
  const scen = path.join(a.out, 'scenarios');
  fs.mkdirSync(scen, { recursive: true });
  for (const s of specs) {
    fs.writeFileSync(path.join(scen, `${s.id}.json`), JSON.stringify({ id: s.id, category: s.specId, mutation: null, handWritten: { file: s.file, specId: s.specId }, testCase: { id: s.id, name: s.title, steps: [], assertions: [] } }, null, 2) + '\n');
  }
  const cleanFailures = defectRecords.filter((r) => r.defectId === null && r.verdict !== 'PASS');
  if (cleanFailures.length) log(`WARNING: ${cleanFailures.length} clean-build run(s) failed; those specs are invalid for the defect matrix`);
  log(`written: ${JSON.stringify(written)}; per-run errors: ${runLog}`);
  return { defectRecords, mutationRecords, written, cleanFailures: cleanFailures.length };
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (r) => process.exit(r.cleanFailures ? 1 : 0),
    (err) => {
      console.error(`run-baseline: ${err.message}`);
      process.exit(2);
    },
  );
}

module.exports = { main, parseArgs, loadSpecs, makeHelpers, runOne, pick, loadHarness, AssertionFailure };
