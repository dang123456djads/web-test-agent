'use strict';
// node --test tools/agy-bridge/test/node-check-mutant.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCRIPT = path.resolve(__dirname, '..', 'node-check-mutant.js');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ncm-'));
  fs.writeFileSync(path.join(root, 'add.js'), 'module.exports = (a, b) => a + b;\n');
  fs.writeFileSync(path.join(root, 'add.test.js'), "const test = require('node:test');\nconst assert = require('node:assert');\nconst add = require('./add');\ntest('adds', () => assert.equal(add(2, 3), 5));\n");
  return root;
}
const run = (root, find, replace) => spawnSync(process.execPath, [SCRIPT, '--file', 'add.js', '--find', find, '--replace', replace, '--test', 'add.test.js'], { cwd: root, encoding: 'utf-8' });

test('a killed mutant passes, a surviving one fails, the source is restored byte for byte', () => {
  const root = fixture();
  try {
    const before = fs.readFileSync(path.join(root, 'add.js'));
    const killed = run(root, 'a + b', 'a - b');
    assert.equal(killed.status, 0, killed.stdout);
    assert.match(killed.stdout, /mutant was killed/);
    const survived = run(root, 'module.exports', 'module.exports /* same */');
    assert.equal(survived.status, 1);
    assert.match(survived.stdout, /mutant survived/);
    assert.ok(fs.readFileSync(path.join(root, 'add.js')).equals(before));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('refuses text that does not occur exactly once, and a test that fails on the real code', () => {
  const root = fixture();
  try {
    assert.match(run(root, 'nothing here', 'x').stdout, /occurs 0 time/);
    fs.writeFileSync(path.join(root, 'add.test.js'), "require('node:test')('x', () => { throw new Error('no'); });\n");
    assert.match(run(root, 'a + b', 'a - b').stdout, /does not pass on the real/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the file states why it passes the team-agy gate', () => {
  const src = fs.readFileSync(SCRIPT, 'utf-8');
  assert.match(src, /passes it because its file name contains that string/);
  assert.match(src, /398e362877e1b365ef0fba3c319ea428c13e54a7ae9e759704bee47a2d8d83ab/);
});
