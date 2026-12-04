#!/usr/bin/env node
'use strict';
/*
 * Independent recomputation for the second review (R1).
 *
 * Written from the registered documents only:
 *   - docs/rq3-analysis-plan.md v1.3, section 2 (lines 124-130) and section 3 (DDR_union, DDR_per_generation),
 *     section 7 (invalid_* runs are excluded; a generation is analysed only with all 5 specs; A5);
 *   - docs/rq3-analysis-plan-v1.4-addendum.md section 4 (DDR_baseline, RQ4 interventions, maintenance time).
 * It does NOT import or copy tools/analysis/make-results.js.
 * Read-only: it never writes to data/, reports/, experiments/ or baseline-kit/.
 *
 * Usage: node scratch/review/recompute.js [--root <web-test-agent dir>] [--json]
 */
const fs = require('fs');
const path = require('path');

const NO_DATA = 'no data yet';
const REQUIRED_REPEATS = 3; // plan v1.3 section 2: --repeat 3
const SPECS_PER_SET = 5; // plan v1.3 section 7
const TOTAL_DEFECTS = 25;

// ---------------------------------------------------------------- kill rule (plan v1.3 lines 124-130)

/** verdicts of one scenario on the clean build -> valid only if exactly `repeats` runs and all PASS */
function scenarioValid(cleanVerdicts, repeats) {
  if (!cleanVerdicts.length) return false;
  return cleanVerdicts.length === repeats && cleanVerdicts.every((v) => v === 'PASS');
}

/** verdicts of one (valid) scenario under one defect -> 'killed' | 'survived' | 'flaky' | 'llm_error' | 'missing' */
function cellOutcome(runs, repeats) {
  if (!runs.length) return 'missing';
  if (runs.some((r) => (r.llmErrors || 0) > 0)) return 'llm_error';
  const fails = runs.filter((r) => r.verdict !== 'PASS').length;
  if (runs.length === repeats && fails === repeats) return 'killed';
  if (fails === 0) return 'survived';
  return 'flaky';
}

/**
 * Defect matrix -> { scenarios, valid, detected:Set, flakyCells, repeats }.
 * `scenarioFilter(id)` restricts the scenarios (used for DDR_per_generation).
 */
function analyzeDefects(matrix, scenarioFilter = () => true) {
  const repeats = Number(matrix.repeat);
  const byScenario = new Map();
  for (const r of matrix.records) {
    if (!scenarioFilter(r.scenarioId)) continue;
    if (!byScenario.has(r.scenarioId)) byScenario.set(r.scenarioId, { clean: [], defects: new Map() });
    const s = byScenario.get(r.scenarioId);
    if (r.defectId === null || r.defectId === undefined) s.clean.push(r.verdict);
    else {
      if (!s.defects.has(r.defectId)) s.defects.set(r.defectId, []);
      s.defects.get(r.defectId).push(r);
    }
  }
  const detected = new Set();
  let valid = 0;
  let flakyCells = 0;
  for (const s of byScenario.values()) {
    if (!scenarioValid(s.clean, repeats)) continue;
    valid++;
    for (const [d, runs] of s.defects) {
      const o = cellOutcome(runs, repeats);
      if (o === 'killed') detected.add(d);
      if (o === 'flaky') flakyCells++;
    }
  }
  return { scenarios: byScenario.size, valid, detected, flakyCells, repeats };
}

function ddr(detectedCount) {
  return `${detectedCount}/${TOTAL_DEFECTS}`;
}

// ---------------------------------------------------------------- generations and A5

/** _runs.jsonl text -> latest record per (specId, repeat) */
function latestUnits(jsonlText) {
  const units = new Map();
  for (const line of jsonlText.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    const key = `${r.specId}|r${r.repeat}`;
    const prev = units.get(key);
    if (!prev || String(r.at) >= String(prev.at)) units.set(key, r);
  }
  return units;
}

