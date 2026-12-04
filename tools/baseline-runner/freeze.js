#!/usr/bin/env node
'use strict';
// ============================================================
// tools/baseline-runner/freeze.js – freeze the hand-written baseline (plan addendum v1.4, section 3 step 4).
//
//   node tools/baseline-runner/freeze.js [--specs baseline-kit/specs]
//
// Checks: exactly 10 modules; each loads and exports { id, specId, title, run }; the specIds map one-to-one
// to the 10 frozen specs of plan v1.3 section 8 ("demo-site/<spec>" and "demo-site-vague/<spec>").
// Then copies them to web-test-agent/experiments/baseline-independent/, computes SHA-256 on LF-normalized
// content, and writes web-test-agent/docs/rq3-baseline-freeze-v1.md with rows in the plan's format:
//   | `<path from web-test-agent/>` (note) | `<sha256>` |
// It never overwrites (refuses when the folder or the freeze file exists), never commits and never tags:
// it prints the git commands for the author instead.
// ============================================================

const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..');
const { parsePlanHashes, sha256Lf } = require(path.join(REPO, 'tools', 'orchestrator', 'lib', 'frozen'));
const { loadSpecs } = require('./run-baseline');

const DEST_REL = 'experiments/baseline-independent';
const FREEZE_REL = 'docs/rq3-baseline-freeze-v1.md';
const PLAN_REL = 'docs/rq3-analysis-plan.md';
const TAG = 'rq3-baseline-freeze-v1';

function parseArgs(argv) {
  const a = { specs: path.join(REPO, 'baseline-kit', 'specs'), project: path.join(REPO, 'web-test-agent') };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => {
      if (i + 1 >= argv.length) throw new Error(`missing value for ${k}`);
      return argv[++i];
    };
    if (k === '--specs') a.specs = path.resolve(v());
    else if (k === '--project') a.project = path.resolve(v()); // tests only: a fixture web-test-agent folder
    else throw new Error(`unknown option ${k}`);
  }
  return a;
}

