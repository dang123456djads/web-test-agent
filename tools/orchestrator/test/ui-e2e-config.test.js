'use strict';
// Guard: the dashboard UI browser e2e is NOT in the default jest suite, and its own config selects exactly it.
// Uses `jest --listTests` only (no browser, no build).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawnSync } = require('child_process');

const WTA = path.resolve(__dirname, '..', '..', '..', 'web-test-agent');
const E2E = 'testdata-ui-e2e.test.ts';
const list = (extra) => {
  const r = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['jest', ...extra, '--listTests'], { cwd: WTA, encoding: 'utf-8', shell: process.platform === 'win32', timeout: 120_000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.split(/\r?\n/).map((l) => l.trim()).filter((l) => /\.test\.ts$/.test(l));
};

test('default jest config does not list the UI e2e', () => {
  const files = list([]);
  assert.ok(files.length > 50, `default suite listed ${files.length} files`);
  assert.equal(files.filter((f) => f.endsWith(E2E)).length, 0);
});

test('jest.ui-e2e.config.ts lists exactly the UI e2e file', () => {
  const files = list(['-c', 'jest.ui-e2e.config.ts']);
  assert.equal(files.length, 1, files.join('\n'));
  assert.ok(files[0].endsWith(path.join('tests', 'e2e', E2E)) || files[0].endsWith(`tests/e2e/${E2E}`));
});
