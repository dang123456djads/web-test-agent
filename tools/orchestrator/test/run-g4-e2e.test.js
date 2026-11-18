'use strict';
// Stub tests for tools/orchestrator/tasks/context/run-g4-e2e.js: fake build / e2e, real temp dist folder.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { main, DEFAULT_CMD } = require('../tasks/context/run-g4-e2e');

function setup(exits) {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'g4-dist-'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<html></html>');
  const ran = [];
  const d = {
    run: (cmd, args) => {
      ran.push([cmd, ...args].join(' '));
      return exits[ran.length - 1] ?? 0;
    },
    exists: (p) => (p.endsWith('node_modules') ? true : fs.existsSync(p)),
    rm: (p) => fs.rmSync(p, { recursive: true, force: true }),
    log: () => {},
  };
  return { dist, ran, d };
}

test('dist is removed and the e2e exit code is returned when the e2e FAILS', () => {
  const { dist, ran, d } = setup([0, 1]); // build ok, e2e fails
  assert.equal(main([], d, dist), 1);
  assert.equal(fs.existsSync(dist), false);
  assert.deepEqual(ran, ['npm run web:build', DEFAULT_CMD.join(' ')]);
});

test('dist is removed when the e2e passes; a custom command after -- is run instead', () => {
  const { dist, ran, d } = setup([0, 0]);
  assert.equal(main(['--cwd', '.', '--', 'node', 'tools/orchestrator/smoke/check-mutant.js', '--x'], d, dist), 0);
  assert.equal(fs.existsSync(dist), false);
  assert.equal(ran[1], 'node tools/orchestrator/smoke/check-mutant.js --x');
});

test('a failing UI build skips the e2e, removes dist and returns the build exit code', () => {
  const { dist, ran, d } = setup([7]);
  assert.equal(main([], d, dist), 7);
  assert.equal(fs.existsSync(dist), false);
  assert.equal(ran.length, 1);
});

test('dist is removed even when the command throws', () => {
  const { dist, d } = setup([0]);
  d.run = (cmd, args) => {
    if (args.includes('web:build')) return 0;
    throw new Error('spawn crashed');
  };
  assert.throws(() => main([], d, dist), /spawn crashed/);
  assert.equal(fs.existsSync(dist), false);
});

test('real runner: a node command keeps an argument with spaces intact (no shell)', () => {
  const real = require('../tasks/context/run-g4-e2e');
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'g4-dist-real-'));
  const out = path.join(os.tmpdir(), `g4-arg-${process.pid}.txt`);
  // the REAL run() for the node command; only the UI build is faked
  const d = { ...real.realDeps, exists: () => true, log: () => {}, run: (cmd, args, cwd) => (args.includes('web:build') ? 0 : real.realDeps.run(cmd, args, cwd)) };
  const script = `require('fs').writeFileSync(${JSON.stringify(out)}, process.argv[1])`;
  const code = real.main(['--cwd', '.', '--', 'node', '-e', script, 'job.result.cases[idx] = completed;'], d, dist);
  assert.equal(code, 0);
  assert.equal(fs.readFileSync(out, 'utf-8'), 'job.result.cases[idx] = completed;');
  assert.equal(fs.existsSync(dist), false);
  assert.ok(real.DIST.split(path.sep).join('/').endsWith('web-test-agent/src/server/public/dist'));
  fs.rmSync(out, { force: true });
});
