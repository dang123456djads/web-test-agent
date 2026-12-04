#!/usr/bin/env node
'use strict';
// ============================================================
// tools/analysis/make-results.js - build every RQ1-RQ4 results table from RAW files, read-only.
//
//   node tools/analysis/make-results.js [--root <web-test-agent dir>] [--repo <repo root>] [--out <dir>]
//        [--baseline-defects <defect-matrix.json>] [--baseline-mutations <mutation-matrix.json>]
//        [--maintenance-log <csv>] [--strict] [--verify-trace]
//
// Inputs (never written): reports/mutations, reports/sensitivity*, reports/defects,
//   experiments/generated-rq3-v1.3/<specVersion>/_runs.jsonl, experiments/specs/*, baseline-kit/maintenance-log.csv,
//   and (optional) the hand-written baseline matrices written by tools/baseline-runner/run-baseline.js.
// Outputs: <out>/RESULTS.md, rq1.csv .. rq4.csv, checks.csv, TRACE.md (default <root>/docs/results).
// A missing input prints "no data yet" - never 0. No network, no LLM, no dependency outside Node.
// Kill rule (plan v1.3 section 2, lines 124-130): valid = PASS on the clean build in ALL repeats;
//   killed = FAIL in ALL repeats under the defect; mixed = flaky; detected = at least one valid scenario kills it.
// --strict: exit 1 when a reproduction check does not match (the data is never "fixed").
// ============================================================

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const NO_DATA = 'no data yet';

// ─── small helpers ───────────────────────────────────────────

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, ''));
const exists = (p) => fs.existsSync(p);
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const fix = (n, d = 2) => (Number.isInteger(n) ? String(n) : n.toFixed(d));
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : NO_DATA);

