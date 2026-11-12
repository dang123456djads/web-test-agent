#!/usr/bin/env node
'use strict';
// ============================================================
// Acceptance checker for report-only worker tasks. Every expected item must appear in the report on
// ONE line that also carries a verdict word and a reason (and, with --require-ref, a file:line reference).
// Items come from exactly one source:
//   --dir <folder> [--ext .ts]              file names in a folder
//   --headings <file.md> [--level 3]         markdown headings of that level
//   --audit-json <npm-audit.json>            package names of `npm audit --json` (v7+ "vulnerabilities")
// Common options:
//   --report <file.md>  --words a,b,c  [--require-ref]  [--min-reason-chars 15]
// Exit 0 = all listed; 1 = missing items printed; 2 = usage error.
// ============================================================
const fs = require('fs');

function parse(argv) {
  const o = { report: null, dir: null, ext: '.ts', headings: null, level: 3, auditJson: null, words: null, requireRef: false, minReason: 15 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    if (k === '--report') o.report = v();
    else if (k === '--dir') o.dir = v();
    else if (k === '--ext') o.ext = v();
    else if (k === '--headings') o.headings = v();
    else if (k === '--level') o.level = Number(v());
    else if (k === '--audit-json') o.auditJson = v();
    else if (k === '--words') o.words = v().split(',').map((w) => w.trim()).filter(Boolean);
    else if (k === '--require-ref') o.requireRef = true;
    else if (k === '--min-reason-chars') o.minReason = Number(v());
    else throw new Error(`unknown option ${k}`);
  }
  const sources = [o.dir, o.headings, o.auditJson].filter(Boolean).length;
  if (!o.report || !o.words?.length || sources !== 1) throw new Error('usage: --report <md> --words a,b (--dir <d> | --headings <md> | --audit-json <json>) [--require-ref]');
  return o;
}

function items(o) {
  if (o.dir) return fs.readdirSync(o.dir).filter((f) => f.endsWith(o.ext)).sort();
  if (o.headings) {
    const re = new RegExp(`^${'#'.repeat(o.level)}\\s+(.+?)\\s*$`);
    return fs.readFileSync(o.headings, 'utf-8').split(/\r?\n/).map((l) => (l.match(re) ?? [])[1]).filter(Boolean);
  }
  const j = JSON.parse(fs.readFileSync(o.auditJson, 'utf-8'));
  return Object.keys(j.vulnerabilities ?? {}).sort();
}

function check(o) {
  if (!fs.existsSync(o.report)) return { total: 0, missing: [`report missing: ${o.report}`] };
  const lines = fs.readFileSync(o.report, 'utf-8').split(/\r?\n/);
  const wordRe = new RegExp(`\\b(${o.words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'i');
  const refRe = /[\w./-]+\.(ts|tsx|js|json|md):\d+/;
  const missing = [];
  const list = items(o);
  for (const it of list) {
    const line = lines.find((l) => l.includes(it) && wordRe.test(l) && (!o.requireRef || refRe.test(l)));
    if (!line) {
      missing.push(`${it}: no line with the item, one of [${o.words.join(', ')}]${o.requireRef ? ' and a file:line reference' : ''}`);
      continue;
    }
    const rest = line.replace(it, '').replace(wordRe, '').replace(refRe, '').replace(/[|`*\s:-]+/g, ' ').trim();
    if (rest.length < o.minReason) missing.push(`${it}: verdict without a reason (< ${o.minReason} chars)`);
  }
  return { total: list.length, missing };
}

if (require.main === module) {
  try {
    const o = parse(process.argv.slice(2));
    const r = check(o);
    console.log(`items: ${r.total}; listed with a verdict and a reason: ${r.total - r.missing.length}`);
    for (const m of r.missing) console.log(`  MISSING ${m}`);
    console.log(r.missing.length ? 'report check: FAILED' : 'report check: passed');
    process.exit(r.missing.length ? 1 : 0);
  } catch (e) {
    console.error(`check-report-items: ${e.message}`);
    process.exit(2);
  }
}

module.exports = { parse, items, check };