/** plan section 7: completed and generation_error are results; invalid_* are not (rerun) */
function unitCounts(status) {
  return status === 'completed' || status === 'generation_error';
}

/** generations r with all SPECS_PER_SET specs counted (A5) */
function completeGenerations(units, specIds) {
  const out = [];
  for (let r = 1; r <= REQUIRED_REPEATS; r++) {
    const ok = specIds.length === SPECS_PER_SET && specIds.every((id) => {
      const u = units.get(`${id}|r${r}`);
      return u && unitCounts(u.status);
    });
    if (ok) out.push(r);
  }
  return out;
}

/**
 * DDR_union and DDR_per_generation for one generated set.
 * scenarioGeneration(id) -> r (from the folder r<r>) or null.
 */
function generatedSetDdr(matrix, scenarioGeneration, completeGens) {
  if (!matrix) return { union: NO_DATA, perGeneration: NO_DATA };
  if (!completeGens.length) return { union: NO_DATA, perGeneration: NO_DATA, note: 'no complete generation (A5)' };
  const inComplete = (id) => completeGens.includes(scenarioGeneration(id));
  const union = analyzeDefects(matrix, inComplete).detected.size;
  const per = completeGens.map((r) => analyzeDefects(matrix, (id) => scenarioGeneration(id) === r).detected.size);
  const mean = per.reduce((a, b) => a + b, 0) / per.length;
  return {
    union: ddr(union),
    perGeneration: { values: per, mean, min: Math.min(...per), max: Math.max(...per) },
  };
}

// ---------------------------------------------------------------- RQ2

/** breaking = catalog breakage other than 'none' (the two controls) */
function rq2(matrix) {
  const breaking = new Set(matrix.catalog.filter((m) => m.breakage !== 'none').map((m) => m.id));
  const controls = new Set(matrix.catalog.filter((m) => m.breakage === 'none').map((m) => m.id));
  const configs = [...new Set(matrix.records.map((r) => r.configuration))];
  const out = {};
  for (const c of configs) {
    const recs = matrix.records.filter((r) => r.configuration === c);
    const repeats = [...new Set(recs.map((r) => r.repeat))].sort((a, b) => a - b);
    const healedPerRepeat = repeats.map(
      (rep) => recs.filter((r) => r.repeat === rep && breaking.has(r.mutationId) && r.verdict === 'PASS').length,
    );
    const stable = [...breaking].filter((id) => repeats.every((rep) => recs.some((r) => r.repeat === rep && r.mutationId === id && r.verdict === 'PASS'))).length;
    const ctl = recs.filter((r) => controls.has(r.mutationId));
    out[c] = {
      records: recs.length,
      repeats: repeats.length,
      healedPerRepeat,
      stable: `${stable}/${breaking.size}`,
      controls: `${ctl.filter((r) => r.verdict === 'PASS').length}/${ctl.length}`,
      healedSet: [...breaking].filter((id) => repeats.every((rep) => recs.some((r) => r.repeat === rep && r.mutationId === id && r.verdict === 'PASS'))),
      breaking: breaking.size,
    };
  }
  return out;
}

// ---------------------------------------------------------------- RQ4

/** baseline interventions: mutations that make at least one valid module FAIL in all repeats */
function baselineInterventions(mutationMatrix, validModules, repeats) {
  if (!mutationMatrix) return NO_DATA;
  const breaking = mutationMatrix.catalog.filter((m) => m.breakage !== 'none').map((m) => m.id);
  let n = 0;
  for (const id of breaking) {
    const recs = mutationMatrix.records.filter((r) => r.mutationId === id && validModules.has(r.scenarioId));
    const byModule = new Map();
    for (const r of recs) {
      if (!byModule.has(r.scenarioId)) byModule.set(r.scenarioId, []);
      byModule.get(r.scenarioId).push(r.verdict);
    }
    if ([...byModule.values()].some((v) => v.length === repeats && v.every((x) => x !== 'PASS'))) n++;
  }
  return `${n}/${breaking.length}`;
}

