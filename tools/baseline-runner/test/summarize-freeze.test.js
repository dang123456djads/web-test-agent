'use strict';
// Tests of summarize.js and freeze.js with fixtures (no browser, no network, no LLM).
//   node --test tools/baseline-runner/test/summarize-freeze.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { loadHarness } = require('../run-baseline');
const { main: summarizeMain, parseArgs: summarizeArgs } = require('../summarize');
const { freeze, frozenSpecIds } = require('../freeze');
const { parsePlanHashes, sha256Lf } = require('../../orchestrator/lib/frozen');

const h = loadHarness();
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));

// ─── summarize ───────────────────────────────────────────────

/** A realistic defect + mutation matrix pair built with the harness's own metric code */
function fixtureMatrices(dir) {
  const [d1, d2, d3] = h.SEEDED_DEFECTS.slice(0, 3);
  const breaking = h.UI_MUTATIONS.filter((m) => m.expectation !== 'control').slice(0, 2);
  const control = h.UI_MUTATIONS.find((m) => m.expectation === 'control');
  const rec = (scenarioId, defectId, repeat, verdict, failureKind = verdict === 'PASS' ? null : 'assertion') => ({ scenarioId, defectId, configuration: 'baseline', repeat, verdict, failureKind, healingAttempted: false, durationMs: 1, llmCalls: 0, llmErrors: 0 });
  const records = [];
  for (const r of [1, 2, 3]) {
    records.push(rec('A', null, r, 'PASS'), rec('B', null, r, r === 2 ? 'FAIL' : 'PASS')); // B is invalid (clean FAIL once)
    records.push(rec('A', d1.id, r, 'FAIL', 'step'), rec('B', d1.id, r, 'FAIL')); // A kills d1
    records.push(rec('A', d2.id, r, r === 3 ? 'PASS' : 'FAIL'), rec('B', d2.id, r, 'FAIL')); // A flaky on d2; B invalid
    records.push(rec('A', d3.id, r, 'PASS'), rec('B', d3.id, r, 'PASS'));
  }
  const defects = [d1, d2, d3];
  const metrics = [h.computeDefectMetrics(records, defects, ['A', 'B'], 'baseline')];
  const dm = path.join(dir, 'defect-matrix.json');
  fs.writeFileSync(dm, JSON.stringify({ generatedAt: 'x', scenariosPath: 'x', repeat: 3, llmModel: null, catalog: defects, scenarioIds: ['A', 'B'], records, metrics }));

  const mrec = (mutationId, scenarioId, repeat, verdict) => ({ mutationId, scenarioId, configuration: 'baseline', repeat, verdict, failureKind: verdict === 'PASS' ? null : 'step', healingAttempted: false, healingStatus: null, healingStrategy: null, durationMs: 1, llmCalls: 0, llmErrors: 0 });
  const mrecords = [];
  for (const r of [1, 2, 3]) {
    mrecords.push(mrec(breaking[0].id, 'A', r, 'FAIL'), mrec(breaking[0].id, 'B', r, 'PASS')); // broken by valid A
    mrecords.push(mrec(breaking[1].id, 'A', r, r === 1 ? 'FAIL' : 'PASS'), mrec(breaking[1].id, 'B', r, 'FAIL')); // only flaky (B invalid)
    mrecords.push(mrec(control.id, 'A', r, r === 2 ? 'FAIL' : 'PASS'), mrec(control.id, 'B', r, 'PASS')); // a control with a FAIL
  }
  const cat = [...breaking, control];
  const mm = path.join(dir, 'mutation-matrix.json');
  fs.writeFileSync(mm, JSON.stringify({ generatedAt: 'x', scenariosPath: 'x', repeat: 3, llmModel: null, catalog: cat, records: mrecords, metrics: [h.computeMutationMetrics(mrecords, cat, 'baseline')] }));
  return { dm, mm, d1, d2, d3, breaking, control };
}

