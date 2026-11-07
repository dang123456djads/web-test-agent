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
      const killed = killTree(child.pid);
      log?.write(`\n[orchestrator] timeout after ${timeoutMs} ms: killing pid ${child.pid} and its process tree [${killed.join(', ')}]\n`);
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

/**
 * Every descendant of `rootPid` (Windows: from one Win32_Process snapshot), root first.
 */
function processTree(rootPid) {
  if (process.platform !== 'win32') return [rootPid];
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }'], {
    encoding: 'utf-8',
    windowsHide: true,
    timeout: 30_000,
  });
  const children = new Map();
  for (const line of (r.stdout || '').split(/\r?\n/)) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (!pid || pid === ppid) continue;
    children.set(ppid, [...(children.get(ppid) ?? []), pid]);
  }
  const out = [rootPid];
  for (let i = 0; i < out.length; i++) for (const c of children.get(out[i]) ?? []) if (!out.includes(c)) out.push(c);
  return out;
}

/**
 * Kill a process and all its descendants. Windows: `taskkill /PID <pid> /T` asks the
 * whole tree to end; console programs (node, cmd) ignore that request, so every PID of
 * the tree still alive afterwards is then terminated with process.kill.
 * Returns the PIDs of the tree.
 */
function killTree(pid) {
  if (!pid) return [];
  const tree = processTree(pid);
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T'], { windowsHide: true, stdio: 'ignore', timeout: 30_000 });
  for (const p of [...tree].reverse()) {
    try {
      process.kill(p);
    } catch {
      /* already gone */
    }
  }
  return tree;
}

/** Run one shell command (acceptance / setup) with a timeout that kills its whole process tree */
function runShell(command, { cwd, env, timeoutMs }) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(command, { cwd, env, shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let killed = [];
    let finished = false;
    const keep = (s, d) => (s.length > 256 * 1024 ? s.slice(-128 * 1024) : s) + d;
    child.stdout.on('data', (d) => (stdout = keep(stdout, d)));
    child.stderr.on('data', (d) => (stderr = keep(stderr, d)));
    const timer = setTimeout(() => {
      timedOut = true;
      killed = killTree(child.pid);
    }, timeoutMs);
    const tail = (s) => (s || '').split(/\r?\n/).filter(Boolean).slice(-15).join('\n');
    const done = (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ command, exitCode: timedOut ? null : code, timedOut, killedPids: killed, durationMs: Date.now() - started, stdoutTail: tail(stdout), stderrTail: tail(stderr) });
    };
    child.on('error', (err) => {
      stderr += String(err.message);
      done(null);
    });
    child.on('close', done);
  });
}

module.exports = { safeEnv, launch, runShell, killTree, processTree, ENV_ALLOW, SECRET_NAME };
