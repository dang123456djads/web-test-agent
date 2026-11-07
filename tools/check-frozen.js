#!/usr/bin/env node
'use strict';
// ============================================================
// tools/check-frozen.js – check the frozen files of the RQ3 plan.
//   node tools/check-frozen.js            (from the repository root)
// Reads the hash table of web-test-agent/docs/rq3-analysis-plan.md (section 8):
// for each file, the LAST-listed row is the effective one; rows of older plan
// versions (v1, v1.1) and the plan itself are skipped. Each file's SHA-256 is
// computed on its content with CRLF -> LF. Prints one line per file and the
// count; exit 0 only when every effective row matches (22 rows as of plan v1.3).
// Read-only: it changes nothing.
// ============================================================

const fs = require('fs');
const path = require('path');
const { parsePlanHashes, sha256Lf } = require('./orchestrator/lib/frozen');

const PROJECT = path.resolve(__dirname, '..', 'web-test-agent');
const PLAN = 'docs/rq3-analysis-plan.md';

const rows = parsePlanHashes(fs.readFileSync(path.join(PROJECT, PLAN), 'utf-8'), PLAN);
let bad = 0;
for (const [file, want] of rows) {
  const abs = path.join(PROJECT, file);
  const got = fs.existsSync(abs) ? sha256Lf(fs.readFileSync(abs, 'utf-8')) : 'missing';
  const ok = got === want;
  if (!ok) bad++;
  console.log(`${ok ? 'MATCH   ' : 'MISMATCH'} ${file}`);
}
console.log(`effective rows: ${rows.size}, mismatches: ${bad}`);
process.exit(bad ? 1 : 0);
