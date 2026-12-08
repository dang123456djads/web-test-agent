'use strict';
// node --test tools/todomvc-freeze/test/todomvc-freeze.test.js
// Every case builds its own fixture repository in a temp folder; the real repository is never touched.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { FREEZE_DOC, hashFile, freezeSet, parseRows } = require('../lib');
const { buildProposal, insideDocs, main } = require('../freeze');
const { run } = require('../check-todomvc-frozen');

const FILES = {
  'web-test-agent/experiments/specs/todomvc/add-complete.json': '{ "id": "add-complete" }\n',
  'web-test-agent/experiments/specs/todomvc/routing.json': '{ "id": "routing" }\n',
  'web-test-agent/experiments/specs/todomvc/README.md': '# not a spec\n',
  'tools/research/check-todomvc-specs.js': '// checker\n',
  'web-test-agent/apps/serve-todomvc.js': '// server\n',
  'web-test-agent/apps/todomvc/LICENSE.md': 'MIT\n',
  'web-test-agent/apps/todomvc/SOURCE.md': 'source\n',
  'web-test-agent/apps/todomvc/index.html': '<html></html>\n',
  'web-test-agent/apps/todomvc/js/app.js': 'var a = 1;\n',
};

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'todomvc-freeze-'));
  for (const [f, body] of Object.entries(FILES)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), body);
  }
  return root;
}

/** Write the freeze document from the proposal, as the author would */
function freezeDoc(root) {
  const doc = path.join(root, FREEZE_DOC);
  fs.mkdirSync(path.dirname(doc), { recursive: true });
  fs.writeFileSync(doc, buildProposal(root, '2026-12-08'));
  return doc;
}

function check(root) {
  const lines = [];
  const code = run(root, (l) => lines.push(l));
  return { code, lines, summary: lines[lines.length - 1] };
}

test('the freeze set holds the spec JSON files, checker, server and every app file (not the README)', () => {
  const root = fixture();
  const { specs, files } = freezeSet(root);
  assert.deepStrictEqual(specs, [
    'web-test-agent/experiments/specs/todomvc/add-complete.json',
    'web-test-agent/experiments/specs/todomvc/routing.json',
  ]);
  assert.strictEqual(files.length, 8);
  assert.ok(files.includes('web-test-agent/apps/todomvc/js/app.js'));
  assert.ok(!files.some((f) => f.endsWith('README.md')));
});

test('no freeze file: "no freeze file yet", exit 0', () => {
  const r = check(fixture());
  assert.strictEqual(r.code, 0);
  assert.match(r.summary, /no freeze file yet/);
});

test('matching table: rows 8, mismatches 0, exit 0', () => {
  const root = fixture();
  freezeDoc(root);
  const r = check(root);
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.summary, 'rows: 8, mismatches: 0');
});

test('one changed file: mismatches 1, exit 1, the file is named', () => {
  const root = fixture();
  freezeDoc(root);
  fs.appendFileSync(path.join(root, 'web-test-agent/experiments/specs/todomvc/routing.json'), ' ');
  const r = check(root);
  assert.strictEqual(r.code, 1);
  assert.strictEqual(r.summary, 'rows: 8, mismatches: 1');
  assert.ok(r.lines.includes('MISMATCH web-test-agent/experiments/specs/todomvc/routing.json'));
});

test('CRLF vs LF: the same text with CRLF line ends still matches', () => {
  const root = fixture();
  freezeDoc(root);
  const f = path.join(root, 'web-test-agent/apps/todomvc/index.html');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/\n/g, '\r\n'));
  assert.ok(fs.readFileSync(f).includes(Buffer.from('\r\n')));
  const r = check(root);
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.summary, 'rows: 8, mismatches: 0');
});

test('missing file: counted as a mismatch and marked (missing)', () => {
  const root = fixture();
  freezeDoc(root);
  fs.unlinkSync(path.join(root, 'web-test-agent/apps/todomvc/SOURCE.md'));
  const r = check(root);
  assert.strictEqual(r.code, 1);
  assert.strictEqual(r.summary, 'rows: 8, mismatches: 1');
  assert.ok(r.lines.includes('MISMATCH web-test-agent/apps/todomvc/SOURCE.md (missing)'));
});

test('last row wins: a later row for the same path replaces the earlier one', () => {
  const root = fixture();
  const doc = freezeDoc(root);
  const f = 'web-test-agent/apps/serve-todomvc.js';
  fs.appendFileSync(doc, `\n| \`${f}\` | \`${'0'.repeat(64)}\` |\n`);
  assert.strictEqual(parseRows(fs.readFileSync(doc, 'utf8')).get(f), '0'.repeat(64));
  const r = check(root);
  assert.strictEqual(r.code, 1);
  assert.strictEqual(r.summary, 'rows: 8, mismatches: 1');
});

test('binary files are hashed as raw bytes (no CRLF normalisation)', () => {
  const root = fixture();
  const f = path.join(root, 'web-test-agent/apps/todomvc/icon.bin');
  const bytes = Buffer.from([0, 13, 10, 1]);
  fs.writeFileSync(f, bytes);
  assert.strictEqual(hashFile(f), crypto.createHash('sha256').update(bytes).digest('hex'));
});

test('freeze.js prints the table and the commit/tag commands, writes only the scratch file, refuses docs/', () => {
  const root = fixture();
  const out = path.join(root, 'web-test-agent', 'scratch', 'proposal.md');
  const orig = process.stdout.write;
  const logs = [];
  const origLog = console.log;
  process.stdout.write = (s) => { logs.push(String(s)); return true; };
  console.log = (s) => logs.push(String(s));
  try {
    main(['--root', root, '--out', out]);
  } finally {
    process.stdout.write = orig;
    console.log = origLog;
  }
  const text = fs.readFileSync(out, 'utf8');
  assert.match(text, /git tag rq1-todomvc-freeze-v1/);
  assert.match(text, /git commit -m/);
  assert.strictEqual(parseRows(text).size, 8);
  assert.ok(logs.join('').includes('nothing was committed or tagged'));
  assert.ok(!fs.existsSync(path.join(root, FREEZE_DOC)), 'freeze.js must not write the freeze document');
  assert.ok(insideDocs(path.join(root, 'web-test-agent', 'docs', 'x.md')));
  assert.throws(() => main(['--root', root, '--out', path.join(root, 'web-test-agent', 'docs', 'x.md')]), /docs folder/);
  assert.ok(!fs.existsSync(path.join(root, 'web-test-agent', 'docs')));
});

test('freeze set: a missing licence stops the proposal', () => {
  const root = fixture();
  fs.unlinkSync(path.join(root, 'web-test-agent/apps/todomvc/LICENSE.md'));
  assert.throws(() => freezeSet(root), /LICENSE\.md/);
});
