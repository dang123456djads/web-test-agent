'use strict';
// Tests of tools/baseline-runner with tiny sample specs in a temp dir: real Chromium on the local demo site
// (file://, no network), 2 defects, 2 mutations, a timeout and repeats. No LLM.
//   node --test tools/baseline-runner/test/run-baseline.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { main, parseArgs, loadSpecs, loadHarness, pick } = require('../run-baseline');

const h = loadHarness();
const D = h.SEEDED_DEFECTS.slice(0, 2).map((d) => d.id);
const M = h.UI_MUTATIONS.filter((m) => m.expectation !== 'control').slice(0, 2).map((m) => m.id);

function sampleSpecs(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'a-login.js'),
    `module.exports = { id: 'login-ok', specId: 'login', title: 'valid login shows the dashboard',
  async run(page, h) {
    await page.fill('#email', 'admin@example.com');
    await page.fill('#password', 'password123');
    await page.click('#login-btn');
    await h.expectText(page.locator('#current-page'), 'dashboard');
  } };\n`,
  );
  fs.writeFileSync(
    path.join(dir, 'b-assert.js'),
    `module.exports = { id: 'wrong-heading', specId: 'login', title: 'an assertion that fails',
  async run(page, h) { await h.expectText(page.locator('h2'), 'Not this heading'); } };\n`,
  );
  fs.writeFileSync(
    path.join(dir, 'c-timeout.js'),
    `module.exports = { id: 'missing-element', specId: 'navigation', title: 'clicks an element that does not exist',
  async run(page) { await page.click('#no-such-element'); } };\n`,
  );
}

test('flags: --out is required and may not point into web-test-agent/reports; selections are checked', () => {
  assert.throws(() => parseArgs([]), /--out/);
  assert.throws(() => parseArgs(['--out', path.join(__dirname, '..', '..', '..', 'web-test-agent', 'reports', 'x')]), /must not be inside/);
  assert.equal(parseArgs(['--out', os.tmpdir(), '--repeat', '2']).repeat, 2);
  assert.throws(() => parseArgs(['--out', os.tmpdir(), '--repeat', '0']), /--repeat/);
  assert.equal(pick('none', h.SEEDED_DEFECTS, 'defect').length, 0);
  assert.equal(pick('all', h.SEEDED_DEFECTS, 'defect').length, h.SEEDED_DEFECTS.length);
  assert.throws(() => pick('nope', h.SEEDED_DEFECTS, 'defect'), /unknown defect/);
});