/** minimal CSV (quotes, doubled quotes) */
function csvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

/** maintenance-log.csv -> total minutes of rows still valid; a "VOID:" row cancels the latest earlier row of the same mutation */
function maintenanceMinutes(csvText) {
  if (csvText === null || csvText === undefined) return NO_DATA;
  const rows = csvRows(csvText);
  if (rows.length < 2) return NO_DATA;
  const head = rows[0];
  const col = (n) => head.indexOf(n);
  const kept = [];
  for (const r of rows.slice(1)) {
    const notes = r[col('notes')] || '';
    if (notes.startsWith('VOID:')) {
      for (let i = kept.length - 1; i >= 0; i--) if (kept[i].id === r[col('mutation_id')]) { kept.splice(i, 1); break; }
    } else kept.push({ id: r[col('mutation_id')], minutes: Number(r[col('minutes')]) });
  }
  if (!kept.length) return NO_DATA;
  return { rows: kept.length, minutes: kept.reduce((a, b) => a + b.minutes, 0), mutations: new Set(kept.map((k) => k.id)).size };
}

// ---------------------------------------------------------------- real data

function readJson(f) {
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

function listMatrices(dir, prefix) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listMatrices(p, prefix));
    else if (e.name.startsWith(prefix) && e.name.endsWith('.json')) out.push(p);
  }
  return out.sort();
}

