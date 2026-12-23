#!/usr/bin/env node
'use strict';
// ============================================================
// tools/baseline-runner/make-writer-pack.js – the self-contained folder and zip for the baseline writer.
//
//   node tools/baseline-runner/make-writer-pack.js     → baseline-kit/goi-nguoi-viet/ and .zip (git-ignored)
//
// The writer must not receive the repository: it holds the fault and mutation lists. The pack has only the
// ten field-stripped specs, the app page (packed, so it is not read by accident; its handlers contain study
// code), and a small runner. The helpers and the module loader are the source text of run-baseline.js, so
// tests behave the same here and in the official runner. The build fails when a study word is readable in
// any file. It refuses to replace a pack folder that contains anything it did not write.
// ============================================================

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const { loadSpecs, makeHelpers, AssertionFailure } = require('./run-baseline');

const REPO = path.resolve(__dirname, '..', '..');
const TEMPLATE = path.join(__dirname, 'writer-pack');
const NAME = 'goi-nguoi-viet';

function buildFiles() {
  const files = new Map();
  const read = (f) => fs.readFileSync(f, 'utf-8').replace(/\r\n/g, '\n');
  for (const f of ['HUONG-DAN.md', 'ATTESTATION.md', 'app.js', 'specs/example.js']) files.set(f, read(path.join(TEMPLATE, f)));
  const shared = [AssertionFailure, makeHelpers, loadSpecs].map((x) => x.toString()).join('\n\n');
  files.set('run.js', read(path.join(TEMPLATE, 'run.template.js')).replace('/*SHARED*/', () => shared));
  files.set('time-log.csv', 'date,start,end,minutes,activity,notes\n');
  for (const set of ['demo-site', 'demo-site-vague']) {
    const dir = path.join(REPO, 'baseline-kit', 'specs-input', set);
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
      const copy = JSON.parse(read(path.join(dir, f)));
      const extra = Object.keys(copy).filter((k) => !['requirement', 'testData', 'expectedOutcomes'].includes(k));
      const spec = JSON.parse(read(path.join(REPO, 'web-test-agent', 'experiments', 'specs', set, f)));
      if (extra.length || copy.requirement !== spec.requirement || copy.testData !== spec.testData) throw new Error(`${set}/${f}: not a stripped copy of the frozen spec`);
      files.set(`specs-input/${set}/${f}`, JSON.stringify(copy, null, 2) + '\n');
    }
  }
  const page = fs.readFileSync(path.join(REPO, 'web-test-agent', 'demo-site', 'index.html'));
  files.set('app.dat', zlib.gzipSync(page, { level: 9 }).toString('base64') + '\n');
  const { version } = require(path.join(REPO, 'web-test-agent', 'node_modules', 'playwright', 'package.json'));
  files.set('package.json', JSON.stringify({ name: 'web-tests', private: true, scripts: { app: 'node app.js', test: 'node run.js' }, dependencies: { playwright: version } }, null, 2) + '\n');
  return files;
}

/** Words that would tell the writer how the study probes the app */
function leaks(files) {
  const ids = ['src/defects/catalog.ts', 'src/mutations/catalog.ts'].flatMap((f) =>
    [...fs.readFileSync(path.join(REPO, 'web-test-agent', f), 'utf-8').matchAll(/\bid:\s*'([a-z0-9_]+)'/g)].map((m) => m[1]).filter((id) => id.includes('_')),
  );
  if (ids.length < 40) throw new Error(`leak check: only ${ids.length} ids found in the catalogs, 40 or more expected`);
  const words = [...ids, 'defect', 'mutation', 'seeded', 'inject', 'healing', 'web-test-agent/'];
  const found = [];
  for (const [f, text] of files) {
    if (f === 'app.dat') continue;
    for (const w of words) if (text.toLowerCase().includes(w)) found.push(`${f}: "${w}"`);
  }
  return { found, checked: words.length };
}

function main() {
  const files = buildFiles();
  const { found, checked } = leaks(files);
  if (found.length) throw new Error(`study words in the pack:\n  ${found.join('\n  ')}`);
  const out = path.join(REPO, 'baseline-kit', NAME);
  if (fs.existsSync(out)) {
    const present = fs.readdirSync(out, { recursive: true }).map((f) => String(f).replace(/\\/g, '/')).filter((f) => fs.statSync(path.join(out, f)).isFile());
    const foreign = present.filter((f) => !files.has(f));
    if (foreign.length) throw new Error(`${out} has files this tool did not write (${foreign.slice(0, 3).join(', ')}): move them away first`);
    fs.rmSync(out, { recursive: true });
  }
  for (const [f, text] of files) {
    fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
    fs.writeFileSync(path.join(out, f), text);
  }
  const zip = `${out}.zip`;
  fs.rmSync(zip, { force: true });
  // Windows' own tar writes zip files; Git's GNU tar does not
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'bsdtar';
  execFileSync(tar, ['-a', '-c', '-f', zip, '-C', path.dirname(out), NAME]);
  console.log(`${files.size} files, ${checked} study words checked, none readable\n${out}\n${zip} (${Math.round(fs.statSync(zip).size / 1024)} KB)`);
}

if (require.main === module) {
  try { main(); } catch (err) { console.error(`make-writer-pack: ${err.message}`); process.exit(1); }
}
module.exports = { buildFiles, leaks };
