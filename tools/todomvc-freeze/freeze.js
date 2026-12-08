#!/usr/bin/env node
'use strict';
// Proposes the freeze of the TodoMVC spec set (RQ1, rq1-todomvc-freeze-v1). Read-only on the repository:
// it prints a markdown hash table and the git commands the AUTHOR runs, and writes the same text to a
// scratch file. It never commits, never tags and never writes into a docs/ folder.
//   node tools/todomvc-freeze/freeze.js [--root <repo root>] [--out <scratch file>]
// Default --out: web-test-agent/scratch/todomvc-freeze-proposal.md

const fs = require('fs');
const path = require('path');
const { FREEZE_DOC, TAG, freezeSet, renderTable } = require('./lib');

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

/** True when abs lies inside a folder named "docs" (any level) */
function insideDocs(abs) {
  return path.resolve(abs).split(path.sep).includes('docs');
}

function buildProposal(root, date = new Date().toISOString().slice(0, 10)) {
  const { specs, files } = freezeSet(root);
  return [
    `# TodoMVC spec set: freeze ${TAG} (proposal of ${date})`,
    '',
    `Proposed content of \`${FREEZE_DOC}\`. Paths are relative to the repository root; hashes are SHA-256 of the`,
    'content with CRLF -> LF (raw bytes for binary files). For a path listed twice, the last row wins.',
    `Specs (${specs.length}): ${specs.map((s) => path.basename(s, '.json')).join(', ')}. Files: ${files.length}.`,
    '',
    renderTable(root, files),
    '',
    '## Commands for the author (not run by this tool)',
    '',
    '```',
    `# 1. save the section above (title, text and table) as ${FREEZE_DOC}`,
    'node tools/todomvc-freeze/check-todomvc-frozen.js   # expect "mismatches: 0"',
    `git add ${FREEZE_DOC}`,
    `git commit -m "freeze: TodoMVC spec set (${TAG})"`,
    `git tag ${TAG}`,
    '```',
    '',
  ].join('\n');
}

function main(argv) {
  const root = path.resolve(arg(argv, '--root') ?? path.join(__dirname, '..', '..'));
  const out = path.resolve(arg(argv, '--out') ?? path.join(root, 'web-test-agent', 'scratch', 'todomvc-freeze-proposal.md'));
  if (insideDocs(out)) throw new Error(`refusing to write into a docs folder: ${out}`);
  const text = buildProposal(root);
  process.stdout.write(text);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, text);
  console.log(`\n(proposal also written to ${out}; nothing was committed or tagged)`);
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`freeze.js: ${err.message}`);
    process.exit(2);
  }
}

module.exports = { buildProposal, insideDocs, main };