/** "demo-site/login", … from the frozen spec rows of the plan */
function frozenSpecIds(project) {
  const rows = parsePlanHashes(fs.readFileSync(path.join(project, PLAN_REL), 'utf-8'), PLAN_REL);
  return [...rows.keys()].filter((f) => /^experiments\/specs\/[^/]+\/[^/]+\.json$/.test(f)).map((f) => f.replace(/^experiments\/specs\//, '').replace(/\.json$/, '')).sort();
}

/**
 * The clean page exposes the study's own hooks on window (applyDefect / listDefects / applyMutation / listMutations,
 * demo-site/index.html). A module that touches them would read the defect or mutation lists or switch a fault off at
 * run time, so freeze refuses it. Generic escape hatches (page.evaluate, addInitScript, exposeFunction) are only
 * listed for the author to review: they have legitimate uses.
 */
// also the URL switches ?defect= / ?mutation= read by the page (honoured when the runner opens it as file://)
const STUDY_HOOKS = /\b(applyDefect|listDefects|applyMutation|listMutations|activeDefect|KNOWN_DEFECTS|MUTATIONS)\b|[?&](defect|mutation)=/;
const ESCAPE_HATCHES = /\b(evaluate|evaluateHandle|addInitScript|exposeFunction|exposeBinding|\$eval|\$\$eval)\s*\(/;

function scanModules(dir, files) {
  const hooks = [];
  const review = [];
  for (const f of files) {
    fs.readFileSync(path.join(dir, f), 'utf-8').split(/\r?\n/).forEach((line, i) => {
      if (STUDY_HOOKS.test(line)) hooks.push(`${f}:${i + 1}`);
      else if (ESCAPE_HATCHES.test(line)) review.push(`${f}:${i + 1}`);
    });
  }
  return { hooks, review };
}

function freeze(a, log = (s) => console.log(s)) {
  const dest = path.join(a.project, DEST_REL);
  const freezeFile = path.join(a.project, FREEZE_REL);
  if (fs.existsSync(dest)) throw new Error(`refused: ${dest} exists (a freeze is never overwritten; a fix becomes a new version)`);
  if (fs.existsSync(freezeFile)) throw new Error(`refused: ${freezeFile} exists`);

  const files = fs.existsSync(a.specs) ? fs.readdirSync(a.specs).filter((f) => f.endsWith('.js')).sort() : [];
  if (files.length !== 10) throw new Error(`expected exactly 10 modules in ${a.specs}, found ${files.length}`);
  const specs = loadSpecs(a.specs); // throws on a module that does not load or lacks id / specId / title / run
  const want = frozenSpecIds(a.project);
  if (want.length !== 10) throw new Error(`the plan lists ${want.length} frozen spec files, expected 10`);
  const got = specs.map((s) => s.specId).sort();
  const dup = got.filter((x, i) => got.indexOf(x) !== i);
  const missing = want.filter((x) => !got.includes(x));
  const unknown = got.filter((x) => !want.includes(x));
  if (dup.length || missing.length || unknown.length) {
    throw new Error(`specIds must map one-to-one to the frozen specs (${want.join(', ')}): ${[dup.length ? `duplicates ${[...new Set(dup)].join(', ')}` : '', missing.length ? `missing ${missing.join(', ')}` : '', unknown.length ? `unknown ${unknown.join(', ')}` : ''].filter(Boolean).join('; ')}`);
  }
  const scan = scanModules(a.specs, files);
  if (scan.hooks.length) throw new Error(`refused: module(s) use the study's own page hooks (defect / mutation switches): ${scan.hooks.join(', ')}`);
  if (scan.review.length) log(`review before tagging: page-script calls at ${scan.review.join(', ')} (allowed, but check they do not read or change the app's state behind the UI)`);

  fs.mkdirSync(dest, { recursive: true });
  const rows = [];
  for (const s of specs) {
    const target = path.join(dest, s.file);
    fs.copyFileSync(path.join(a.specs, s.file), target);
    const src = sha256Lf(fs.readFileSync(path.join(a.specs, s.file), 'utf-8'));
    const copy = sha256Lf(fs.readFileSync(target, 'utf-8'));
    if (src !== copy) throw new Error(`copy of ${s.file} differs from its source`);
    rows.push({ rel: `${DEST_REL}/${s.file}`, specId: s.specId, id: s.id, hash: copy });
  }
  const at = new Date().toISOString();
  const text = [
    '# RQ3 hand-written baseline: freeze table',
    '',
    `- Written by \`tools/baseline-runner/freeze.js\` at ${at}, from \`${path.relative(REPO, a.specs).replace(/\\/g, '/')}\`.`,
    '- Rules: plan addendum v1.4 (`docs/rq3-analysis-plan-v1.4-addendum.md`), section 3. The modules must not change after this file is committed;',
    '  a fix becomes a new version with its own freeze file, and both results are reported.',
    '- SHA-256 on the file content with CRLF -> LF; paths are relative to `web-test-agent/`; `node tools/check-frozen.js` checks these rows.',
    '',
    '| File | SHA-256 |',
    '|---|---|',
    ...rows.map((r) => `| \`${r.rel}\` (module ${r.id}, spec ${r.specId}) | \`${r.hash}\` |`),
    '',
  ].join('\n');
  fs.mkdirSync(path.dirname(freezeFile), { recursive: true });
  fs.writeFileSync(freezeFile, text);

  // the freeze file must parse with the plan's own row parser
  const parsed = parsePlanHashes(text, FREEZE_REL);
  if (parsed.size !== 10) throw new Error(`internal: the freeze table parses to ${parsed.size} rows, expected 10`);

  log(`frozen ${rows.length} modules -> ${path.relative(REPO, dest).replace(/\\/g, '/')}/, table ${path.relative(REPO, freezeFile).replace(/\\/g, '/')}`);
  log('Nothing was committed or tagged. Review, then run (from the repository root):');
  log(`  git add web-test-agent/${DEST_REL} web-test-agent/${FREEZE_REL}`);
  log(`  git commit -m "rq3: freeze the hand-written baseline (10 modules, plan addendum v1.4)"`);
  log(`  git tag ${TAG}`);
  log('  node tools/check-frozen.js');
  return { rows, freezeFile, dest };
}

if (require.main === module) {
  try {
    freeze(parseArgs(process.argv.slice(2)));
  } catch (err) {
    console.error(`freeze: ${err.message}`);
    process.exit(2);
  }
}

module.exports = { freeze, parseArgs, frozenSpecIds, scanModules, DEST_REL, FREEZE_REL, TAG };
