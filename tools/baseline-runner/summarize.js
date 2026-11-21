#!/usr/bin/env node
'use strict';
// ============================================================
// tools/baseline-runner/summarize.js – summary of the hand-written baseline matrices (plan addendum v1.4, section 4).
//
//   node tools/baseline-runner/summarize.js [--defects <defect-matrix.json>] [--mutations <mutation-matrix.json>] --out <file.json>
//
// Defects (from the harness metrics in the defect matrix, plan v1.3 lines 126-130 applied per module):
//   per defect {defectId, detected, killedBy[], flakySpecs[]}; invalidSpecs[] = modules that FAIL on the clean build.
// Mutations (from records[]; validity comes from the clean runs of the defect matrix when given):
//   per mutation {mutationId, expectation, anySpecFailed, failedSpecs[{id, fails, repeats, failureKinds}], flakySpecs[...]}
//   anySpecFailed = at least one VALID module FAILS in ALL repeats; mixed outcomes are listed as flaky.
// Totals: DDR = detected / total defects, valid modules / total, broken mutations out of the breaking ones,
// controls with a FAIL. Writes JSON to --out and prints one summary line. Never writes into reports/.
// ============================================================

const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..');

function parseArgs(argv) {
  const a = { defects: null, mutations: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => {
      if (i + 1 >= argv.length) throw new Error(`missing value for ${k}`);
      return argv[++i];
    };
    if (k === '--defects') a.defects = path.resolve(v());
    else if (k === '--mutations') a.mutations = path.resolve(v());
    else if (k === '--out') a.out = path.resolve(v());
    else throw new Error(`unknown option ${k}`);
  }
  if (!a.out) throw new Error('--out <file.json> is required');
  if (!a.defects && !a.mutations) throw new Error('give --defects and/or --mutations');
  for (const reports of [path.join(REPO, 'web-test-agent', 'reports'), path.join(REPO, 'reports')]) {
    const rel = path.relative(reports, a.out);
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('--out must not be inside a reports/ folder');
  }
  return a;
}

const baselineMetrics = (matrix) => {
  const m = (matrix.metrics ?? []).find((x) => x.configuration === 'baseline') ?? (matrix.metrics ?? [])[0];
  if (!m) throw new Error('the defect matrix has no metrics');
  return m;
};

function summarizeDefects(matrix) {
  const m = baselineMetrics(matrix);
  const invalidSpecs = m.scenarios.filter((s) => !s.valid).map((s) => ({ id: s.scenarioId, cleanPasses: s.cleanPasses, cleanRuns: s.cleanRuns }));
  const defects = m.defects.map((d) => ({
    defectId: d.defectId,
    detected: d.detected,
    killedBy: d.killedBy,
    // matrix[defectId][scenarioId] (src/defects/defect-metrics.ts)
    flakySpecs: Object.entries(m.matrix?.[d.defectId] ?? {}).filter(([, cell]) => cell === 'flaky').map(([s]) => s),
  }));
  return {
    defects,
    invalidSpecs,
    totals: {
      detected: m.detectedDefects,
      totalDefects: m.totalDefects,
      DDR: m.totalDefects ? m.detectedDefects / m.totalDefects : null,
      validSpecs: m.validScenarios,
      totalSpecs: m.totalScenarios,
    },
    validIds: new Set(m.scenarios.filter((s) => s.valid).map((s) => s.scenarioId)),
  };
}