test('spec modules are validated', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-bad-'));
  try {
    fs.writeFileSync(path.join(dir, 'x.js'), 'module.exports = { id: "x" };');
    assert.throws(() => loadSpecs(dir), /title|specId|run/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('matrix run: 2 defects, 2 mutations, repeat 2, timeout -> harness-shaped records and reports', { timeout: 600_000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-run-'));
  const specs = path.join(root, 'specs');
  const out = path.join(root, 'out');
  sampleSpecs(specs);
  try {
    const r = await main(['--specs', specs, '--defects', D.join(','), '--mutations', M.join(','), '--repeat', '2', '--timeout', '800', '--out', out], { log: () => {}, harness: h });
    // 3 specs x (clean + 2 defects) x 2 repeats; 3 specs x 2 mutations x 2 repeats
    assert.equal(r.defectRecords.length, 18);
    assert.equal(r.mutationRecords.length, 12);
    const clean = (id) => r.defectRecords.filter((x) => x.scenarioId === id && x.defectId === null);
    assert.deepEqual(clean('login-ok').map((x) => x.verdict), ['PASS', 'PASS']);
    assert.deepEqual(clean('wrong-heading').map((x) => `${x.verdict}/${x.failureKind}`), ['FAIL/assertion', 'FAIL/assertion']);
    assert.deepEqual(clean('missing-element').map((x) => `${x.verdict}/${x.failureKind}`), ['FAIL/step', 'FAIL/step']);
    assert.ok(clean('missing-element').every((x) => x.durationMs < 10_000), 'the action timeout applies');
    assert.equal(r.cleanFailures, 4);
    // same record keys as the harness (src/defects/defect-metrics.ts DefectRunRecord)
    assert.deepEqual(Object.keys(r.defectRecords[0]).sort(), ['configuration', 'defectId', 'durationMs', 'failureKind', 'healingAttempted', 'llmCalls', 'llmErrors', 'repeat', 'scenarioId', 'verdict']);
    assert.deepEqual(Object.keys(r.mutationRecords[0]).sort(), ['configuration', 'durationMs', 'failureKind', 'healingAttempted', 'healingStatus', 'healingStrategy', 'llmCalls', 'llmErrors', 'mutationId', 'repeat', 'scenarioId', 'verdict']);
    assert.ok(r.defectRecords.every((x) => x.configuration === 'baseline' && x.llmCalls === 0 && x.healingAttempted === false));
    // reports written by the harness's own writers
    const dj = JSON.parse(fs.readFileSync(r.written.defects.jsonPath, 'utf-8'));
    assert.deepEqual(Object.keys(dj).sort(), ['catalog', 'generatedAt', 'llmModel', 'metrics', 'records', 'repeat', 'scenarioIds', 'scenariosPath']);
    assert.deepEqual(dj.catalog.map((c) => c.id), D);
    assert.equal(dj.metrics[0].configuration, 'baseline');
    assert.equal(dj.metrics[0].totalDefects, 2);
    assert.ok(fs.existsSync(r.written.mutations.jsonPath));
    // per-run error text kept beside the matrices
    const lines = fs.readFileSync(path.join(out, 'runs.jsonl'), 'utf-8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(lines.length, 30);
    assert.ok(lines.some((l) => /no-such-element|Timeout/i.test(l.error ?? '')));
    // the stub scenarios load in the rq3 analyzer's flat layout
    const { loadFlatSet } = require(path.join(__dirname, '..', '..', '..', 'web-test-agent', 'src', 'rq3', 'analyze-load'));
    const set = loadFlatSet(path.join(out, 'scenarios'));
    assert.equal(set.units.flatMap((u) => u.scenarios).length, 3);
    // the browser helper's screenshot folder stays inside --out, never <cwd>/reports
    assert.ok(fs.existsSync(path.join(out, 'screenshots')));
    assert.equal(fs.existsSync(path.join(process.cwd(), 'reports', 'screenshots')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('--clean-only (writer mode): nothing injected, no matrices, neutral output', { timeout: 120_000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-clean-'));
  const out = path.join(root, 'out');
  sampleSpecs(path.join(root, 'specs'));
  const lines = [];
  const spy = { ...h, ExperimentRunner: class extends h.ExperimentRunner { async applyDefect() { throw new Error('nothing may be injected in clean-only mode'); } } };
  try {
    const r = await main(['--clean-only', '--specs', path.join(root, 'specs'), '--repeat', '1', '--timeout', '800', '--out', out], { log: (s) => lines.push(s), harness: spy });
    assert.deepEqual(r.results.map((x) => `${x.id}:${x.verdict}`), ['login-ok:PASS', 'wrong-heading:FAIL', 'missing-element:FAIL']);
    assert.deepEqual(fs.readdirSync(out).sort(), ['clean-check.json', 'screenshots']);
    assert.doesNotMatch(lines.join('\n'), /defect|mutation|seeded|bug|heal|ddr/i);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a defect or mutation the page rejects is an error, never "not detected"', { timeout: 120_000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-rej-'));
  sampleSpecs(path.join(root, 'specs'));
  const fake = { ...h, SEEDED_DEFECTS: [{ id: 'no_such_defect' }] };
  try {
    await assert.rejects(main(['--specs', path.join(root, 'specs'), '--defects', 'no_such_defect', '--repeat', '1', '--out', path.join(root, 'out')], { log: () => {}, harness: fake }), /rejected seeded defect/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

/** One spec per way of opening the page again; each then checks that the injected defect / mutation is still there */
function reopenSpecs(dir) {
  const login = `await page.fill('#email', 'admin@example.com'); await page.fill('#password', 'password123'); await page.press('#password', 'Enter'); await h.expectUrlContains(page, '#dashboard');`;
  const ways = {
    'no-reopen': '',
    'goto-blank': `await page.goto('about:blank'); await page.goto(h.startUrl);`,
    'goto-twice': `for (let i = 0; i < 3; i++) { await page.goto('about:blank'); await page.goto(h.startUrl); }`,
    reload: 'await page.reload();',
    'hash-only': `await page.goto(h.startUrl + '#login');`,
  };
  fs.mkdirSync(dir, { recursive: true });
  for (const [id, open] of Object.entries(ways)) {
    fs.writeFileSync(path.join(dir, `${id}.js`), `module.exports = { id: '${id}', specId: 'login', title: '${id}', async run(page, h) { ${open} ${login} } };\n`);
  }
}

test('a spec that opens the page again still meets the defect / mutation; the clean app stays clean', { timeout: 300_000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-reopen-'));
  reopenSpecs(path.join(root, 'specs'));
  try {
    const r = await main(['--specs', path.join(root, 'specs'), '--defects', 'enter_key_ignored', '--mutations', 'email_id_renamed', '--repeat', '1', '--timeout', '800', '--out', path.join(root, 'out')], { log: () => {}, harness: h });
    assert.equal(r.defectRecords.length, 10);
    assert.ok(r.defectRecords.filter((x) => x.defectId === null).every((x) => x.verdict === 'PASS'), 'clean runs pass');
    assert.deepEqual(r.defectRecords.filter((x) => x.defectId && x.verdict !== 'FAIL'), [], 'every way of reopening keeps the defect');
    assert.deepEqual(r.mutationRecords.filter((x) => x.verdict !== 'FAIL'), [], 'every way of reopening keeps the mutation');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a page load that missed the injection is an error, never "not detected"', { timeout: 120_000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-miss-'));
  const specs = path.join(root, 'specs');
  fs.mkdirSync(specs);
  fs.writeFileSync(path.join(specs, 'x.js'), `module.exports = { id: 'self-reload', specId: 'login', title: 'reload from inside the page',
  async run(page) { await Promise.all([page.waitForEvent('load'), page.evaluate(() => { setTimeout(() => location.reload(), 0); })]); } };\n`);
  try {
    await assert.rejects(main(['--specs', specs, '--defects', 'enter_key_ignored', '--repeat', '1', '--out', path.join(root, 'out')], { log: () => {}, harness: h }), /did not get it/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('source scan: the runner imports the harness injection code instead of copying it', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'run-baseline.js'), 'utf-8');
  assert.match(src, /runner\.applyMutation\(page, 'reset'/);
  assert.match(src, /runner\.applyDefect\(page, defect\)/);
  assert.doesNotMatch(src, /window\.applyDefect|window\.applyMutation/, 'no copy of the page-side injection calls');
  assert.doesNotMatch(src, /@playwright\/test|generativeai|GEMINI/i);
});
