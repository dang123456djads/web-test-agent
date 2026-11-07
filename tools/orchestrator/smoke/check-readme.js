#!/usr/bin/env node
'use strict';
// ============================================================
// Acceptance check of task T-003-readme (run by the orchestrator in the worktree,
// from the repository root):  node tools/orchestrator/smoke/check-readme.js
// Checks web-test-agent/README.md:
//   1. no "Anthropic" and no "Claude API" (any case)
//   2. mentions "Gemini"
//   3. every `npm run <name>` it mentions exists in web-test-agent/package.json scripts
//   4. every markdown link target and every relative file path in backticks exists in
//      the repository (resolved from web-test-agent/, then from the repo root), or is a
//      git-ignored runtime path (e.g. .env, data/, reports/) – asked to git itself
//   5. at most 150 lines
// Prints every check; exit 0 only when all pass. Reads no secret.
// ============================================================

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = process.cwd();
const PROJECT = path.join(ROOT, 'web-test-agent');
const README = path.join(PROJECT, 'README.md');
const text = fs.readFileSync(README, 'utf-8');
const lines = text.split(/\r?\n/);
if (lines[lines.length - 1] === '') lines.pop();
const failures = [];
const fail = (m) => failures.push(m);

// 1-2. wording
for (const bad of [/anthropic/i, /claude api/i]) {
  const hit = lines.findIndex((l) => bad.test(l));
  if (hit >= 0) fail(`line ${hit + 1} contains ${bad}: ${lines[hit].trim().slice(0, 100)}`);
}
if (!/Gemini/.test(text)) fail('does not mention "Gemini"');

// 3. npm scripts
const scripts = Object.keys(JSON.parse(fs.readFileSync(path.join(PROJECT, 'package.json'), 'utf-8')).scripts ?? {});
const npmRuns = [...new Set([...text.matchAll(/npm run ([A-Za-z0-9:_.-]+)/g)].map((m) => m[1]))];
for (const s of npmRuns) if (!scripts.includes(s)) fail(`npm run ${s}: no such script in web-test-agent/package.json`);

// 4. paths and links
const isIgnored = (rel) => spawnSync('git', ['check-ignore', '-q', '--no-index', rel], { cwd: ROOT }).status === 0;
const exists = (p) => {
  const clean = p.replace(/[#?].*$/, '').replace(/\/$/, '');
  if (!clean) return true;
  for (const base of [PROJECT, ROOT]) {
    const abs = path.resolve(base, clean);
    if (!abs.startsWith(ROOT)) continue;
    if (fs.existsSync(abs)) return true;
    if (isIgnored(path.relative(ROOT, abs).replace(/\\/g, '/'))) return true;
  }
  return false;
};
const links = [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).filter((t) => !/^(https?:|mailto:|#)/i.test(t));
const looksLikePath = (t) =>
  !/\s/.test(t) && !/[<>*{}$|]/.test(t) && !/^(https?:|file:|--?|npm\b|npx\b|node\b)/.test(t) && !/:\d/.test(t) &&
  (/\//.test(t) || /\.(md|ts|tsx|js|json|html|txt|db|ya?ml)$/.test(t)) && /^[\w.@~/-]+$/.test(t);
const ticks = [...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1].trim()).filter(looksLikePath);
const checked = [...new Set([...links, ...ticks])];
for (const p of checked) if (!exists(p)) fail(`path or link does not exist in the repo: ${p}`);

// 5. length
if (lines.length > 150) fail(`${lines.length} lines (max 150)`);

console.log(`README.md: ${lines.length} lines; npm scripts mentioned: ${npmRuns.join(', ') || 'none'}`);
console.log(`paths/links checked (${checked.length}): ${checked.join(', ') || 'none'}`);
for (const f of failures) console.log(`FAIL ${f}`);
console.log(failures.length ? `README check: ${failures.length} failure(s)` : 'README check: all passed');
process.exit(failures.length ? 1 : 0);
