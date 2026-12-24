'use strict';
// ============================================================
// tools/analysis/report-data.js – every main number of the report, recomputed from single run records.
// Read-only. It never uses the totals stored in the result files, and imports no code of the agent or of
// the earlier analysis tools; report-tables.js compares its numbers with those totals and with the documents.
// Rules (plan v1.3 section 2, addenda v1.4-v1.9):
//   valid    = PASS on the clean page in every repeat
//   kill     = a valid scenario FAILs under the defect in every repeat; mixed = flaky, not a kill
//   detected = at least one valid scenario kills the defect
//   healed   = PASS on the changed page in every repeat; a change that is not healed needs a person (RQ4)
// ============================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const APP = path.resolve(__dirname, '..', '..', 'web-test-agent');
const SETS = [
  { key: 'detailed', name: 'demo-site-v1' },
  { key: 'vague', name: 'demo-site-vague-v1' },
];
const GEN = 'experiments/generated-rq3-v1.5-claude';
const GEN_OBS = 'experiments/generated-rq3-v1.8-observation/treatment';
const AUTHOR = 'experiments/baseline-results-v1.9-rerun';
const RQ2_RULES = 'reports/mutations/mutation-matrix-2026-11-08T02-09-24-352Z.json';
const WEAK_FLAGS = ['outcome_unobservable', 'weak_oracle'];

const ensure = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
const uniq = (a) => [...new Set(a)];

// ─── Rules on records ────────────────────────────────────────

/** Verdicts of one cell must be exactly repeats 1..n, once each */
function group(records, keyOf, repeats) {
  const cells = new Map();
  for (const r of records) {
    ensure(r.verdict === 'PASS' || r.verdict === 'FAIL', `unexpected verdict ${r.verdict}`);
    const key = keyOf(r);
    if (!cells.has(key)) cells.set(key, new Map());
    ensure(!cells.get(key).has(r.repeat), `duplicate record ${key} repeat ${r.repeat}`);
    cells.get(key).set(r.repeat, r.verdict);
  }
  for (const [key, c] of cells) ensure(c.size === repeats, `${key}: ${c.size} repeats, expected ${repeats}`);
  return new Map([...cells].map(([k, c]) => [k, [...c.values()]]));
}
const all = (cell, v) => cell.every((x) => x === v);

/** Kill rule on records { scenarioId, defectId|null, repeat, verdict } */
function killTable(records, repeats) {
  const cells = group(records, (r) => `${r.scenarioId}|${r.defectId ?? ''}`, repeats);
  const scenarios = uniq(records.map((r) => r.scenarioId));
  const defects = uniq(records.map((r) => r.defectId).filter(Boolean));
  const at = (s, d) => {
    const c = cells.get(`${s}|${d ?? ''}`);
    ensure(c, `no record for ${s} / ${d ?? 'clean'}`);
    return c;
  };
  const valid = new Set(scenarios.filter((s) => all(at(s, null), 'PASS')));
  const kills = new Map(defects.map((d) => [d, scenarios.filter((s) => valid.has(s) && all(at(s, d), 'FAIL'))]));
  const flaky = [...cells.values()].filter((c) => !all(c, 'PASS') && !all(c, 'FAIL')).length;
  const detectedBy = (pick) => defects.filter((d) => kills.get(d).some(pick));
  return { scenarios, defects, valid, kills, flaky, at, detected: detectedBy(() => true), detectedBy, runs: records.length };
}

/** Heal rule on records { mutationId, configuration, repeat, verdict, llmCalls } of one configuration */
function healTable(records, repeats) {
  const cells = group(records, (r) => r.mutationId, repeats);
  const healed = new Set([...cells].filter(([, c]) => all(c, 'PASS')).map(([id]) => id));
  const flaky = [...cells.values()].filter((c) => !all(c, 'PASS') && !all(c, 'FAIL')).length;
  const llm = uniq(records.filter((r) => r.llmCalls > 0).map((r) => r.mutationId));
  return { healed, flaky, llm, llmCalls: records.reduce((n, r) => n + (r.llmCalls ?? 0), 0), runs: records.length };
}

