#!/usr/bin/env node
'use strict';
// Checks the TodoMVC freeze (rq1-todomvc-freeze-v1). Read-only.
//   node tools/todomvc-freeze/check-todomvc-frozen.js [--root <repo root>]
// Without web-test-agent/docs/rq1-todomvc-freeze-v1.md: prints "no freeze file yet", exit 0.
// With it: recomputes the hash of every effective row (last row wins), prints one line per file and
// "rows: N, mismatches: M"; exit 1 only when M > 0. Independent of tools/check-frozen.js.

const fs = require('fs');
const path = require('path');
const { FREEZE_DOC, parseRows, checkRows } = require('./lib');

function run(root, log = console.log) {
  const doc = path.join(root, FREEZE_DOC);
  if (!fs.existsSync(doc)) {
    log(`todomvc freeze: no freeze file yet (${FREEZE_DOC})`);
    return 0;
  }
  const results = checkRows(root, parseRows(fs.readFileSync(doc, 'utf8')));
  for (const r of results) log(`${r.ok ? 'MATCH   ' : 'MISMATCH'} ${r.file}${r.ok ? '' : r.got === 'missing' ? ' (missing)' : ''}`);
  const bad = results.filter((r) => !r.ok).length;
  log(`rows: ${results.length}, mismatches: ${bad}`);
  return bad > 0 ? 1 : 0;
}

if (require.main === module) {
  const i = process.argv.indexOf('--root');
  const root = path.resolve(i >= 0 ? process.argv[i + 1] : path.join(__dirname, '..', '..'));
  process.exit(run(root));
}

module.exports = { run };
