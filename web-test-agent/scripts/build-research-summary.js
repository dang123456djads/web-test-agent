#!/usr/bin/env node
'use strict';
// Data behind the dashboard page "Kết quả": one JSON built from the raw result files of RQ1, RQ2 and RQ3.
//   node scripts/build-research-summary.js            write web/src/data/research.json
//   node scripts/build-research-summary.js --check    exit 1 when that file no longer matches the raw files
// Every number shown on the page comes from this JSON; nothing is typed by hand. Raw files are only read.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'web', 'src', 'data', 'research.json');

const SETS = [
  { key: 'detailed', name: 'demo-site-v1' },
  { key: 'vague', name: 'demo-site-vague-v1' },
];
const GEN = 'experiments/generated-rq3-v1.5-claude';
const RQ2_PLAIN = 'reports/mutations/mutation-matrix-2026-11-08T02-09-24-352Z.json';
const RQ2_CLAUDE = 'reports/mutations-v1.7-claude/mutation-matrix-2026-12-22T15-56-53-541Z.json';
const WEAK = ['outcome_unobservable', 'weak_oracle'];

const sources = [];
/** Read a raw JSON file; `cite` lists it (with its hash) as a source of the page */
function read(rel, cite = true) {
  const buf = fs.readFileSync(path.join(ROOT, rel));
  if (cite) sources.push({ path: rel, sha256: crypto.createHash('sha256').update(buf.toString('utf-8').replace(/\r\n/g, '\n')).digest('hex').slice(0, 12) });
  return JSON.parse(buf.toString('utf-8'));
}
const list = (rel) => fs.readdirSync(path.join(ROOT, rel)).sort();
const ensure = (ok, msg) => {
  if (!ok) throw new Error(msg);
};

// RQ1: every generated scenario with its state on the clean page
function rq1() {
  const cleanFile = list(GEN).filter((f) => /^_?clean-run-.*\.json$/.test(f)).pop();
  const valid = new Map(read(`${GEN}/${cleanFile}`).rows.map((r) => [r.scenarioId, r.valid]));
  const models = new Set();
  const sets = SETS.map(({ key, name }) => {
    const features = list(`${GEN}/${name}`)
      .filter((d) => !d.startsWith('_'))
      .map((feature) => {
        const units = { observable: 0, weak: 0, invalid: 0 };
        for (const rep of list(`${GEN}/${name}/${feature}`).filter((d) => /^r\d+$/.test(d))) {
          const meta = read(`${GEN}/${name}/${feature}/${rep}/_run.meta.json`, false);
          models.add(meta.servedModelVersion);
          for (const v of meta.verdicts) {
            ensure(v.accepted && valid.has(v.scenarioId), `${name}/${feature}/${rep}: scenario not accepted or not in the clean run`);
            const state = !valid.get(v.scenarioId) ? 'invalid' : v.validationFlags.some((f) => WEAK.includes(f)) ? 'weak' : 'observable';
            units[state]++;
          }
        }
        return { feature, ...units, total: units.observable + units.weak + units.invalid };
      });
    const sum = (k) => features.reduce((n, f) => n + f[k], 0);
    return { key, total: sum('total'), valid: sum('observable') + sum('weak'), observable: sum('observable'), features };
  });
  return { models: [...models], generations: 3, sets };
}

