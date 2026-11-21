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

// ── Addendum (plan addendum v1.4, section 3): the hand-written baseline freeze table ──
// Added after the lines above, which stay byte-identical. Same row format and parser as the plan;
// paths relative to web-test-agent/. Reported on separate lines. Exit 1 also when this file exists and
// has a mismatch; without the file, or with no mismatch, output and exit code are as before.
const FREEZE = 'docs/rq3-baseline-freeze-v1.md';
const freezeAbs = path.join(PROJECT, FREEZE);
let addendumBad = 0;
if (fs.existsSync(freezeAbs)) {
  const extra = parsePlanHashes(fs.readFileSync(freezeAbs, 'utf-8'), FREEZE);
  let extraBad = 0;
  for (const [file, want] of extra) {
    const abs = path.join(PROJECT, file);
    const got = fs.existsSync(abs) ? sha256Lf(fs.readFileSync(abs, 'utf-8')) : 'missing';
    if (got !== want) extraBad++;
    console.log(`addendum ${got === want ? 'MATCH   ' : 'MISMATCH'} ${file}`);
  }
  console.log(`addendum rows: ${extra.size}, mismatches: ${extraBad}`);
  addendumBad = extraBad;
} else {
  console.log('addendum rows: 0 (no freeze file yet)');
}
process.exit(bad || addendumBad ? 1 : 0);
