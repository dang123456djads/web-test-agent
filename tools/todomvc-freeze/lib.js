'use strict';
// Shared helpers of the TodoMVC freeze tools (RQ1 second app). Plain Node, no dependencies.
// Hash rule (same as tools/check-frozen.js): SHA-256 of the content with CRLF -> LF for text files;
// a file with a NUL byte is binary and is hashed as raw bytes. Table rows use repository-root-relative
// paths (the set includes tools/research/check-todomvc-specs.js, outside web-test-agent/).

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const FREEZE_DOC = 'web-test-agent/docs/rq1-todomvc-freeze-v1.md';
const TAG = 'rq1-todomvc-freeze-v1';
const SPEC_DIR = 'web-test-agent/experiments/specs/todomvc';
const APP_DIR = 'web-test-agent/apps/todomvc';
const FIXED_FILES = ['tools/research/check-todomvc-specs.js', 'web-test-agent/apps/serve-todomvc.js'];

const toPosix = (p) => p.split(path.sep).join('/');

function isBinary(buf) {
  return buf.includes(0);
}

/** SHA-256 hex of a file: text with CRLF -> LF, binary as raw bytes */
function hashFile(abs) {
  const buf = fs.readFileSync(abs);
  const h = crypto.createHash('sha256');
  if (isBinary(buf)) h.update(buf);
  else h.update(buf.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
  return h.digest('hex');
}

function walk(absDir) {
  const out = [];
  for (const e of fs.readdirSync(absDir, { withFileTypes: true })) {
    const abs = path.join(absDir, e.name);
    if (e.isDirectory()) out.push(...walk(abs));
    else if (e.isFile()) out.push(abs);
  }
  return out;
}

/**
 * The frozen set, repo-relative and sorted: the spec JSON files, the non-frozen checker, every file
 * under apps/todomvc/ (licence and SOURCE.md included) and the server. Throws when an expected part is absent.
 */
function freezeSet(root) {
  const specAbs = path.join(root, SPEC_DIR);
  const appAbs = path.join(root, APP_DIR);
  for (const d of [specAbs, appAbs]) if (!fs.existsSync(d)) throw new Error(`missing folder: ${toPosix(path.relative(root, d))}`);
  const specs = fs.readdirSync(specAbs).filter((f) => f.endsWith('.json')).map((f) => `${SPEC_DIR}/${f}`);
  const app = walk(appAbs).map((a) => toPosix(path.relative(root, a)));
  for (const f of FIXED_FILES) if (!fs.existsSync(path.join(root, f))) throw new Error(`missing file: ${f}`);
  for (const need of [`${APP_DIR}/LICENSE.md`, `${APP_DIR}/SOURCE.md`]) if (!app.includes(need)) throw new Error(`missing file: ${need}`);
  return { specs: specs.sort(), files: [...new Set([...specs, ...FIXED_FILES, ...app])].sort() };
}

/** Effective rows of a freeze document: Map(path -> sha256); for a path listed twice the last row wins */
function parseRows(text) {
  const rows = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\|\s*`([^`]+)`[^|]*\|\s*`([0-9a-f]{64})`/.exec(line);
    if (m) {
      rows.delete(m[1]);
      rows.set(m[1], m[2]);
    }
  }
  return rows;
}

/** Compare rows with the files under root: [{ file, want, got, ok }] ('missing' when the file is absent) */
function checkRows(root, rows) {
  return [...rows].map(([file, want]) => {
    const abs = path.join(root, file);
    const got = fs.existsSync(abs) ? hashFile(abs) : 'missing';
    return { file, want, got, ok: got === want };
  });
}

function renderTable(root, files) {
  const lines = ['| File (repository root) | SHA-256 (CRLF -> LF) |', '|---|---|'];
  for (const f of files) lines.push(`| \`${f}\` | \`${hashFile(path.join(root, f))}\` |`);
  return lines.join('\n');
}

module.exports = { FREEZE_DOC, TAG, SPEC_DIR, APP_DIR, FIXED_FILES, hashFile, freezeSet, parseRows, checkRows, renderTable, toPosix };
