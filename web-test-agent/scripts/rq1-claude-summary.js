#!/usr/bin/env node
'use strict';
// RQ1 metrics of plan addendum v1.5 section 4, per spec set and per generation (repeat).
//   node scripts/rq1-claude-summary.js [folder]     default: experiments/generated-rq3-v1.5-claude
// Reads _run.meta.json of every unit and the newest clean-run file. Writes nothing.
const fs = require('fs');
const path = require('path');

const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'experiments', 'generated-rq3-v1.5-claude'));
const base = fs.readdirSync(root).includes('generated') ? path.join(root, 'generated') : root;
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf-8'));
const cleanFile = fs.readdirSync(root).filter((f) => /^_?clean-run-.*\.json$/.test(f)).sort().pop();
const valid = new Map(cleanFile ? json(path.join(root, cleanFile)).rows.map((r) => [r.scenarioId, r.valid]) : []);
const WEAK = ['outcome_unobservable', 'weak_oracle'];

const add = (t, u) => ['generated', 'accepted', 'valid', 'checked'].forEach((k) => (t[k] = (t[k] || 0) + u[k]));
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : '-');
const row = (name, t) =>
  console.log(`${name.padEnd(30)} generated ${t.generated}  accepted ${t.accepted} (${pct(t.accepted, t.generated)})  valid ${t.valid} (${pct(t.valid, t.accepted)})  valid+observable ${t.checked} (${pct(t.checked, t.accepted)})`);

console.log(`folder: ${root}\nclean run: ${cleanFile || 'none yet'}`);
for (const set of fs.readdirSync(base).filter((d) => d.startsWith('demo-site'))) {
  const total = {}, byRepeat = {}, bySpec = {}, models = new Set();
  let units = 0;
  for (const spec of fs.readdirSync(path.join(base, set)).filter((d) => !d.startsWith('_'))) {
    for (const rep of fs.readdirSync(path.join(base, set, spec)).filter((d) => /^r\d+$/.test(d))) {
      const meta = json(path.join(base, set, spec, rep, '_run.meta.json'));
      const verdicts = meta.verdicts || [];
      const accepted = verdicts.filter((v) => v.accepted);
      const missing = cleanFile ? accepted.filter((v) => !valid.has(v.scenarioId)) : [];
      if (missing.length) throw new Error(`${set}/${spec}/${rep}: ${missing.length} accepted scenario(s) missing from the clean run`);
      const ok = accepted.filter((v) => valid.get(v.scenarioId));
      const u = { generated: verdicts.length, accepted: accepted.length, valid: ok.length, checked: ok.filter((v) => !v.validationFlags.some((f) => WEAK.includes(f))).length };
      units++;
      models.add(meta.servedModelVersion);
      add(total, u);
      add((byRepeat[rep] ??= {}), u);
      add((bySpec[spec] ??= {}), u);
    }
  }
  console.log(`\n== ${set}: ${units} units, model ${[...models].join(', ')}`);
  Object.entries(byRepeat).sort().forEach(([k, t]) => row(`  generation ${k}`, t));
  Object.entries(bySpec).forEach(([k, t]) => row(`  ${k}`, t));
  row('  TOTAL', total);
}