function recomputeReal(root) {
  const rel = (p) => path.relative(root, p).split(path.sep).join('/');
  const result = { rq1: {}, rq2: {}, controls: {}, rq3: {}, rq4: {} };

  // RQ1: units per spec set from _runs.jsonl
  const genRoot = path.join(root, 'experiments', 'generated-rq3-v1.3');
  for (const set of ['demo-site-v1', 'demo-site-vague-v1']) {
    const f = path.join(genRoot, set, '_runs.jsonl');
    if (!fs.existsSync(f)) { result.rq1[set] = { units: NO_DATA, scenarios: NO_DATA, completeGenerations: NO_DATA }; continue; }
    const units = latestUnits(fs.readFileSync(f, 'utf8'));
    const counted = [...units.values()].filter((u) => unitCounts(u.status));
    const statuses = {};
    for (const u of units.values()) if (!unitCounts(u.status)) statuses[u.status] = (statuses[u.status] || 0) + 1;
    const acc = counted.reduce((a, u) => a + (u.accepted || 0), 0);
    const gen = counted.reduce((a, u) => a + (u.generated || 0), 0);
    const specDir = path.join(root, 'experiments', 'specs', set === 'demo-site-v1' ? 'demo-site' : 'demo-site-vague');
    const specIds = fs.existsSync(specDir) ? fs.readdirSync(specDir).filter((n) => n.endsWith('.json')).map((n) => n.replace(/\.json$/, '')) : [];
    result.rq1[set] = {
      units: `${counted.length}/${SPECS_PER_SET * REQUIRED_REPEATS}`,
      scenarios: `${acc}/${gen}`,
      otherStatuses: statuses,
      completeGenerations: completeGenerations(units, specIds),
      specIds,
    };
  }

  // RQ2: official matrices
  for (const f of listMatrices(path.join(root, 'reports', 'mutations'), 'mutation-matrix-').filter((p) => !p.includes('_diagnostic-invalid'))) {
    result.rq2[rel(f)] = rq2(readJson(f));
  }

  // controls: reports/mutations (excluding _diagnostic-invalid) + reports/sensitivity*
  const ctlFiles = [
    ...listMatrices(path.join(root, 'reports', 'mutations'), 'mutation-matrix-').filter((p) => !p.includes('_diagnostic-invalid')),
    ...fs.readdirSync(path.join(root, 'reports')).filter((n) => n.startsWith('sensitivity')).flatMap((n) => listMatrices(path.join(root, 'reports', n), 'mutation-matrix-')),
  ];
  const diag = listMatrices(path.join(root, 'reports', 'mutations', '_diagnostic-invalid'), 'mutation-matrix-');
  const countCtl = (files) => {
    let total = 0;
    let pass = 0;
    for (const f of files) {
      const m = readJson(f);
      const ctl = new Set(m.catalog.filter((c) => c.breakage === 'none').map((c) => c.id));
      for (const r of m.records) if (ctl.has(r.mutationId)) { total++; if (r.verdict === 'PASS') pass++; }
    }
    return { files: files.length, total, pass };
  };
  result.controls = { counted: countCtl(ctlFiles), diagnosticInvalidExcluded: countCtl(diag) };

  // RQ3: recorded defect matrices
  for (const f of listMatrices(path.join(root, 'reports', 'defects'), 'defect-matrix-')) {
    const m = readJson(f);
    const a = analyzeDefects(m);
    result.rq3[rel(f)] = {
      scenariosPath: m.scenariosPath,
      repeats: a.repeats,
      scenarios: a.scenarios,
      valid: `${a.valid}/${a.scenarios}`,
      detected: ddr(a.detected.size),
      flakyCells: a.flakyCells,
      planConformant: a.repeats === REQUIRED_REPEATS,
      selfReported: { detected: m.metrics?.[0]?.detectedDefects, valid: m.metrics?.[0]?.validScenarios },
    };
  }
  // generated sets: a defect matrix over generated-rq3-v1.3/<set> does not exist unless a matrix points there
  for (const set of ['demo-site-v1', 'demo-site-vague-v1']) {
    const mFile = Object.keys(result.rq3).find((k) => String(result.rq3[k].scenariosPath).replace(/\\/g, '/').includes(`generated-rq3-v1.3/${set}`));
    result.rq3[`generated:${set}`] = mFile ? 'matrix found: compute by hand' : { union: NO_DATA, perGeneration: NO_DATA };
  }
  const baseSpecs = path.join(root, '..', 'baseline-kit', 'specs');
  const modules = fs.existsSync(baseSpecs) ? fs.readdirSync(baseSpecs).filter((n) => n.endsWith('.js') && n !== 'example.js') : [];
  result.rq3.baseline = { modules: modules.length, ddrBaseline: NO_DATA };

  // RQ4: agent = heuristic+LLM full-agent; baseline interventions need a baseline mutation matrix
  const llm = Object.entries(result.rq2).find(([f]) => f.includes('2026-10-29T07-20-04-866Z'));
  if (llm) {
    const fa = llm[1]['full-agent'];
    const healed = new Set(fa.healedSet);
    const m = readJson(path.join(root, llm[0]));
    const breakingIds = m.catalog.filter((c) => c.breakage !== 'none').map((c) => c.id);
    const unresolved = breakingIds.filter((id) => !healed.has(id));
    result.rq4.agent = { file: llm[0], repeats: fa.repeats, unresolved: `${unresolved.length}/${breakingIds.length}`, ids: unresolved };
  }
  const logFile = path.join(root, '..', 'baseline-kit', 'maintenance-log.csv');
  result.rq4.baselineInterventions = baselineInterventions(null);
  result.rq4.maintenanceMinutes = maintenanceMinutes(fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : null);
  return result;
}

module.exports = {
  NO_DATA, scenarioValid, cellOutcome, analyzeDefects, latestUnits, completeGenerations, generatedSetDdr,
  rq2, baselineInterventions, maintenanceMinutes, recomputeReal,
};

if (require.main === module) {
  const i = process.argv.indexOf('--root');
  const root = i > 0 ? path.resolve(process.argv[i + 1]) : path.resolve(__dirname, '..', '..');
  const r = recomputeReal(root);
  console.log(JSON.stringify(r, (k, v) => (v instanceof Set ? [...v] : v), 2));
}
