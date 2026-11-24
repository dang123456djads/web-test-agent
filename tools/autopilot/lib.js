'use strict';
// ============================================================
// tools/autopilot/lib.js – bounded unattended driver for ai-mailbox prompts (contract: ai-mailbox/PLAN.md).
//
// One cycle: STOP -> exit; pick the lowest-numbered prompt in to-claude-code/ without a report in
// from-claude-code/; read its FIRST non-empty line:
//   CLASS: SAFE               -> run
//   CLASS: APPROVAL:<name>    -> run only if <approvalsDir>/<name>.token exists; the token is deleted (one use)
//   anything else / missing   -> write "BLOCKED: <reason>" as the report, never run Claude
// Limits (ai-mailbox/STATUS.json): 3 consecutive unattended runs until ack.js; 6 runs per 24 h; the busy-machine
// guard of tools/research/run-phase1.js; 30 min per run with process-tree kill; "no report produced" fallback.
// The spawned Claude gets a FIXED instruction, never the prompt text, and only flags seen in `claude --help`
// (2.1.292). There is no --max-turns flag in that version: the caps are --max-budget-usd and the timeout.
// Built-ins only; reuses tools/orchestrator/lib/proc.js (scrubbed env, launcher with tree kill) unchanged.
// ============================================================

const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..');
const proc = require(path.join(REPO, 'tools', 'orchestrator', 'lib', 'proc'));

const DEFAULTS = Object.freeze({
  repo: REPO,
  mailbox: path.join(REPO, 'ai-mailbox'),
  approvalsDir: 'D:/secrets/autopilot-approvals',
  claude: { command: 'claude', prefix: [] },
  timeoutMs: 30 * 60_000,
  maxConsecutive: 3,
  maxPer24h: 6,
  budgetUsd: 5,
  pollMs: 60_000,
});

const PROMPT_RE = /^(\d{3})-[A-Za-z0-9._-]+\.md$/;
const DAY = 24 * 3600_000;

/** Never let a key-like string reach a log line */
function scrub(text) {
  return String(text ?? '')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '<redacted>')
    .replace(/AQ\.[0-9A-Za-z_-]{10,}/g, '<redacted>')
    .replace(/sk-ant-[0-9A-Za-z_-]{10,}/g, '<redacted>')
    .replace(/\b([A-Z0-9_]*(KEY|TOKEN|SECRET|PASSWORD))\s*=\s*\S+/gi, '$1=<redacted>');
}

/** Flags passed to every unattended Claude run (all seen in `claude --help`, version 2.1.292) */
function claudeArgs(file, budgetUsd) {
  const instruction = `Read ai-mailbox/to-claude-code/${file}, execute it under ai-mailbox/README.md and PLAN.md, write the report to ai-mailbox/from-claude-code/${file}`;
  return [
    '-p', instruction,
    '--output-format', 'json',
    '--no-session-persistence',
    '--permission-mode', 'acceptEdits', // file edits inside the working directory only
    '--permission-prompts', 'none', // anything that would ask a person is denied automatically
    '--max-budget-usd', String(budgetUsd),
    '--allowedTools', 'Read', 'Glob', 'Grep', 'Edit', 'Write',
    'Bash(node:*)', 'Bash(git status:*)', 'Bash(git diff:*)', 'Bash(git log:*)', 'Bash(git show:*)',
    'Bash(git add:*)', 'Bash(git commit:*)', 'Bash(git switch:*)', 'Bash(git branch --show-current)', 'Bash(ls:*)',
    '--disallowedTools',
    'Bash(git push:*)', 'Bash(git merge:*)', 'Bash(git checkout main:*)', 'Bash(git switch main --force:*)',
    'Bash(git reset:*)', 'Bash(git clean:*)', 'Bash(git rebase:*)', 'Bash(git tag -d:*)', 'Bash(git branch -D:*)',
    'Bash(rm -r:*)', 'Bash(rm -rf:*)', 'Bash(rmdir:*)', 'Bash(*--force*)', 'Bash(*-f *)',
    'Bash(*secrets*)', 'Read(//d/secrets/**)', 'Read(//D:/secrets/**)', 'WebFetch', 'WebSearch',
  ];
}

