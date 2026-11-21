'use strict';
// Tests of tools/check-frozen.js (the additive addendum check of plan addendum v1.4).
//   node --test tools/test/check-frozen.test.js
// Each case builds a throwaway tree <tmp>/tools/... + <tmp>/web-test-agent/... and runs the script there, so the
// real repository is only read. fixtures/check-frozen.v1.3.js is a byte copy of the script before the change.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { sha256Lf } = require('../orchestrator/lib/frozen');

const TOOLS = path.resolve(__dirname, '..');
const NEW = path.join(TOOLS, 'check-frozen.js');
const OLD = path.join(__dirname, 'fixtures', 'check-frozen.v1.3.js');

/** <tmp>/tools/{check-frozen.js, orchestrator/lib/{frozen,git}.js} + <tmp>/web-test-agent/{plan, files} */
function tree({ script, files, planRows, freezeRows }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chk-frozen-'));
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  w('tools/check-frozen.js', fs.readFileSync(script));
  for (const f of ['frozen.js', 'git.js']) w(`tools/orchestrator/lib/${f}`, fs.readFileSync(path.join(TOOLS, 'orchestrator', 'lib', f)));
  for (const [rel, text] of Object.entries(files)) w(`web-test-agent/${rel}`, text);
  const row = ([rel, hash]) => `| \`${rel}\` (note) | \`${hash}\` |`;
  w('web-test-agent/docs/rq3-analysis-plan.md', ['# plan', '', '| File | SHA-256 |', '|---|---|', ...planRows.map(row), ''].join('\n'));
  if (freezeRows) w('web-test-agent/docs/rq3-baseline-freeze-v1.md', ['# freeze', '', '| File | SHA-256 |', '|---|---|', ...freezeRows.map(row), ''].join('\n'));
  return root;
}

const run = (root) => {
  const r = spawnSync(process.execPath, [path.join(root, 'tools', 'check-frozen.js')], { encoding: 'utf-8' });
  return { stdout: r.stdout, code: r.status };
};

const A = 'export const a = 1;\n';
const B = 'module.exports = 2;\r\n';
const h = (t) => sha256Lf(t);

const CASES = {
  'all match, no freeze file': { files: { 'src/a.ts': A }, planRows: [['src/a.ts', h(A)]] },
  'plan mismatch, no freeze file': { files: { 'src/a.ts': A + '//x\n' }, planRows: [['src/a.ts', h(A)]] },
  'all match, freeze file matches': { files: { 'src/a.ts': A, 'experiments/baseline-independent/m.js': B }, planRows: [['src/a.ts', h(A)]], freezeRows: [['experiments/baseline-independent/m.js', h(B)]] },
  'plan match, freeze mismatch and a missing module': { files: { 'src/a.ts': A, 'experiments/baseline-independent/m.js': B + '//changed\n' }, planRows: [['src/a.ts', h(A)]], freezeRows: [['experiments/baseline-independent/m.js', h(B)], ['experiments/baseline-independent/gone.js', h(B)]] },
  'plan mismatch, freeze matches': { files: { 'src/a.ts': 'other\n', 'experiments/baseline-independent/m.js': B }, planRows: [['src/a.ts', h(A)]], freezeRows: [['experiments/baseline-independent/m.js', h(B)]] },
};

for (const [name, c] of Object.entries(CASES)) {
  test(`old lines are byte-identical and the exit code is unchanged: ${name}`, () => {
    const oldRoot = tree({ ...c, script: OLD });
    const newRoot = tree({ ...c, script: NEW });
    try {
      const o = run(oldRoot);
      const n = run(newRoot);
      assert.ok(n.stdout.startsWith(o.stdout), `new output must start with the old output byte for byte\nOLD:\n${o.stdout}\nNEW:\n${n.stdout}`);
      const freezeMismatch = /^addendum rows: \d+, mismatches: [1-9]/m.test(n.stdout);
      assert.equal(n.code, freezeMismatch ? 1 : o.code, freezeMismatch ? 'a freeze mismatch exits 1' : 'exit code unchanged');
      const extra = n.stdout.slice(o.stdout.length);
      assert.match(extra, /addendum rows: /);
    } finally {
      fs.rmSync(oldRoot, { recursive: true, force: true });
      fs.rmSync(newRoot, { recursive: true, force: true });
    }
  });
}

