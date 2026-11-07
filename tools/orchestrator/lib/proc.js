'use strict';
// Process helpers: a scrubbed environment (no keys reach the agent or the
// acceptance commands) and a launcher with a hard timeout.

const { spawn, spawnSync } = require('child_process');
const fs = require('fs');

/** Variables a child needs to run tools on Windows / POSIX; everything else is dropped */
const ENV_ALLOW = [
  'PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'windir', 'ComSpec', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR',
  'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)',
  'CommonProgramFiles', 'NUMBER_OF_PROCESSORS', 'OS', 'PROCESSOR_ARCHITECTURE', 'LANG', 'LC_ALL', 'TERM', 'USER', 'USERNAME', 'SHELL',
];
/** Never passed even if allow-listed by a caller */
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSW|CREDENTIAL|AUTH|GEMINI|OPENAI|ANTHROPIC|COOKIE|SESSION/i;

function safeEnv(extra = {}, base = process.env) {
  const env = {};
  for (const k of ENV_ALLOW) if (base[k] !== undefined) env[k] = base[k];
  for (const [k, v] of Object.entries(extra)) if (!SECRET_NAME.test(k)) env[k] = v;
  // dotenv-style loaders must find nothing to load
  env['DOTENV_CONFIG_PATH'] = process.platform === 'win32' ? 'NUL' : '/dev/null';
  return env;
}

/**
 * Default process launcher: spawn without a shell, prompt on stdin, all output to `logFile`,
 * killed after `timeoutMs`. Resolves { exitCode, timedOut, durationMs }.
 */
function launch(command, args, { cwd, env, stdin, timeoutMs, logFile, spawnOptions = {} }) {
  return new Promise((resolve) => {
    const started = Date.now();
    const log = logFile ? fs.createWriteStream(logFile, { flags: 'a' }) : null;
    let child;
    try {
      child = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, ...spawnOptions });
    } catch (err) {
      log?.end(`\n[orchestrator] could not start: ${err.message}\n`);
      return resolve({ exitCode: null, timedOut: false, durationMs: 0, error: err.message });
    }
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      log?.write(`\n[orchestrator] timeout after ${timeoutMs} ms: killing pid ${child.pid}\n`);
      child.kill();
    }, timeoutMs);
    child.stdout.on('data', (d) => log?.write(d));
    child.stderr.on('data', (d) => log?.write(d));
    child.on('error', (err) => log?.write(`\n[orchestrator] process error: ${err.message}\n`));
    child.on('close', (code) => {
      clearTimeout(timer);
      const durationMs = Date.now() - started;
      if (log) log.end(`\n[orchestrator] exit ${code} after ${durationMs} ms${timedOut ? ' (timeout)' : ''}\n`, () => resolve({ exitCode: code, timedOut, durationMs }));
      else resolve({ exitCode: code, timedOut, durationMs });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(stdin ?? '');
  });
}

/** Run one shell command (acceptance / setup) synchronously with a timeout */
function runShell(command, { cwd, env, timeoutMs }) {
  const started = Date.now();
  const r = spawnSync(command, { cwd, env, shell: true, encoding: 'utf-8', timeout: timeoutMs, windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
  const tail = (s) => (s || '').split(/\r?\n/).filter(Boolean).slice(-15).join('\n');
  return {
    command,
    exitCode: r.status,
    timedOut: r.error?.code === 'ETIMEDOUT' || (r.signal !== null && r.status === null),
    durationMs: Date.now() - started,
    stdoutTail: tail(r.stdout),
    stderrTail: tail(r.stderr),
  };
}

module.exports = { safeEnv, launch, runShell, ENV_ALLOW, SECRET_NAME };