/** Kills with healing off that stop being kills with healing on */
function maskTable(off, on) {
  const pairs = { both: 0, masked: 0, reverse: 0, other: 0 };
  for (const d of off.defects) {
    for (const s of off.scenarios) {
      if (!off.valid.has(s) || !on.valid.has(s)) continue;
      const a = all(off.at(s, d), 'FAIL');
      const b = all(on.at(s, d), 'FAIL');
      if (a && b) pairs.both++;
      else if (a) pairs[all(on.at(s, d), 'PASS') ? 'masked' : 'other']++;
      else if (b) pairs.reverse++;
    }
  }
  return pairs;
}

// ─── Raw files ───────────────────────────────────────────────

function makeReader(app) {
  const files = new Map();
  const text = (rel) => {
    const t = fs.readFileSync(path.join(app, rel), 'utf-8').replace(/\r\n/g, '\n');
    files.set(rel, crypto.createHash('sha256').update(t, 'utf8').digest('hex'));
    return t;
  };
  const ls = (rel) => fs.readdirSync(path.join(app, rel)).sort();
  const only = (rel, re) => {
    const hits = ls(rel).filter((f) => re.test(f));
    ensure(hits.length === 1, `${rel}: expected one file ${re}, found ${hits.length}`);
    return `${rel}/${hits[0]}`;
  };
  return { files, ls, only, json: (rel) => JSON.parse(text(rel)), jsonl: (rel) => text(rel).trim().split('\n').map((l) => JSON.parse(l)) };
}

/** Generated scenarios of one set: which feature and generation each belongs to, and its validator flags */
function readGeneration(rd, dir) {
  const scenarios = new Map();
  const units = [];
  const metas = [];
  for (const feature of rd.ls(dir).filter((d) => !d.startsWith('_'))) {
    for (const rep of rd.ls(`${dir}/${feature}`).filter((d) => /^r\d+$/.test(d))) {
      const rel = `${dir}/${feature}/${rep}/_run.meta.json`;
      const m = rd.json(rel);
      metas.push(rel);
      ensure(m.status === 'completed', `${rel}: status ${m.status}`);
      ensure(m.metrics.generatedCount === m.verdicts.length, `${rel}: generatedCount differs from the verdicts`);
      units.push({ feature, gen: Number(rep.slice(1)), model: m.servedModelVersion, tokens: m.tokenUsage, latencyMs: m.latencyMs, calls: m.llmCalls, promptVersion: m.promptVersion });
      for (const v of m.verdicts) {
        scenarios.set(v.scenarioId, { feature, gen: Number(rep.slice(1)), accepted: v.accepted, observable: !v.validationFlags.some((f) => WEAK_FLAGS.includes(f)), flags: v.validationFlags });
      }
    }
  }
  return { scenarios, units, metas };
}

function spread(values) {
  return { mean: values.reduce((a, b) => a + b, 0) / values.length, min: Math.min(...values), max: Math.max(...values) };
}

/** RQ1 numbers of a generated set, validity taken from the clean runs of its defect matrix */
function rq1Set(gen, kill) {
  const ids = [...gen.scenarios.keys()];
  const accepted = ids.filter((id) => gen.scenarios.get(id).accepted);
  ensure(accepted.length === kill.scenarios.length && accepted.every((id) => kill.scenarios.includes(id)), 'the matrix does not hold exactly the accepted scenarios');
  const count = (list) => ({
    generated: list.length,
    accepted: list.filter((id) => gen.scenarios.get(id).accepted).length,
    valid: list.filter((id) => kill.valid.has(id)).length,
    observable: list.filter((id) => kill.valid.has(id) && gen.scenarios.get(id).observable).length,
  });
  const by = (field, v) => count(ids.filter((id) => gen.scenarios.get(id)[field] === v));
  const features = uniq(ids.map((id) => gen.scenarios.get(id).feature)).map((f) => ({ feature: f, ...by('feature', f) }));
  const generations = [1, 2, 3].map((g) => ({ gen: g, ...by('gen', g) }));
  return {
    ...count(ids),
    features,
    generations,
    validRate: spread(generations.map((g) => (100 * g.valid) / g.accepted)),
    units: gen.units.length,
    calls: gen.units.reduce((n, u) => n + u.calls, 0),
    models: uniq(gen.units.map((u) => u.model)),
    prompts: uniq(gen.units.map((u) => u.promptVersion)),
    outputTokens: gen.units.reduce((n, u) => n + u.tokens.outputTokens, 0),
    inputTokens: gen.units.reduce((n, u) => n + u.tokens.inputTokens, 0),
    latency: spread(gen.units.map((u) => u.latencyMs / 1000)),
  };
}

