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
const { spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..', '..', '..');
const WTA = path.join(REPO, 'web-test-agent');
const DIST = path.join(WTA, 'src', 'server', 'public', 'dist');
// jest.config.ts ignores this file in the default suite; the CLI flag replaces that ignore list for this run
const DEFAULT_CMD = ['npx', 'jest', '--testPathIgnorePatterns', '/node_modules/', 'tests/e2e/testdata-ui-e2e.test.ts', '--runInBand'];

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
    code = d.run(cmd[0], cmd.slice(1), cwd);
    d.log(`command exited ${code}`);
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

module.exports = { main, parse, realDeps, DIST, DEFAULT_CMD };