function createDriver(opts = {}) {
  const c = { ...DEFAULTS, ...opts, claude: { ...DEFAULTS.claude, ...(opts.claude ?? {}) } };
  const mb = (...p) => path.join(c.mailbox, ...p);
  const now = opts.now ?? (() => Date.now());
  const STATUS = mb('STATUS.json');
  const LOG = mb('driver.log');

  const log = (line) => {
    fs.mkdirSync(c.mailbox, { recursive: true });
    fs.appendFileSync(LOG, `${new Date(now()).toISOString()} ${scrub(line)}\n`);
  };
  const readStatus = () => {
    try {
      return JSON.parse(fs.readFileSync(STATUS, 'utf-8'));
    } catch {
      return { consecutive: 0, runs: [], last: null };
    }
  };
  const writeStatus = (s) => fs.writeFileSync(STATUS, JSON.stringify(s, null, 2) + '\n');

  function busy() {
    const ph = opts.processes ?? require(path.join(REPO, 'tools', 'research', 'run-phase1.js'));
    const own = /(^|[\\/])tools[\\/](autopilot[\\/](driver|ack|probe-job)|agy-bridge[\\/](mcp-server|bridge))\.js/i;
    return ph.blockingProcesses(ph.listProcesses()).filter((p) => !own.test(String(p.cmd ?? '')));
  }

  /** The lowest-numbered prompt without a report, or null */
  function nextPrompt() {
    const dir = mb('to-claude-code');
    if (!fs.existsSync(dir)) return null;
    const answered = new Set(fs.existsSync(mb('from-claude-code')) ? fs.readdirSync(mb('from-claude-code')) : []);
    const files = fs.readdirSync(dir).filter((f) => PROMPT_RE.test(f)).sort((a, b) => Number(a.slice(0, 3)) - Number(b.slice(0, 3)) || a.localeCompare(b));
    return files.find((f) => !answered.has(f)) ?? null;
  }

  function classOf(file) {
    const first = fs.readFileSync(mb('to-claude-code', file), 'utf-8').split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? '';
    const m = /^CLASS:\s*(SAFE|APPROVAL:([A-Za-z0-9_-]{1,40}))\s*$/.exec(first);
    if (!m) return { kind: 'blocked', reason: first ? `first line is not a runnable class: "${first.slice(0, 60)}"` : 'no CLASS line' };
    return m[2] ? { kind: 'approval', name: m[2] } : { kind: 'safe' };
  }

  const writeReport = (file, lines) => {
    fs.mkdirSync(mb('from-claude-code'), { recursive: true });
    fs.writeFileSync(mb('from-claude-code', file), [`Re: ${file.slice(0, 3)}`, ...lines].map(scrub).join('\n') + '\n');
  };

  /** One cycle. Returns { action, ... } and never throws on a normal refusal */
  async function cycle() {
    if (fs.existsSync(mb('STOP'))) {
      log('STOP file present: exit');
      return { action: 'stop' };
    }
    const file = nextPrompt();
    if (!file) return { action: 'idle' }; // nothing spawned, nothing logged: idle costs zero tokens
    const cls = classOf(file);
    if (cls.kind === 'blocked') {
      writeReport(file, [`BLOCKED: ${cls.reason}`, 'The driver did not run Claude. A NEEDS-USER prompt is run by the user in chat.']);
      log(`${file}: BLOCKED (${cls.reason})`);
      return { action: 'blocked', file, reason: cls.reason };
    }
    const s = readStatus();
    const recent = (s.runs ?? []).filter((t) => now() - Date.parse(t) < DAY);
    if (s.consecutive >= c.maxConsecutive) {
      log(`${file}: refused, ${s.consecutive} consecutive unattended runs (run node tools/autopilot/ack.js)`);
      return { action: 'refused', file, reason: 'consecutive cap' };
    }
    if (recent.length >= c.maxPer24h) {
      log(`${file}: refused, ${recent.length} runs in the last 24 h`);
      return { action: 'refused', file, reason: '24 h cap' };
    }
    const others = busy();
    if (others.length) {
      log(`${file}: refused, busy machine (${others.slice(0, 3).map((p) => p.name).join(', ')})`);
      return { action: 'refused', file, reason: 'busy machine' };
    }
    if (cls.kind === 'approval') {
      const token = path.join(c.approvalsDir, `${cls.name}.token`);
      if (!fs.existsSync(token)) {
        writeReport(file, [`BLOCKED: approval token "${cls.name}" is missing`, 'The driver did not run Claude. Only the user creates approval tokens.']);
        log(`${file}: BLOCKED (approval token ${cls.name} missing)`);
        return { action: 'blocked', file, reason: 'token missing' };
      }
      fs.unlinkSync(token); // one use, consumed before the run
      log(`${file}: approval token ${cls.name} consumed`);
    }

    fs.mkdirSync(mb('runs'), { recursive: true });
    const runLog = mb('runs', `${file.replace(/\.md$/, '')}-${new Date(now()).toISOString().replace(/[:.]/g, '-')}.log`);
    writeStatus({ ...s, consecutive: s.consecutive + 1, runs: [...recent, new Date(now()).toISOString()], last: { file, startedAt: new Date(now()).toISOString() } });
    log(`${file}: run starts (class ${cls.kind === 'safe' ? 'SAFE' : `APPROVAL:${cls.name}`}, timeout ${Math.round(c.timeoutMs / 60_000)} min)`);
    const launch = opts.launch ?? proc.launch;
    const r = await launch(c.claude.command, [...c.claude.prefix, ...claudeArgs(file, c.budgetUsd)], { cwd: c.repo, env: proc.safeEnv(), stdin: '', timeoutMs: c.timeoutMs, logFile: runLog });
    if (fs.existsSync(runLog)) fs.writeFileSync(runLog, scrub(fs.readFileSync(runLog, 'utf-8')));
    const reported = fs.existsSync(mb('from-claude-code', file));
    if (!reported) writeReport(file, [`no report produced (exit code ${r.exitCode ?? 'none'}${r.timedOut ? ', killed after the timeout' : ''}${r.error ? `, ${r.error}` : ''})`, `run log: ai-mailbox/runs/${path.basename(runLog)}`]);
    const s2 = readStatus();
    writeStatus({ ...s2, last: { ...s2.last, exitCode: r.exitCode ?? null, timedOut: !!r.timedOut, reported, finishedAt: new Date(now()).toISOString() } });
    log(`${file}: run ended (exit ${r.exitCode ?? 'none'}${r.timedOut ? ', timeout' : ''}, ${reported ? 'report written by the run' : 'no report produced'})`);
    return { action: 'ran', file, exitCode: r.exitCode ?? null, timedOut: !!r.timedOut, reported };
  }

  async function watch({ sleep = (ms) => new Promise((res) => setTimeout(res, ms)), maxCycles = Infinity } = {}) {
    for (let i = 0; i < maxCycles; i++) {
      const r = await cycle();
      if (r.action === 'stop') return r;
      await sleep(c.pollMs);
    }
    return { action: 'max-cycles' };
  }

  function ack() {
    const s = readStatus();
    const next = { ...s, consecutive: 0, ackedAt: new Date(now()).toISOString() };
    writeStatus(next);
    log(`ack: consecutive counter reset (was ${s.consecutive ?? 0})`);
    return next;
  }

  return { cycle, watch, ack, readStatus, nextPrompt, classOf, config: c };
}

module.exports = { createDriver, claudeArgs, scrub, DEFAULTS, PROMPT_RE };
