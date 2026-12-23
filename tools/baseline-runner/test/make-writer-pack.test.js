'use strict';
// node --test tools/baseline-runner/test/make-writer-pack.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { leaks } = require('../make-writer-pack');

test('a readable catalog id or study word is reported; the packed page is not scanned', () => {
  const r = leaks(new Map([['a.md', 'see counter_decrement_noop'], ['b.js', '// Mutation test'], ['app.dat', 'defect'], ['c.md', 'ok']]));
  assert.deepStrictEqual(r.found, ['a.md: "counter_decrement_noop"', 'b.js: "mutation"']);
});

test('the templates sent to the writer hold no study word', () => {
  const dir = path.join(__dirname, '..', 'writer-pack');
  const files = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => fs.statSync(path.join(dir, f)).isFile());
  assert.ok(files.length >= 5);
  assert.deepStrictEqual(leaks(new Map(files.map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf-8')]))).found, []);
});
