#!/usr/bin/env node
'use strict';
// ============================================================
// G4 acceptance wrapper (option a: no change to lib/verify.js).
// The browser e2e needs the dashboard UI built into web-test-agent/src/server/public/dist, which is
// git-ignored; the runner rejects ignored leftovers. So this wrapper:
//   1. installs web/ deps if web/node_modules is missing (node_modules leftovers are allowed by verify);
//   2. builds the UI (npm run web:build);
//   3. runs the command (default: the G4 e2e with jest);
//   4. ALWAYS deletes the declared dist folder in a finally block;
//   5. exits with the command's exit code (or the build's, when the build fails).
// Usage (repo root):
//   node tools/orchestrator/tasks/context/run-g4-e2e.js [--cwd <dir rel. to repo>] [-- <command> <args...>]
// ============================================================
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..', '..', '..');
const WTA = path.join(REPO, 'web-test-agent');
const DIST = path.join(WTA, 'src', 'server', 'public', 'dist');
// The default suite ignores the UI e2e; jest.ui-e2e.config.ts selects exactly that file. The JSON result is read
// back so the run fails unless jest reports exactly EXPECTED_TESTS tests, all passed.
const RESULT_FILE = path.join(os.tmpdir(), 'run-g4-e2e-result.json');
const EXPECTED_TESTS = 2;
const DEFAULT_CMD = ['npx', 'jest', '-c', 'jest.ui-e2e.config.ts', '--runInBand', '--json', '--outputFile', RESULT_FILE];

function parse(argv) {
  const sep = argv.indexOf('--');
  const opts = sep < 0 ? argv : argv.slice(0, sep);
  const cmd = sep < 0 ? DEFAULT_CMD : argv.slice(sep + 1);
  let cwd = WTA;
  for (let i = 0; i < opts.length; i++) {
    if (opts[i] === '--cwd') cwd = path.resolve(REPO, opts[++i]);
    else throw new Error(`unknown option ${opts[i]}`);
  }
  if (!cmd.length) throw new Error('empty command after --');
  return { cwd, cmd };
}

const realDeps = {
  // `node ...` runs without a shell so arguments with spaces (mutant find / replace strings) stay intact;
  // npm / npx need a shell on Windows (.cmd shims) and get no such arguments here.
  run: (cmd, args, cwd) =>
    (cmd === 'node'
      ? spawnSync(process.execPath, args, { cwd, stdio: 'inherit', shell: false })
      : spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' })
    ).status ?? 1,
  exists: (p) => fs.existsSync(p),
  rm: (p) => fs.rmSync(p, { recursive: true, force: true }),
  log: (s) => console.log(`[run-g4-e2e] ${s}`),
};

function main(argv, d = realDeps, dist = DIST) {
  const { cwd, cmd } = parse(argv);
  let code = 1;
  try {
    if (!d.exists(path.join(WTA, 'web', 'node_modules'))) {
      const c = d.run('npm', ['ci', '--prefix', 'web', '--no-audit', '--no-fund'], WTA);
      if (c !== 0) {
        code = c;
        d.log(`npm ci for web/ failed (exit ${c})`);
        return code;
      }
    }
    const b = d.run('npm', ['run', 'web:build'], WTA);
    if (b !== 0) {
      code = b;
      d.log(`UI build failed (exit ${b}); the e2e was not run`);
      return code;
    }
    if (cmd === DEFAULT_CMD) fs.rmSync(RESULT_FILE, { force: true });
    code = d.run(cmd[0], cmd.slice(1), cwd);
    d.log(`command exited ${code}`);
    if (cmd === DEFAULT_CMD && code === 0) {
      let r = null;
      try {
        r = JSON.parse(fs.readFileSync(RESULT_FILE, 'utf-8'));
      } catch {
        /* no result file */
      }
      const ok = r && r.numTotalTests === EXPECTED_TESTS && r.numPassedTests === EXPECTED_TESTS && r.numFailedTests === 0;
      d.log(`jest reported ${r ? `${r.numPassedTests}/${r.numTotalTests} passed` : 'no result file'} (expected ${EXPECTED_TESTS}/${EXPECTED_TESTS})`);
      if (!ok) code = 1;
    }
    return code;
  } finally {
    d.rm(dist);
    d.log(`removed ${path.relative(REPO, dist).replace(/\\/g, '/')}: ${!d.exists(dist)}`);
  }
}

if (require.main === module) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`run-g4-e2e: ${e.message}`);
    try {
      fs.rmSync(DIST, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
    process.exit(2);
  }
}

module.exports = { main, parse, realDeps, DIST, DEFAULT_CMD, RESULT_FILE, EXPECTED_TESTS };