test('summarize: per defect detected / killedBy / flaky, invalid specs, DDR', () => {
  const dir = tmp('bl-sum-');
  try {
    const f = fixtureMatrices(dir);
    const lines = [];
    const o = summarizeMain(['--defects', f.dm, '--mutations', f.mm, '--out', path.join(dir, 's.json')], (s) => lines.push(s));
    const byId = Object.fromEntries(o.defects.map((d) => [d.defectId, d]));
    assert.deepEqual(byId[f.d1.id], { defectId: f.d1.id, detected: true, killedBy: ['A'], flakySpecs: [] });
    assert.equal(byId[f.d2.id].detected, false);
    assert.deepEqual(byId[f.d2.id].flakySpecs, ['A']);
    assert.equal(byId[f.d3.id].detected, false);
    assert.deepEqual(o.invalidSpecs, [{ id: 'B', cleanPasses: 2, cleanRuns: 3 }]);
    assert.equal(o.totals.detected, 1);
    assert.equal(o.totals.totalDefects, 3);
    assert.equal(o.totals.DDR, 1 / 3);
    assert.equal(o.totals.validSpecs, 1);
    assert.equal(o.totals.totalSpecs, 2);
    // mutations: only VALID modules count; all-3-repeats FAIL = broken; mixed = flaky
    const m = Object.fromEntries(o.mutations.map((x) => [x.mutationId, x]));
    assert.equal(m[f.breaking[0].id].anySpecFailed, true);
    assert.deepEqual(m[f.breaking[0].id].failedSpecs, [{ id: 'A', fails: 3, repeats: 3, failureKinds: ['step'] }]);
    assert.equal(m[f.breaking[1].id].anySpecFailed, false, 'B fails 3/3 but is invalid');
    assert.deepEqual(m[f.breaking[1].id].flakySpecs.map((s) => `${s.id} ${s.fails}/${s.repeats}`), ['A 1/3']);
    assert.deepEqual(m[f.breaking[1].id].ignoredInvalidSpecs, ['B']);
    assert.equal(o.totals.brokenMutations, 1);
    assert.equal(o.totals.breakingMutations, 2);
    assert.equal(o.totals.flakyOnlyMutations, 1);
    assert.equal(o.totals.controlsWithFail, 1);
    assert.equal(o.totals.controls, 1);
    assert.equal(lines.length, 1);
    assert.equal(lines[0], 'baseline summary: DDR 1/3, valid specs 1/2, broken mutations 1/2, flaky-only 1, controls with a FAIL 1/1');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 's.json'), 'utf-8')).totals, o.totals);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('summarize: mutations alone count every module as valid and say so; --out may not be in reports/', () => {
  const dir = tmp('bl-sum2-');
  try {
    const f = fixtureMatrices(dir);
    const o = summarizeMain(['--mutations', f.mm, '--out', path.join(dir, 's.json')], () => {});
    assert.match(o.totals.validity, /unknown/);
    assert.equal(o.totals.brokenMutations, 2, 'without validity, B (3/3 FAIL) counts');
    assert.throws(() => summarizeArgs(['--defects', f.dm, '--out', path.join(__dirname, '..', '..', '..', 'web-test-agent', 'reports', 'x.json')]), /reports/);
    assert.throws(() => summarizeArgs(['--out', path.join(dir, 'x.json')]), /--defects and\/or --mutations/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ─── freeze ──────────────────────────────────────────────────

const SPECS = ['counter', 'login', 'logout', 'navigation', 'role-selection'];
const SETS = ['demo-site', 'demo-site-vague'];

function fixtureProject(root) {
  const project = path.join(root, 'web-test-agent');
  fs.mkdirSync(path.join(project, 'docs'), { recursive: true });
  const rows = SETS.flatMap((s) => SPECS.map((p, i) => `| \`experiments/specs/${s}/${p}.json\` | \`${String(i).repeat(64)}\` |`));
  fs.writeFileSync(path.join(project, 'docs', 'rq3-analysis-plan.md'), ['# plan', '', '| File | SHA-256 |', '|---|---|', `| \`src/x.ts\` | \`${'a'.repeat(64)}\` |`, ...rows, ''].join('\n'));
  return project;
}

function writeModules(dir, specIds, { crlfFirst = false } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  specIds.forEach((specId, i) => {
    let text = `module.exports = {\n  id: 'm${i}',\n  specId: '${specId}',\n  title: 'module ${i}',\n  async run(page, h) {},\n};\n`;
    if (crlfFirst && i === 0) text = text.replace(/\n/g, '\r\n');
    fs.writeFileSync(path.join(dir, `m${String(i).padStart(2, '0')}.js`), text);
  });
}

const ALL = SETS.flatMap((s) => SPECS.map((p) => `${s}/${p}`));

test('freeze: 10 modules mapped one-to-one -> copies, LF hashes, a table the plan parser reads; no git', () => {
  const root = tmp('bl-frz-');
  try {
    const project = fixtureProject(root);
    assert.deepEqual(frozenSpecIds(project), [...ALL].sort());
    const specs = path.join(root, 'specs');
    writeModules(specs, ALL, { crlfFirst: true });
    const lines = [];
    const r = freeze({ specs, project }, (s) => lines.push(s));
    assert.equal(r.rows.length, 10);
    const table = fs.readFileSync(path.join(project, 'docs', 'rq3-baseline-freeze-v1.md'), 'utf-8');
    const parsed = parsePlanHashes(table, 'docs/rq3-baseline-freeze-v1.md');
    assert.equal(parsed.size, 10);
    for (const [rel, hash] of parsed) {
      assert.match(rel, /^experiments\/baseline-independent\/m\d\d\.js$/);
      assert.equal(sha256Lf(fs.readFileSync(path.join(project, rel), 'utf-8')), hash);
    }
    // CRLF and LF versions of the same text have the same hash
    const first = fs.readFileSync(path.join(specs, 'm00.js'), 'utf-8');
    assert.ok(first.includes('\r\n'));
    assert.equal(parsed.get('experiments/baseline-independent/m00.js'), sha256Lf(first.replace(/\r\n/g, '\n')));
    assert.ok(lines.some((l) => /git tag rq3-baseline-freeze-v1/.test(l)), 'prints the tag command');
    assert.ok(lines.some((l) => /Nothing was committed or tagged/.test(l)));
    // never overwrites
    assert.throws(() => freeze({ specs, project }, () => {}), /refused/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('freeze refuses: not 10 modules, duplicate / unknown / missing specIds, a module that does not load', () => {
  const cases = [
    [ALL.slice(0, 9), /exactly 10/],
    [[...ALL.slice(0, 9), ALL[0]], /duplicates demo-site\/counter.*missing demo-site-vague\/role-selection/],
    [[...ALL.slice(0, 9), 'demo-site/checkout'], /unknown demo-site\/checkout/],
    [[...ALL.slice(0, 9), 'login'], /unknown login/],
  ];
  for (const [ids, re] of cases) {
    const root = tmp('bl-frzx-');
    try {
      const project = fixtureProject(root);
      writeModules(path.join(root, 'specs'), ids);
      assert.throws(() => freeze({ specs: path.join(root, 'specs'), project }, () => {}), re);
      assert.equal(fs.existsSync(path.join(project, 'experiments')), false, 'nothing copied on refusal');
      assert.equal(fs.existsSync(path.join(project, 'docs', 'rq3-baseline-freeze-v1.md')), false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
  const root = tmp('bl-frzy-');
  try {
    const project = fixtureProject(root);
    writeModules(path.join(root, 'specs'), ALL);
    fs.writeFileSync(path.join(root, 'specs', 'm09.js'), 'module.exports = {');
    assert.throws(() => freeze({ specs: path.join(root, 'specs'), project }, () => {}), SyntaxError);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('freeze refuses a module that touches the page hooks for defects / mutations; page scripts are listed for review', () => {
  const root = tmp('bl-frzh-');
  try {
    const project = fixtureProject(root);
    const specs = path.join(root, 'specs');
    writeModules(specs, ALL);
    fs.writeFileSync(path.join(specs, 'm03.js'), `module.exports = {\n  id: 'm3',\n  specId: '${ALL[3]}',\n  title: 't',\n  async run(page, h) {\n    await page.evaluate(() => window.applyDefect('none'));\n  },\n};\n`);
    assert.throws(() => freeze({ specs, project }, () => {}), /study's own page hooks.*m03\.js:6/);
    assert.equal(fs.existsSync(path.join(project, 'experiments')), false, 'nothing copied on refusal');
    fs.writeFileSync(path.join(specs, 'm03.js'), `module.exports = {\n  id: 'm3',\n  specId: '${ALL[3]}',\n  title: 't',\n  async run(page, h) {\n    await page.goto(h.startUrl + '?defect=none');\n  },\n};\n`);
    assert.throws(() => freeze({ specs, project }, () => {}), /study's own page hooks.*m03\.js:6/);
    // a plain page.evaluate without the hooks is allowed but listed
    fs.writeFileSync(path.join(specs, 'm03.js'), `module.exports = {\n  id: 'm3',\n  specId: '${ALL[3]}',\n  title: 't',\n  async run(page, h) {\n    await page.evaluate(() => document.title);\n  },\n};\n`);
    const lines = [];
    freeze({ specs, project }, (s) => lines.push(s));
    assert.ok(lines.some((l) => /review before tagging: page-script calls at m03\.js:6/.test(l)));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('source scan: summarize and freeze never run git and never write into reports/', () => {
  for (const f of ['summarize.js', 'freeze.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf-8');
    assert.doesNotMatch(src, /child_process|execSync|spawn/, `${f} must not run commands`);
  }
});