// RQ2: each breaking UI change under three conditions
function rq2() {
  const plain = read(RQ2_PLAIN);
  const claude = read(RQ2_CLAUDE);
  const metric = (m, c) => m.metrics.find((x) => x.configuration === c);
  const conditions = {
    none: metric(plain, 'baseline'),
    heuristic: metric(plain, 'full-agent'),
    llm: metric(claude, 'full-agent'),
  };
  const outcome = (m, id) => m.cases.find((c) => c.mutationId === id);
  const ORDER = ['missing', 'multiple_match', 'wrong_element'];
  const cases = claude.catalog
    .filter((c) => c.breakage !== 'none')
    .map((c) => ({
      id: c.id,
      title: c.title,
      change: c.change,
      breakage: c.breakage,
      none: outcome(conditions.none, c.id).outcome === 'recovered',
      heuristic: outcome(conditions.heuristic, c.id).outcome === 'recovered',
      llm: outcome(conditions.llm, c.id).outcome === 'recovered',
      llmCalled: outcome(conditions.llm, c.id).llmCalls > 0,
    }))
    // cases solved by the simplest means first, so each row of the page fills from the left
    .sort((a, b) => b.heuristic - a.heuristic || b.llm - a.llm || ORDER.indexOf(a.breakage) - ORDER.indexOf(b.breakage));
  const totals = {};
  for (const [k, m] of Object.entries(conditions)) {
    totals[k] = m.recovered;
    ensure(m.recovered === cases.filter((c) => c[k]).length, `RQ2 ${k}: metric ${m.recovered} differs from the cases`);
    ensure(m.breakingCases === cases.length, `RQ2 ${k}: ${m.breakingCases} breaking cases, expected ${cases.length}`);
    ensure(m.flakyCases === 0, `RQ2 ${k}: ${m.flakyCases} flaky case(s), the page text says none`);
  }
  return { model: claude.llmModel, repeats: claude.repeat, threshold: claude.groundingConstants.effective.confidenceThreshold, totals, controls: conditions.llm.controls.total, cases };
}

// RQ3: each seeded defect under both requirement sets
function rq3() {
  let runs = 0;
  let catalog = null;
  const sets = {};
  const masking = { pairs: 0, masked: 0 };
  for (const { key, name } of SETS) {
    const a = read(`reports/rq3-analysis-v1.5-claude/${key}-audited/rq3-analysis-${name}.json`);
    const matrix = read(a.matrixFile);
    runs += matrix.records.length;
    catalog ??= matrix.catalog;
    const labels = new Map(a.union.misses.map((m) => [m.defectId, m.label]));
    sets[key] = {
      detected: a.union.detected,
      total: a.union.total,
      scenarios: a.scenarios.run,
      valid: a.scenarios.valid,
      falseAlarms: a.scenarios.falseAlarms,
      byDefect: new Map(a.union.defects.map((d) => [d.defectId, { detected: d.detected, miss: labels.get(d.defectId) ?? null }])),
    };
    const mask = read(`reports/rq3-secondary-v1.5-claude/${key}/masking.json`);
    masking.pairs += mask.counts.masked + mask.counts.both;
    masking.masked += mask.counts.masked;
  }
  const defects = catalog.map((c) => {
    const d = { id: c.id, title: c.title, expected: c.expectedBehavior, actual: c.defectiveBehavior, category: c.category, feature: c.feature };
    for (const { key } of SETS) d[key] = sets[key].byDefect.get(c.id);
    return d;
  });
  for (const { key } of SETS) {
    ensure(defects.filter((d) => d[key].detected).length === sets[key].detected, `RQ3 ${key}: detected count differs from the defects`);
    delete sets[key].byDefect;
  }
  return { runs, sets, masking, defects };
}

const data = { rq1: rq1(), rq2: rq2(), rq3: rq3(), sources };
const text = JSON.stringify(data, null, 1) + '\n';

if (process.argv.includes('--check')) {
  const same = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf-8').replace(/\r\n/g, '\n') === text;
  console.log(same ? 'research.json matches the raw result files' : 'research.json is OUT OF DATE: run node scripts/build-research-summary.js');
  process.exit(same ? 0 : 1);
}
fs.writeFileSync(OUT, text);
const s = data;
console.log(`RQ1 ${s.rq1.sets.map((x) => `${x.key}: valid ${x.valid}/${x.total}, observable ${x.observable}`).join(' | ')}`);
console.log(`RQ2 none ${s.rq2.totals.none}, heuristic ${s.rq2.totals.heuristic}, llm ${s.rq2.totals.llm} of ${s.rq2.cases.length}`);
console.log(`RQ3 detailed ${s.rq3.sets.detailed.detected}/${s.rq3.sets.detailed.total}, vague ${s.rq3.sets.vague.detected}/${s.rq3.sets.vague.total}, runs ${s.rq3.runs}, masked ${s.rq3.masking.masked}/${s.rq3.masking.pairs}`);
console.log(`written ${path.relative(ROOT, OUT)} (${sources.length} source files)`);