const perGeneration = (gen, kill) => [1, 2, 3].map((g) => kill.detectedBy((id) => gen.scenarios.get(id).gen === g));

function compute(app = APP) {
  const rd = makeReader(app);
  const src = {};
  const matrix = (dir) => rd.only(dir, /^defect-matrix-.*\.json$/);

  // RQ1 + RQ3: the same generated scenarios
  const rq1 = {};
  const rq3 = { sets: {} };
  let catalog = null;
  const secondary = {};
  const observation = {};
  for (const { key, name } of SETS) {
    const gen = readGeneration(rd, `${GEN}/${name}`);
    const file = matrix(`reports/defects-v1.5-claude/${key}`);
    const m = rd.json(file);
    catalog ??= m.catalog;
    ensure(JSON.stringify(catalog.map((c) => c.id)) === JSON.stringify(m.catalog.map((c) => c.id)), 'the matrices use different catalogs');
    ensure(m.records.every((r) => r.configuration === 'baseline' && r.llmCalls === 0), `${file}: not a baseline run without LLM`);
    const kill = killTable(m.records, 3);
    rq1[key] = rq1Set(gen, kill);
    rq3.sets[key] = { runs: kill.runs, flaky: kill.flaky, valid: kill.valid.size, scenarios: kill.scenarios.length, detected: kill.detected, perGeneration: perGeneration(gen, kill), pairs: [...kill.kills.values()].reduce((n, k) => n + k.length, 0) };
    src[`rq1.${key}`] = [...gen.metas, file];
    src[`rq3.${key}`] = [file];

    // Labels of the missed defects are the author's audited classification: read, not recomputed
    const audit = `reports/rq3-analysis-v1.5-claude/${key}-audited/rq3-analysis-${name}.json`;
    const misses = rd.json(audit).union.misses.map((x) => ({ defectId: x.defectId, label: x.label }));
    const missed = kill.defects.filter((d) => !kill.detected.includes(d));
    ensure(misses.length === missed.length && misses.every((x) => missed.includes(x.defectId)), `${audit}: labels do not cover the missed defects`);
    rq3.sets[key].misses = misses;
    src[`rq3.${key}.labels`] = [audit];

    // Secondary: healing on
    const onFile = matrix(`reports/defects-v1.5-claude/${key}-full-agent`);
    const onRecords = rd.json(onFile).records;
    ensure(onRecords.every((r) => r.configuration === 'full-agent' && r.llmCalls === 0), `${onFile}: not a full-agent run without LLM`);
    const on = killTable(onRecords, 2);
    const attempted = onRecords.filter((r) => r.healingAttempted);
    secondary[key] = { runs: on.runs, off: kill.detected.length, on: on.detected.length, pairs: maskTable(kill, on), attempted: attempted.length, attemptedPass: attempted.filter((r) => r.verdict === 'PASS').length, flaky: on.flaky };
    src[`secondary.${key}`] = [file, onFile];

    // Observation experiment (v1.8)
    const genT = readGeneration(rd, `${GEN_OBS}/${name}`);
    const tFile = matrix(`reports/defects-v1.8-observation/treatment/${key}-baseline`);
    const cFile = matrix(`reports/defects-v1.8-observation/control/${key}-baseline`);
    const t = killTable(rd.json(tFile).records, 3);
    const c = killTable(rd.json(cFile).records, 3);
    const s = rq1Set(genT, t);
    observation[key] = {
      before: kill.detected.length,
      after: t.detected.length,
      afterPerGeneration: perGeneration(genT, t).map((d) => d.length),
      gained: t.detected.filter((d) => !kill.detected.includes(d)),
      lost: kill.detected.filter((d) => !t.detected.includes(d)),
      validBefore: `${rq1[key].valid}/${rq1[key].accepted}`,
      validAfter: `${s.valid}/${s.accepted}`,
      falseBefore: `${rq1[key].accepted - rq1[key].valid}/${rq1[key].accepted}`,
      falseAfter: `${s.accepted - s.valid}/${s.accepted}`,
      detectedAfter: t.detected,
      controlDetected: c.detected,
      runs: t.runs + c.runs,
      flaky: t.flaky + c.flaky,
    };
    src[`observation.${key}`] = [file, ...genT.metas, tFile, cFile];
  }
  rq3.catalog = catalog.map((c) => ({ id: c.id, title: c.title, category: c.category }));
  rq3.runs = SETS.reduce((n, { key }) => n + rq3.sets[key].runs, 0);

  // RQ2
  const rules = rd.json(RQ2_RULES);
  const claudeFile = rd.only('reports/mutations-v1.7-claude', /^mutation-matrix-.*\.json$/);
  const claude = rd.json(claudeFile);
  const breaking = claude.catalog.filter((c) => c.breakage !== 'none');
  const controls = claude.catalog.filter((c) => c.breakage === 'none').map((c) => c.id);
  ensure(JSON.stringify(rules.catalog.map((c) => c.id)) === JSON.stringify(claude.catalog.map((c) => c.id)), 'RQ2 runs use different catalogs');
  const cond = (m, cfg) => {
    const h = healTable(m.records.filter((r) => r.configuration === cfg), 3);
    return { ...h, count: breaking.filter((b) => h.healed.has(b.id)).length, controls: controls.filter((c) => h.healed.has(c)).length };
  };
  const rq2 = {
    breaking: breaking.map((b) => ({ id: b.id, title: b.title, breakage: b.breakage })),
    controls: controls.length,
    none: cond(rules, 'baseline'),
    rules: cond(rules, 'full-agent'),
    rulesGrounding: cond(rules, 'grounding-only'),
    claude: cond(claude, 'full-agent'),
    claudeGrounding: cond(claude, 'grounding-only'),
    claudeRuns: claude.records.length,
    model: claude.llmServedModels.join(', '),
    unsafe: claude.records.filter((r) => r.healingStatus === 'healed' && r.verdict === 'FAIL').length,
  };
  rq2.byBreakage = uniq(breaking.map((b) => b.breakage)).map((k) => {
    const ids = breaking.filter((b) => b.breakage === k).map((b) => b.id);
    const n = (h) => ids.filter((id) => h.healed.has(id)).length;
    return { breakage: k, total: ids.length, none: n(rq2.none), rules: n(rq2.rules), claude: n(rq2.claude) };
  });
  src.rq2 = [RQ2_RULES, claudeFile];

  // The author's suite: RQ3 side and RQ4
  const dRuns = rd.jsonl(`${AUTHOR}/defect-run/runs.jsonl`);
  const mRuns = rd.jsonl(`${AUTHOR}/mutation-run/runs.jsonl`);
  const author = killTable(dRuns, 3);
  const isVague = (id) => id.startsWith('demo-site-vague-');
  const mCells = group(mRuns, (r) => `${r.scenarioId}|${r.mutationId ?? ''}`, 3);
  const broken = (ids) => ids.filter((id) => author.scenarios.some((s) => author.valid.has(s) && all(mCells.get(`${s}|${id}`), 'FAIL')));
  const authorSuite = {
    files: author.scenarios.length,
    valid: author.valid.size,
    detected: author.detected,
    detailed: author.detectedBy((s) => !isVague(s)),
    vague: author.detectedBy(isVague),
    flaky: author.flaky + [...mCells.values()].filter((c) => !all(c, 'PASS') && !all(c, 'FAIL')).length,
    broken: broken(breaking.map((b) => b.id)),
    brokenControls: broken(controls),
    runs: dRuns.length + mRuns.length,
  };
  src['author.defects'] = [`${AUTHOR}/defect-run/runs.jsonl`];
  src['author.mutations'] = [`${AUTHOR}/defect-run/runs.jsonl`, `${AUTHOR}/mutation-run/runs.jsonl`];

  const unhealed = (h) => breaking.map((b) => b.id).filter((id) => !h.healed.has(id));
  const rq4 = { total: breaking.length, author: authorSuite.broken, rules: unhealed(rq2.rules), claude: unhealed(rq2.claude) };
  return { rq1, rq2, rq3, secondary, observation, authorSuite, rq4, src, files: rd.files };
}

module.exports = { APP, SETS, AUTHOR, killTable, healTable, maskTable, group, spread, compute };