function summarizeMutations(matrix, validIds) {
  const expectation = new Map((matrix.catalog ?? []).map((c) => [c.id, c.expectation]));
  const byMut = new Map();
  for (const r of matrix.records ?? []) {
    if (r.configuration && r.configuration !== 'baseline') continue;
    const spec = r.scenarioId ?? '(unknown)';
    if (!byMut.has(r.mutationId)) byMut.set(r.mutationId, new Map());
    const cell = byMut.get(r.mutationId).get(spec) ?? { id: spec, fails: 0, repeats: 0, failureKinds: [] };
    cell.repeats++;
    if (r.verdict !== 'PASS') {
      cell.fails++;
      if (r.failureKind && !cell.failureKinds.includes(r.failureKind)) cell.failureKinds.push(r.failureKind);
    }
    byMut.get(r.mutationId).set(spec, cell);
  }
  const ids = [...new Set([...(matrix.catalog ?? []).map((c) => c.id), ...byMut.keys()])];
  const mutations = ids.map((id) => {
    const cells = [...(byMut.get(id) ?? new Map()).values()];
    const valid = (c) => (validIds ? validIds.has(c.id) : true);
    const failedSpecs = cells.filter((c) => valid(c) && c.repeats > 0 && c.fails === c.repeats);
    const flakySpecs = cells.filter((c) => valid(c) && c.fails > 0 && c.fails < c.repeats);
    return {
      mutationId: id,
      expectation: expectation.get(id) ?? null,
      anySpecFailed: failedSpecs.length > 0,
      failedSpecs,
      flakySpecs,
      anyFail: cells.some((c) => valid(c) && c.fails > 0),
      ignoredInvalidSpecs: cells.filter((c) => !valid(c) && c.fails > 0).map((c) => c.id),
    };
  });
  const breaking = mutations.filter((m) => m.expectation !== 'control');
  const controls = mutations.filter((m) => m.expectation === 'control');
  return {
    mutations: mutations.map(({ anyFail, ...m }) => m),
    totals: {
      brokenMutations: breaking.filter((m) => m.anySpecFailed).length,
      breakingMutations: breaking.length,
      flakyOnlyMutations: breaking.filter((m) => !m.anySpecFailed && m.flakySpecs.length).length,
      controls: controls.length,
      controlsWithFail: controls.filter((m) => m.anyFail).length,
      validity: validIds ? 'from the clean runs of the defect matrix' : 'unknown (no --defects given): every module counted as valid',
    },
  };
}

function summarize({ defects, mutations }) {
  const out = { generatedAt: new Date().toISOString(), sources: {}, totals: {} };
  let validIds = null;
  if (defects) {
    const s = summarizeDefects(defects.json);
    out.sources.defects = defects.file;
    out.defects = s.defects;
    out.invalidSpecs = s.invalidSpecs;
    Object.assign(out.totals, s.totals);
    validIds = s.validIds;
  }
  if (mutations) {
    const s = summarizeMutations(mutations.json, validIds);
    out.sources.mutations = mutations.file;
    out.mutations = s.mutations;
    Object.assign(out.totals, s.totals);
  }
  return out;
}

function summaryLine(o) {
  const t = o.totals;
  const parts = [];
  if (t.totalDefects !== undefined) parts.push(`DDR ${t.detected}/${t.totalDefects}`, `valid specs ${t.validSpecs}/${t.totalSpecs}`);
  if (t.breakingMutations !== undefined) parts.push(`broken mutations ${t.brokenMutations}/${t.breakingMutations}`, `flaky-only ${t.flakyOnlyMutations}`, `controls with a FAIL ${t.controlsWithFail}/${t.controls}`);
  return `baseline summary: ${parts.join(', ')}`;
}

function main(argv, log = (s) => console.log(s)) {
  const a = parseArgs(argv);
  const read = (f) => (f ? { file: f, json: JSON.parse(fs.readFileSync(f, 'utf-8')) } : null);
  const o = summarize({ defects: read(a.defects), mutations: read(a.mutations) });
  fs.mkdirSync(path.dirname(a.out), { recursive: true });
  fs.writeFileSync(a.out, JSON.stringify(o, null, 2) + '\n');
  log(summaryLine(o));
  return o;
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`summarize: ${err.message}`);
    process.exit(2);
  }
}

module.exports = { main, summarize, summaryLine, parseArgs };