function listJson(dir, re) {
  if (!exists(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && re.test(e.name))
    .map((e) => path.join(dir, e.name))
    .sort();
}
function listDirs(dir) {
  if (!exists(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join(dir, e.name))
    .sort();
}
function walkMatrices(dir, re, out = []) {
  if (!exists(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!e.name.startsWith('_')) walkMatrices(p, re, out);
    } else if (re.test(e.name)) out.push(p);
  }
  return out.sort();
}

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const toCsv = (header, rows) => [header.join(','), ...rows.map((r) => header.map((h) => csvCell(r[h])).join(','))].join('\n') + '\n';

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') (row.push(cell), (cell = ''));
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

// ─── claims registry (every number in RESULTS.md carries its sources, used by TRACE.md) ───

class Claims {
  constructor(repo) {
    this.repo = repo;
    this.items = [];
  }
  add(id, label, value, files, producer) {
    this.items.push({ id, label, value: String(value), files: [].concat(files || []), producer: producer || '' });
    return String(value);
  }
}

// ─── RQ2: UI mutation matrices ───────────────────────────────

/** one entry per (matrix file, configuration) */
function analyzeMutationMatrix(file, root) {
  const j = readJson(file);
  const controls = new Set(j.catalog.filter((c) => c.expectation === 'control').map((c) => c.id));
  const breaking = j.catalog.filter((c) => c.expectation !== 'control').map((c) => c.id);
  const llm = Boolean(j.llmModel);
  const configs = [...new Set(j.records.map((r) => r.configuration))];
  return configs.map((cfg) => {
    const recs = j.records.filter((r) => r.configuration === cfg);
    const repeats = [...new Set(recs.map((r) => r.repeat))].sort((a, b) => a - b);
    const perRepeat = repeats.map((rep) => recs.filter((r) => r.repeat === rep && !controls.has(r.mutationId) && r.verdict === 'PASS').length);
    const stable = new Set(
      breaking.filter((m) => {
        const rs = recs.filter((r) => r.mutationId === m);
        return rs.length === repeats.length && rs.every((r) => r.verdict === 'PASS');
      }),
    );
    const ctl = recs.filter((r) => controls.has(r.mutationId));
    const metric = (j.metrics || []).find((m) => m.configuration === cfg);
    return {
      file,
      rel: path.relative(root, file).replace(/\\/g, '/'),
      generatedAt: j.generatedAt,
      configuration: cfg,
      condition: cfg === 'baseline' ? 'baseline' : llm ? 'heuristic+LLM' : 'heuristic',
      llmModel: j.llmModel || null,
      repeats: repeats.length,
      records: recs.length,
      breaking: breaking.length,
      perRepeat,
      mean: perRepeat.reduce((a, b) => a + b, 0) / (perRepeat.length || 1),
      min: Math.min(...perRepeat),
      max: Math.max(...perRepeat),
      stable,
      stableCount: stable.size,
      controlsTotal: ctl.length,
      controlsPass: ctl.filter((r) => r.verdict === 'PASS').length,
      metricRecovered: metric ? metric.recovered : null,
      llmCalls: recs.reduce((a, r) => a + (r.llmCalls || 0), 0),
      breakingIds: breaking,
    };
  });
}

function countControlRecords(files) {
  let total = 0;
  let pass = 0;
  for (const f of files) {
    const j = readJson(f);
    const controls = new Set(j.catalog.filter((c) => c.expectation === 'control').map((c) => c.id));
    for (const r of j.records) {
      if (!controls.has(r.mutationId)) continue;
      total++;
      if (r.verdict === 'PASS') pass++;
    }
  }
  return { total, pass };
}

// ─── RQ3: defect matrices and the kill rule ──────────────────

/**
 * kill rule of plan v1.3 (section 2) over one configuration of a defect matrix (or a hand-written baseline matrix).
 * `repeats` = the matrix's --repeat: valid needs that many clean runs, all PASS; a kill needs that many runs
 * under the defect, all FAIL (a cell with missing runs is incomplete, not a kill). A cell with llmErrors > 0
 * is llm_error and is not counted. Without `repeats` every recorded run must agree (legacy behaviour).
 */
function killRule(records, scenarioIds, catalogIds, filter = () => true, repeats = null) {
  const ids = scenarioIds.filter(filter);
  const recs = records.filter((r) => ids.includes(r.scenarioId));
  const full = (rs) => rs.length > 0 && (repeats === null || rs.length === repeats);
  const valid = new Set();
  for (const s of ids) {
    const clean = recs.filter((r) => r.scenarioId === s && r.defectId === null);
    if (full(clean) && clean.every((r) => r.verdict === 'PASS')) valid.add(s);
  }
  const detected = new Set();
  const killedBy = {};
  let flakyCells = 0;
  let llmErrorCells = 0;
  let incompleteCells = 0;
  for (const d of catalogIds) {
    for (const s of valid) {
      const cell = recs.filter((r) => r.scenarioId === s && r.defectId === d);
      if (!cell.length) continue;
      if (cell.some((r) => (r.llmErrors || 0) > 0)) {
        llmErrorCells++;
        continue;
      }
      const fails = cell.filter((r) => r.verdict === 'FAIL').length;
      if (fails === cell.length && full(cell)) {
        detected.add(d);
        (killedBy[d] = killedBy[d] || []).push(s);
      } else if (fails > 0 && fails < cell.length) flakyCells++;
      else if (fails > 0) incompleteCells++;
    }
  }
  return { scenarios: ids.length, valid: valid.size, detected, detectedCount: detected.size, flakyCells, llmErrorCells, incompleteCells, killedBy, validSet: valid };
}

function analyzeDefectMatrix(file, root) {
  const j = readJson(file);
  const catalogIds = j.catalog.map((d) => d.id);
  const configs = [...new Set(j.records.map((r) => r.configuration))];
  return configs.map((cfg) => {
    const recs = j.records.filter((r) => r.configuration === cfg);
    const repeats = Number(j.repeat) > 0 ? Number(j.repeat) : new Set(recs.map((r) => r.repeat)).size;
    const k = killRule(recs, j.scenarioIds, catalogIds, () => true, repeats);
    const metric = (j.metrics || []).find((m) => m.configuration === cfg);
    return {
      file,
      rel: path.relative(root, file).replace(/\\/g, '/'),
      generatedAt: j.generatedAt,
      scenariosPath: j.scenariosPath,
      configuration: cfg,
      repeats,
      totalDefects: catalogIds.length,
      catalogIds,
      scenarioIds: j.scenarioIds,
      records: recs,
      kill: k,
      metricDetected: metric ? metric.detectedDefects : null,
    };
  });
}

/** scenario id -> generation r, from <setDir>/<specId>/r<r>/<scenarioId>.json */
function generationOf(setDir) {
  const map = {};
  for (const specDir of listDirs(setDir)) {
    for (const rDir of listDirs(specDir)) {
      const m = /^r(\d+)$/.exec(path.basename(rDir));
      if (!m) continue;
      for (const f of listJson(rDir, /\.json$/)) {
        const n = path.basename(f);
        if (n.startsWith('_') || n.endsWith('.meta.json')) continue;
        map[n.replace(/\.json$/, '')] = Number(m[1]);
      }
    }
  }
  return map;
}

// ─── RQ1: generation units ───────────────────────────────────

function loadSpecSets(root) {
  const dir = path.join(root, 'experiments', 'specs');
  const sets = [];
  for (const d of listDirs(dir)) {
    const specs = listJson(d, /\.json$/).map((f) => ({ f, j: readJson(f) })).filter((x) => x.j && x.j.specVersion && x.j.id);
    if (!specs.length) continue;
    sets.push({ folder: path.basename(d), specVersion: specs[0].j.specVersion, specIds: specs.map((s) => s.j.id), files: specs.map((s) => s.f) });
  }
  return sets;
}

function analyzeGeneration(root, set, generations = 3) {
  const runs = path.join(root, 'experiments', 'generated-rq3-v1.3', set.specVersion, '_runs.jsonl');
  const expectedUnits = set.specIds.length * generations;
  if (!exists(runs)) return { set, runs: null, expectedUnits, found: false };
  const lines = fs
    .readFileSync(runs, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  const latest = new Map(); // latest record per (specId, repeat)
  for (const r of lines) {
    const k = `${r.specId}#${r.repeat}`;
    if (!latest.has(k) || latest.get(k).at <= r.at) latest.set(k, r);
  }
  // plan v1.3 section 7: generation_error is a real result (0 scenarios, never rerun); invalid_* units are not counted
  const counts = (r) => r.status === 'completed' || r.status === 'generation_error';
  const done = [...latest.values()].filter(counts);
  const statuses = {};
  for (const r of latest.values()) statuses[r.status] = (statuses[r.status] || 0) + 1;
  const accepted = done.reduce((a, r) => a + (r.accepted || 0), 0);
  const generated = done.reduce((a, r) => a + (r.generated || 0), 0);
  // a generation is analysed only with every spec of the set counted (section 7, A5)
  const completeGenerations = [];
  for (let k = 1; k <= generations; k++) {
    if (set.specIds.every((id) => { const u = latest.get(`${id}#${k}`); return u && counts(u); })) completeGenerations.push(k);
  }
  return { set, runs, found: true, expectedUnits, completed: done.length, statuses, accepted, generated, lines: lines.length, doneUnits: done.map((r) => `${r.specId}#r${r.repeat}`), completeGenerations };
}

// ─── RQ4 ─────────────────────────────────────────────────────

function readMaintenanceLog(file) {
  if (!file || !exists(file)) return null;
  const rows = parseCsv(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  if (rows.length < 2) return { rows: [], minutes: null };
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  const idx = (names) => head.findIndex((h) => names.includes(h));
  const iM = idx(['minutes']);
  const iId = idx(['mutation_id', 'mutation', 'id']);
  const iN = idx(['notes']);
  const kept = [];
  for (const r of rows.slice(1)) {
    const rec = { mutation: iId >= 0 ? r[iId] : '', minutes: iM >= 0 && r[iM] !== '' ? Number(r[iM]) : NaN };
    if (iN >= 0 && String(r[iN] || '').startsWith('VOID:')) {
      // a voiding row (maintenance-timer.js --void) cancels the latest earlier row of the same mutation
      for (let i = kept.length - 1; i >= 0; i--) {
        if (kept[i].mutation === rec.mutation) {
          kept.splice(i, 1);
          break;
        }
      }
    } else kept.push(rec);
  }
  const body = kept;
  const valid = body.filter((r) => Number.isFinite(r.minutes));
  return { rows: body, minutes: valid.length ? valid.reduce((a, r) => a + r.minutes, 0) : null, counted: valid.length };
}

/** baseline mutation matrix: mutations breaking at least one VALID module in ALL repeats */
function baselineBreaks(mutFile, defFile) {
  const m = readJson(mutFile);
  const controls = new Set(m.catalog.filter((c) => c.expectation === 'control').map((c) => c.id));
  let validModules = null;
  if (defFile) {
    const d = readJson(defFile);
    const clean = d.records.filter((r) => r.defectId === null);
    const dRep = Number(d.repeat) > 0 ? Number(d.repeat) : null;
    validModules = new Set(d.scenarioIds.filter((s) => {
      const cs = clean.filter((r) => r.scenarioId === s);
      return cs.length > 0 && (dRep === null || cs.length === dRep) && cs.every((r) => r.verdict === 'PASS');
    }));
  }
  const mRep = Number(m.repeat) > 0 ? Number(m.repeat) : null;
  const key = (r) => r.scenarioId || r.specId || r.moduleId || r.module;
  const breaks = {};
  for (const c of m.catalog.filter((x) => !controls.has(x.id))) {
    const recs = m.records.filter((r) => r.mutationId === c.id && (!validModules || validModules.has(key(r))));
    const mods = [...new Set(recs.map(key))];
    breaks[c.id] = mods.some((mod) => {
      const rs = recs.filter((r) => key(r) === mod);
      return rs.length > 0 && (mRep === null || rs.length === mRep) && rs.every((r) => r.verdict === 'FAIL');
    });
  }
  return { breaks, validityKnown: Boolean(validModules) };
}

// ─── build ───────────────────────────────────────────────────

function build(opts) {
  const root = path.resolve(opts.root);
  const repo = path.resolve(opts.repo);
  const rel = (p) => path.relative(repo, p).replace(/\\/g, '/');
  const claims = new Claims(repo);
  const checks = [];
  const out = { rq1: [], rq2: [], rq3: [], rq4: [], md: [] };
  const md = out.md;
  const MUT_CMD = 'npm run mutations -- ... (see reports/mutations/PROVENANCE*.md)';
  const DEF_CMD = 'npm run defects -- ... (see the matrix header)';

  // ---- RQ1
  const sets = loadSpecSets(root);
  md.push('## RQ1 - requirement-based scenario generation', '');
  md.push('Units = (spec x generation); an official set has 5 specs x 3 generations. Latest record per unit from `_runs.jsonl`.', '');
  md.push('| spec set | units completed | accepted / generated scenarios | other unit statuses | valid scenarios (PASS clean 3/3) | valid rate |', '|---|---|---|---|---|---|');
  const gens = {};
  for (const s of sets) {
    const g = analyzeGeneration(root, s);
    gens[s.specVersion] = g;
    // valid scenarios need a defect matrix run on this generated set
    const matrices = walkMatrices(path.join(root, 'reports', 'defects'), /defect-matrix.*\.json$/).filter((f) => {
      try {
        return readJson(f).scenariosPath.replace(/\\/g, '/').includes(`generated-rq3-v1.3/${s.specVersion}`);
      } catch {
        return false;
      }
    });
    let validTxt = NO_DATA;
    let rateTxt = NO_DATA;
    let validN = null;
    if (matrices.length) {
      const a = analyzeDefectMatrix(matrices[matrices.length - 1], root)[0];
      validN = a.kill.valid;
      validTxt = `${a.kill.valid}/${a.kill.scenarios}`;
      rateTxt = pct(a.kill.valid, a.kill.scenarios);
      claims.add(`rq1.${s.specVersion}.valid`, `${s.specVersion} valid scenarios`, validTxt, [matrices[matrices.length - 1]], DEF_CMD);
    }
    if (!g.found) {
      md.push(`| ${s.specVersion} | ${NO_DATA} | ${NO_DATA} | ${NO_DATA} | ${validTxt} | ${rateTxt} |`);
      out.rq1.push({ spec_set: s.specVersion, units_expected: g.expectedUnits, units_completed: NO_DATA, accepted: NO_DATA, generated: NO_DATA, valid: validTxt, valid_rate: rateTxt });
      continue;
    }
    const st = Object.entries(g.statuses).filter(([k]) => k !== 'completed').map(([k, v]) => `${k}: ${v}`).join(', ') || 'none';
    const unitsTxt = claims.add(`rq1.${s.specVersion}.units`, `${s.specVersion} units completed`, `${g.completed}/${g.expectedUnits}`, [g.runs], 'npm run rq3:generate (resume per docs/rq3-analysis-plan.md section 7)');
    const scTxt = claims.add(`rq1.${s.specVersion}.scenarios`, `${s.specVersion} accepted/generated`, `${g.accepted}/${g.generated}`, [g.runs]);
    md.push(`| ${s.specVersion} | ${unitsTxt} | ${scTxt} | ${st} | ${validTxt} | ${rateTxt} |`);
    out.rq1.push({ spec_set: s.specVersion, units_expected: g.expectedUnits, units_completed: g.completed, accepted: g.accepted, generated: g.generated, other_statuses: st, valid: validTxt, valid_rate: rateTxt });
  }
  if (!sets.length) md.push(`| (all) | ${NO_DATA} | ${NO_DATA} | ${NO_DATA} | ${NO_DATA} | ${NO_DATA} |`);
  md.push('');

  // ---- RQ2
  const officialMut = listJson(path.join(root, 'reports', 'mutations'), /^mutation-matrix.*\.json$/);
  const allControlFiles = [...officialMut, ...walkMatrices(path.join(root, 'reports', 'sensitivity'), /mutation-matrix.*\.json$/), ...walkMatrices(path.join(root, 'reports', 'sensitivity-grounding'), /mutation-matrix.*\.json$/)];
  const mutRows = officialMut.flatMap((f) => analyzeMutationMatrix(f, root));
  md.push('## RQ2 - locator robustness and self-healing (23 breaking mutations + 2 controls)', '');
  md.push('Healed = verdict PASS on a breaking mutation. mean / min / max are over repeats; "stable" = healed in every repeat. `heuristic` = grounding without LLM, `heuristic+LLM` = LLM fallback on.', '');
  if (!mutRows.length) md.push(NO_DATA, '');
  else {
    md.push('| matrix | configuration | condition | repeats | records | healed per repeat | mean | min | max | stable | controls PASS | diff vs first same-condition run |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
    const firstOf = new Map();
    for (const r of mutRows) {
      const k = `${r.configuration}|${r.condition}`;
      let diffTxt = '-';
      if (!firstOf.has(k)) firstOf.set(k, r);
      else {
        const f = firstOf.get(k);
        const ids = r.breakingIds;
        const differing = ids.filter((m) => f.stable.has(m) !== r.stable.has(m)).length;
        diffTxt = `${differing}/${ids.length} mutations differ (vs ${path.basename(f.rel)})`;
        r.diff = differing;
      }
      r.diffTxt = diffTxt;
      const id = `rq2.${path.basename(r.rel, '.json').replace('mutation-matrix-', '')}.${r.configuration}`;
      const stableTxt = claims.add(`${id}.stable`, `${r.rel} ${r.configuration} stable healed`, `${r.stableCount}/${r.breaking}`, [r.file], MUT_CMD);
      claims.add(`${id}.mean`, `${r.rel} ${r.configuration} mean healed per repeat`, fix(r.mean), [r.file], MUT_CMD);
      claims.add(`${id}.records`, `${r.rel} ${r.configuration} records`, r.records, [r.file], MUT_CMD);
      md.push(`| ${path.basename(r.rel)} | ${r.configuration} | ${r.condition} | ${r.repeats} | ${r.records} | ${r.perRepeat.join(', ')} | ${fix(r.mean)} | ${r.min} | ${r.max} | ${stableTxt} | ${r.controlsPass}/${r.controlsTotal} | ${diffTxt} |`);
      out.rq2.push({ matrix: path.basename(r.rel), configuration: r.configuration, condition: r.condition, repeats: r.repeats, records: r.records, breaking: r.breaking, healed_per_repeat: r.perRepeat.join(';'), mean: fix(r.mean), min: r.min, max: r.max, stable: r.stableCount, controls_pass: r.controlsPass, controls_total: r.controlsTotal, llm_calls: r.llmCalls });
      if (r.metricRecovered !== null && r.metricRecovered !== r.stableCount) checks.push({ id: `rq2.metric.${path.basename(r.rel)}.${r.configuration}`, claim: 'recomputed stable count equals the matrix metrics.recovered', expected: r.metricRecovered, actual: r.stableCount, source: r.rel, ok: false });
    }
    md.push('');
    const ctl = countControlRecords(allControlFiles);
    const ctlTxt = claims.add('rq2.controls', 'control records (mutation matrices under reports/mutations and reports/sensitivity*)', `${ctl.pass}/${ctl.total} PASS`, allControlFiles, MUT_CMD);
    md.push(`Control records over all ${allControlFiles.length} mutation-matrix files (official + sensitivity): **${ctlTxt}**.`, '');
    out.rq2.push({ matrix: '(all control records)', configuration: '', condition: 'control', records: ctl.total, controls_pass: ctl.pass, controls_total: ctl.total });
    // reproduction checks (expected values come from the repo's own status docs / provenance)
    const find = (suffix, cfg) => mutRows.find((r) => r.rel.endsWith(suffix) && r.configuration === cfg);
    const chk = (id, claim, expected, actual, source, extra) => checks.push({ id, claim, expected, actual, source, ok: String(expected) === String(actual), ...(extra || {}) });
    const b1 = find('03-44-44-812Z.json', 'baseline');
    const p1 = find('04-01-58-110Z.json', 'full-agent');
    const l1 = find('07-20-04-866Z.json', 'full-agent');
    const r3 = find('10-43-22-631Z.json', 'full-agent');
    const r3b = find('10-43-22-631Z.json', 'baseline');
    const pairs = [
      [b1, 'rq2.baseline.pilot', 'baseline pilot recovered 0/23', '0/23'],
      [r3b, 'rq2.baseline.rerun', 'baseline re-run (3 repeats) recovered 0/23', '0/23'],
      [p1, 'rq2.heuristic.pilot', 'heuristic pilot full-agent 14/23', '14/23'],
      [r3, 'rq2.heuristic.rerun', 'heuristic re-run full-agent (3 repeats) 14/23', '14/23'],
      [l1, 'rq2.llm.n1', 'heuristic+LLM N=1 full-agent 20/23', '20/23'],
    ];
    for (const [r, id, claim, exp] of pairs) checks.push(r ? { id, claim, expected: exp, actual: `${r.stableCount}/${r.breaking}`, source: r.rel, ok: exp === `${r.stableCount}/${r.breaking}` } : { id, claim, expected: exp, actual: NO_DATA, source: '(file missing)', ok: false });
    if (r3) {
      chk('rq2.rerun.records', 'the 3-repeat re-run has 225 records', 225, readJson(r3.file).records.length, r3.rel);
      chk('rq2.rerun.diff', 'the re-run differs from the pilot in 0 mutations (full-agent)', 0, r3.diff === undefined ? NO_DATA : r3.diff, r3.rel);
    }
    const cc = countControlRecords(allControlFiles);
    chk('rq2.controls.count', 'control records total 124', 124, cc.total, 'reports/mutations + reports/sensitivity*');
    chk('rq2.controls.pass', 'every control record PASS', cc.total, cc.pass, 'reports/mutations + reports/sensitivity*');
  }

  // ---- RQ3
  const defFiles = walkMatrices(path.join(root, 'reports', 'defects'), /defect-matrix.*\.json$/);
  md.push('## RQ3 - detection of seeded functional defects (25 defects)', '');
  md.push('Kill rule (plan v1.3): valid = PASS on clean build in all repeats; killed = FAIL in all repeats; mixed = flaky; detected = at least one valid scenario kills the defect.', '');
  const defRows = defFiles.flatMap((f) => analyzeDefectMatrix(f, root));
  if (!defRows.length) md.push(NO_DATA, '');
  else {
    md.push('Recorded defect-matrix runs (reference suite and pilot; neither is a frozen generated set):', '', '| matrix | scenarios | repeats | valid scenarios | detected (DDR) | flaky cells |', '|---|---|---|---|---|---|');
    for (const a of defRows) {
      const id = `rq3.${path.basename(a.rel, '.json').replace('defect-matrix-', '')}`;
      const det = claims.add(`${id}.ddr`, `${a.rel} detected defects`, `${a.kill.detectedCount}/${a.totalDefects}`, [a.file], DEF_CMD);
      claims.add(`${id}.valid`, `${a.rel} valid scenarios`, `${a.kill.valid}/${a.kill.scenarios}`, [a.file], DEF_CMD);
      md.push(`| ${path.basename(a.rel)} (${a.scenariosPath.replace(/\\/g, '/').split('/').slice(-2).join('/')}) | ${a.kill.scenarios} | ${a.repeats} | ${a.kill.valid}/${a.kill.scenarios} | ${det} (${pct(a.kill.detectedCount, a.totalDefects)}) | ${a.kill.flakyCells} |`);
      out.rq3.push({ matrix: path.basename(a.rel), kind: 'recorded-run', scenarios: a.kill.scenarios, repeats: a.repeats, valid: a.kill.valid, detected: a.kill.detectedCount, total_defects: a.totalDefects, ddr: a.kill.detectedCount / a.totalDefects });
      if (a.metricDetected !== null && a.metricDetected !== a.kill.detectedCount) checks.push({ id: `rq3.metric.${path.basename(a.rel)}`, claim: 'recomputed detected count equals the matrix metrics.detectedDefects', expected: a.metricDetected, actual: a.kill.detectedCount, source: a.rel, ok: false });
    }
    md.push('');
    const ref = defRows.find((a) => a.rel.includes('2026-10-28T17-32-59-944Z'));
    const pilot = defRows.find((a) => a.rel.includes('2026-10-29T02-36-37-269Z'));
    const c = (id, claim, expected, a, source) => checks.push({ id, claim, expected, actual: a ? `${a.kill.detectedCount}/${a.totalDefects}` : NO_DATA, source: a ? a.rel : source, ok: Boolean(a) && expected === `${a.kill.detectedCount}/${a.totalDefects}` });
    c('rq3.reference', 'reference suite detects 25/25', '25/25', ref, 'reports/defects/defect-matrix-2026-10-28T17-32-59-944Z.json');
    c('rq3.pilot', 'pilot (2026-10-29) detects 7/25', '7/25', pilot, 'reports/defects/defect-matrix-2026-10-29T02-36-37-269Z.json');
  }
  // DDR per generated set
  md.push('### Generated sets (DDR_union, DDR_per_generation)', '', '| spec set | DDR_union | DDR_per_generation (mean / min / max over r1..r3) |', '|---|---|---|');
  for (const s of sets) {
    const setDir = path.join(root, 'experiments', 'generated-rq3-v1.3', s.specVersion);
    const matrix = defRows.filter((a) => a.scenariosPath.replace(/\\/g, '/').includes(`generated-rq3-v1.3/${s.specVersion}`) && a.configuration === 'baseline').pop();
    const g = gens[s.specVersion];
    // A5: only generations with every spec counted enter DDR_union and DDR_per_generation; the others are listed
    const gensOk = g && g.found ? g.completeGenerations : [];
    if (!matrix || !gensOk.length) {
      const why = !matrix ? NO_DATA : `${NO_DATA} (no complete generation: ${g.completed}/${g.expectedUnits} units)`;
      md.push(`| ${s.specVersion} | ${why} | ${why} |`);
      out.rq3.push({ matrix: s.specVersion, kind: 'generated-set', ddr_union: NO_DATA, ddr_per_generation_mean: NO_DATA });
      continue;
    }
    const gmap = generationOf(setDir);
    const kr = (f) => killRule(matrix.records, matrix.scenarioIds, matrix.catalogIds, f, matrix.repeats);
    const perGen = gensOk.map((r) => kr((id) => gmap[id] === r).detectedCount / matrix.totalDefects);
    const unionCount = kr((id) => gensOk.includes(gmap[id])).detectedCount;
    const union = unionCount / matrix.totalDefects;
    const mean = perGen.reduce((a, b) => a + b, 0) / perGen.length;
    const excluded = [1, 2, 3].filter((r) => !gensOk.includes(r));
    const exclTxt = excluded.length ? ` (generations ${gensOk.map((r) => `r${r}`).join(', ')}; excluded, incomplete: ${excluded.map((r) => `r${r}`).join(', ')})` : '';
    claims.add(`rq3.${s.specVersion}.union`, `${s.specVersion} DDR_union`, fix(union, 3), [matrix.file], DEF_CMD);
    claims.add(`rq3.${s.specVersion}.pergen`, `${s.specVersion} DDR_per_generation mean`, fix(mean, 3), [matrix.file], DEF_CMD);
    md.push(`| ${s.specVersion} | ${unionCount}/${matrix.totalDefects} | ${fix(mean, 3)} / ${fix(Math.min(...perGen), 3)} / ${fix(Math.max(...perGen), 3)}${exclTxt} |`);
    out.rq3.push({ matrix: s.specVersion, kind: 'generated-set', ddr_union: union, ddr_per_generation_mean: mean, ddr_per_generation_min: Math.min(...perGen), ddr_per_generation_max: Math.max(...perGen), generations: gensOk });
  }
  if (!sets.length) md.push(`| (all) | ${NO_DATA} | ${NO_DATA} |`);
  md.push('');
  // DDR_baseline
  md.push('### Hand-written baseline (DDR_baseline)', '');
  let baseDef = null;
  if (opts.baselineDefects && exists(opts.baselineDefects)) {
    baseDef = analyzeDefectMatrix(opts.baselineDefects, root)[0];
    const t = claims.add('rq3.baseline.ddr', 'DDR_baseline detected defects', `${baseDef.kill.detectedCount}/${baseDef.totalDefects}`, [opts.baselineDefects], 'node tools/baseline-runner/run-baseline.js ...');
    md.push(`DDR_baseline = **${t}** (valid modules ${baseDef.kill.valid}/${baseDef.kill.scenarios}, repeats ${baseDef.repeats}).`, '');
    out.rq3.push({ matrix: 'baseline', kind: 'baseline', detected: baseDef.kill.detectedCount, total_defects: baseDef.totalDefects, valid: baseDef.kill.valid, scenarios: baseDef.kill.scenarios });
  } else {
    md.push(`DDR_baseline: ${NO_DATA} (baseline-kit/specs has no frozen suite; pass --baseline-defects <defect-matrix.json> once it exists).`, '');
    out.rq3.push({ matrix: 'baseline', kind: 'baseline', detected: NO_DATA });
  }

  // ---- RQ4
  md.push('## RQ4 - maintenance effort', '');
  const agentRows = mutRows.filter((r) => r.configuration === 'full-agent');
  const agent = agentRows.filter((r) => r.condition === 'heuristic+LLM').pop() || agentRows.pop() || null;
  if (agent) {
    const unresolved = agent.breaking - agent.stableCount;
    const u = claims.add('rq4.agent.unresolved', `agent unresolved mutations (${agent.rel}, ${agent.condition}, full-agent)`, `${unresolved}/${agent.breaking}`, [agent.file], MUT_CMD);
    md.push(`Agent run used: \`${agent.rel}\` (${agent.condition}, ${agent.repeats} repeat(s)). Manual interventions for the agent = unresolved breaking mutations = **${u}**.`, '');
  } else md.push(`Agent unresolved mutations: ${NO_DATA}.`, '');
  let basePerMutation = null;
  if (opts.baselineMutations && exists(opts.baselineMutations)) {
    const b = baselineBreaks(opts.baselineMutations, opts.baselineDefects && exists(opts.baselineDefects) ? opts.baselineDefects : null);
    basePerMutation = b.breaks;
    const n = Object.values(b.breaks).filter(Boolean).length;
    const t = claims.add('rq4.baseline.interventions', 'baseline mutations breaking >= 1 valid module in all repeats', `${n}/${Object.keys(b.breaks).length}`, [opts.baselineMutations], 'node tools/baseline-runner/run-baseline.js ...');
    md.push(`Baseline manual interventions = mutations that break at least one valid module in all repeats = **${t}**${b.validityKnown ? '' : ' (validity of modules unknown: no baseline defect matrix given, all modules counted)'}.`, '');
  } else md.push(`Baseline manual interventions: ${NO_DATA} (no hand-written baseline mutation matrix).`, '');
  md.push('| mutation | agent unresolved | baseline breaks a valid module |', '|---|---|---|');
  if (agent) {
    for (const m of agent.breakingIds) {
      const au = agent.stable.has(m) ? 0 : 1;
      const bb = basePerMutation ? (basePerMutation[m] ? 1 : 0) : NO_DATA;
      md.push(`| ${m} | ${au} | ${bb} |`);
      out.rq4.push({ mutation: m, agent_unresolved: au, baseline_breaks: bb });
    }
  } else md.push(`| (all) | ${NO_DATA} | ${NO_DATA} |`);
  md.push('');
  const log = readMaintenanceLog(opts.maintenanceLog);
  if (log && log.minutes !== null) {
    const t = claims.add('rq4.minutes', 'total maintenance minutes', fix(log.minutes), [opts.maintenanceLog], 'tools/baseline-runner/maintenance-timer.js (human-measured)');
    md.push(`Total maintenance minutes (${opts.maintenanceLog ? path.basename(opts.maintenanceLog) : ''}, ${log.counted} rows): **${t}**.`, '');
    out.rq4.push({ mutation: '(total minutes)', agent_unresolved: '', baseline_breaks: '', minutes: log.minutes });
  } else md.push(`Total maintenance minutes: ${NO_DATA} (baseline-kit/maintenance-log.csv ${log ? 'has no timed rows' : 'does not exist'}; measured by a human).`, '');

  // ---- checks
  md.push('## Reproduction checks (recomputed from raw files vs the values already reported in the repo)', '', '| check | expected | actual | result | source |', '|---|---|---|---|---|');
  for (const c of checks) md.push(`| ${c.claim} | ${c.expected} | ${c.actual} | ${c.ok ? 'OK' : 'MISMATCH'} | ${c.source} |`);
  md.push('');
  const mismatches = checks.filter((c) => !c.ok);
  md.push(mismatches.length ? `**${mismatches.length} mismatch(es). The data is not changed; investigate the provenance notes.**` : 'All reproduction checks match.', '');

  return { claims, checks, out, md, repo, root, rel, mismatches };
}

// ─── TRACE.md ────────────────────────────────────────────────

function traceMarkdown(res, command) {
  const lines = ['# TRACE - every number in RESULTS.md -> raw file -> SHA-256 -> command', ''];
  lines.push(`Regenerate everything with: \`${command}\``, '', 'SHA-256 is of the raw file as stored (bytes, no newline normalisation). "Producer" is the command that created the raw file (see the provenance notes next to it).', '');
  lines.push('| claim id | what | value | raw file | SHA-256 | producer |', '|---|---|---|---|---|---|');
  for (const c of res.claims.items) {
    const fl = c.files.length ? c.files : [null];
    fl.forEach((f, i) => {
      const hash = f && exists(f) ? sha256(f) : f ? 'FILE MISSING' : '-';
      lines.push(`| ${i === 0 ? c.id : ''} | ${i === 0 ? c.label : ''} | ${i === 0 ? c.value : ''} | ${f ? res.rel(f) : '-'} | ${hash} | ${i === 0 ? c.producer || command : ''} |`);
    });
  }
  lines.push('');
  return lines.join('\n');
}

/** re-hash every raw file named in TRACE.md; returns {checked, bad[]} */
function verifyTrace(traceFile, repo) {
  const bad = [];
  let checked = 0;
  for (const line of fs.readFileSync(traceFile, 'utf8').split(/\r?\n/)) {
    const c = line.split('|').map((x) => x.trim());
    if (c.length < 8 || !/^[0-9a-f]{64}$/.test(c[5])) continue;
    checked++;
    const p = path.join(repo, c[4]);
    if (!exists(p)) bad.push(c[4] + ': file missing');
    else if (sha256(p) !== c[5]) bad.push(c[4] + ': hash differs');
  }
  return { checked, bad };
}

// ─── CLI ─────────────────────────────────────────────────────

function parseArgs(argv, repoRoot) {
  const a = { repo: repoRoot, root: path.join(repoRoot, 'web-test-agent'), out: null, baselineDefects: null, baselineMutations: null, maintenanceLog: null, strict: false, verifyTrace: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => {
      if (i + 1 >= argv.length) throw new Error(`missing value for ${k}`);
      return argv[++i];
    };
    if (k === '--root') a.root = path.resolve(v());
    else if (k === '--repo') a.repo = path.resolve(v());
    else if (k === '--out') a.out = path.resolve(v());
    else if (k === '--baseline-defects') a.baselineDefects = path.resolve(v());
    else if (k === '--baseline-mutations') a.baselineMutations = path.resolve(v());
    else if (k === '--maintenance-log') a.maintenanceLog = path.resolve(v());
    else if (k === '--strict') a.strict = true;
    else if (k === '--verify-trace') a.verifyTrace = true;
    else throw new Error(`unknown option ${k}`);
  }
  if (!a.out) a.out = path.join(a.root, 'docs', 'results');
  if (!a.maintenanceLog) a.maintenanceLog = path.join(a.repo, 'baseline-kit', 'maintenance-log.csv');
  return a;
}

function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv, path.resolve(__dirname, '..', '..'));
  if (opts.verifyTrace) {
    const v = verifyTrace(path.join(opts.out, 'TRACE.md'), opts.repo);
    console.log(`trace: ${v.checked} hashes checked, ${v.bad.length} problem(s)`);
    for (const b of v.bad) console.log('TRACE PROBLEM ' + b);
    if (v.bad.length || !v.checked) process.exitCode = 1;
    return v;
  }
  const res = build(opts);
  fs.mkdirSync(opts.out, { recursive: true });
  const head = ['# Results (generated)', '', 'Generated by `node tools/analysis/make-results.js` from raw files only (read-only). "no data yet" means the input does not exist yet; it is never a zero.', '', 'Every number is traced to a raw file and SHA-256 in [TRACE.md](TRACE.md).', ''];
  fs.writeFileSync(path.join(opts.out, 'RESULTS.md'), [...head, ...res.md].join('\n'));
  const csvs = {
    'rq1.csv': ['spec_set', 'units_expected', 'units_completed', 'accepted', 'generated', 'other_statuses', 'valid', 'valid_rate'],
    'rq2.csv': ['matrix', 'configuration', 'condition', 'repeats', 'records', 'breaking', 'healed_per_repeat', 'mean', 'min', 'max', 'stable', 'controls_pass', 'controls_total', 'llm_calls'],
    'rq3.csv': ['matrix', 'kind', 'scenarios', 'repeats', 'valid', 'detected', 'total_defects', 'ddr', 'ddr_union', 'ddr_per_generation_mean', 'ddr_per_generation_min', 'ddr_per_generation_max'],
    'rq4.csv': ['mutation', 'agent_unresolved', 'baseline_breaks', 'minutes'],
  };
  for (const [name, header] of Object.entries(csvs)) fs.writeFileSync(path.join(opts.out, name), toCsv(header, res.out[name.slice(0, 3)]));
  fs.writeFileSync(path.join(opts.out, 'checks.csv'), toCsv(['id', 'claim', 'expected', 'actual', 'result', 'source'], res.checks.map((c) => ({ ...c, result: c.ok ? 'OK' : 'MISMATCH' }))));
  const trace = traceMarkdown(res, 'node tools/analysis/make-results.js');
  fs.writeFileSync(path.join(opts.out, 'TRACE.md'), trace);
  console.log(`results: ${path.relative(opts.repo, opts.out).replace(/\\/g, '/')}  claims: ${res.claims.items.length}  checks: ${res.checks.length}  mismatches: ${res.mismatches.length}`);
  for (const c of res.mismatches) console.log(`MISMATCH ${c.claim}: expected ${c.expected}, actual ${c.actual} (${c.source})`);
  if (opts.strict && res.mismatches.length) process.exitCode = 1;
  return res;
}

module.exports = { build, killRule, analyzeMutationMatrix, analyzeDefectMatrix, analyzeGeneration, readMaintenanceLog, baselineBreaks, verifyTrace, parseCsv, main, NO_DATA };

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error(`make-results: ${e.message}`);
    process.exitCode = 2;
  }
}