test('addendum lines: absent file, matching rows, mismatching and missing rows', () => {
  const roots = [];
  try {
    const out = (c) => {
      const r = tree({ ...c, script: NEW });
      roots.push(r);
      return run(r).stdout.trimEnd().split(/\r?\n/);
    };
    assert.deepEqual(out(CASES['all match, no freeze file']).slice(-2), ['effective rows: 1, mismatches: 0', 'addendum rows: 0 (no freeze file yet)']);
    assert.deepEqual(out(CASES['all match, freeze file matches']).slice(-2), ['addendum MATCH    experiments/baseline-independent/m.js', 'addendum rows: 1, mismatches: 0']);
    assert.deepEqual(out(CASES['plan match, freeze mismatch and a missing module']).slice(-3), [
      'addendum MISMATCH experiments/baseline-independent/m.js',
      'addendum MISMATCH experiments/baseline-independent/gone.js',
      'addendum rows: 2, mismatches: 2',
    ]);
  } finally {
    for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
  }
});

test('the real repository: the old per-file lines and the effective-rows line come first, the addendum lines last', () => {
  const real = spawnSync(process.execPath, [NEW], { encoding: 'utf-8', cwd: path.resolve(TOOLS, '..') });
  const lines = real.stdout.trimEnd().split(/\r?\n/);
  const at = lines.findIndex((l) => /^effective rows: /.test(l));
  assert.ok(at > 0);
  assert.ok(lines.slice(0, at).every((l) => /^(MATCH   |MISMATCH) /.test(l)));
  assert.equal(lines.length, at + 1 + (lines.slice(at + 1).filter((l) => /^addendum (MATCH|MISMATCH)/.test(l)).length) + 1);
  assert.match(lines[lines.length - 1], /^addendum rows: /);
});

test('the fixture is the pre-change script (it has no addendum code)', () => {
  const old = fs.readFileSync(OLD, 'utf-8');
  assert.doesNotMatch(old, /addendum/);
  assert.ok(fs.readFileSync(NEW, 'utf-8').startsWith(old.slice(0, old.indexOf("process.exit(bad ? 1 : 0);"))), 'the new script keeps every old line before the exit, in order');
});

test('exit code: no freeze file -> as before; freeze file matching -> 0; one tampered module -> 1', () => {
  const roots = [];
  const go = (c) => {
    const r = tree({ ...c, script: NEW });
    roots.push(r);
    return run(r);
  };
  try {
    const none = go(CASES['all match, no freeze file']);
    assert.equal(none.code, 0);
    assert.match(none.stdout, /addendum rows: 0 \(no freeze file yet\)\n$/);
    assert.equal(go(CASES['plan mismatch, no freeze file']).code, 1, 'plan mismatch alone still exits 1');
    const ok = go(CASES['all match, freeze file matches']);
    assert.equal(ok.code, 0);
    assert.match(ok.stdout, /addendum rows: 1, mismatches: 0\n$/);
    const tampered = go({ files: { 'src/a.ts': A, 'experiments/baseline-independent/m.js': B + '// tampered\n' }, planRows: [['src/a.ts', h(A)]], freezeRows: [['experiments/baseline-independent/m.js', h(B)]] });
    assert.equal(tampered.code, 1);
    assert.match(tampered.stdout, /effective rows: 1, mismatches: 0\naddendum MISMATCH experiments\/baseline-independent\/m\.js\naddendum rows: 1, mismatches: 1\n$/);
  } finally {
    for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
  }
});
