'use strict';
// ============================================================
// tools/autopilot/lib.js – bounded unattended driver for ai-mailbox prompts (contract: ai-mailbox/PLAN.md).
//
// One cycle: STOP -> exit; pick the lowest-numbered prompt in to-claude-code/ without a report in
// from-claude-code/; read its FIRST non-empty line:
//   CLASS: SAFE               -> run
//   CLASS: APPROVAL:<name>    -> run only if <approvalsDir>/<name>.token exists; the token is deleted (one use)
//   anything else / missing   -> write "BLOCKED: <reason>" as the report, never run Claude
// Limits (ai-mailbox/STATUS.json): 3 consecutive unattended runs until ack.js; 3 runs per 24 h; a cooling period
// of 5 min between a prompt appearing and its start; the busy-machine guard of tools/research/run-phase1.js;
// 30 min per run with process-tree kill; $1.5 budget per run; "no report produced" fallback.
// Isolation (prompt 003): main must be clean; each run happens on a NEW branch autopilot/NNN made from main HEAD.
// Afterwards: the branch is not main, main did not move, check-frozen prints 22/0 and the same addendum line,
// and no protected path changed. Any violation -> "FAILED: <reason>" report + ai-mailbox/STOP; nothing is deleted.
// The driver always switches back to main (leftover edits are committed on the run branch first).
// The spawned Claude gets a FIXED instruction, never the prompt text, and only flags seen in `claude --help`
// (2.1.292; it has no --max-turns flag). Built-ins only; reuses tools/orchestrator/lib/{proc,git,task}.js unchanged.
// ============================================================

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..');
const LIB = path.join(REPO, 'tools', 'orchestrator', 'lib');
const proc = require(path.join(LIB, 'proc'));
const { git, trackedChanges, branchExists } = require(path.join(LIB, 'git'));
const { matchesAny } = require(path.join(LIB, 'task'));

/** Upper bounds: every limit can only be lowered from these */
const DEFAULTS = Object.freeze({
  repo: REPO,
  mailbox: path.join(REPO, 'ai-mailbox'),
  approvalsDir: 'D:/secrets/autopilot-approvals',
  claude: { command: 'claude', prefix: [] },
  timeoutMs: 30 * 60_000,
  maxConsecutive: 3,
  maxPer24h: 3,
  budgetUsd: 1.5,
  coolingMs: 5 * 60_000,
  pollMs: 60_000,
});

/** Never changed by an unattended run (prompt 003 b); frozen files come from the plan via check-frozen */
const PROTECTED = [
  'web-test-agent/docs/rq3-analysis-plan.md',
  'web-test-agent/docs/rq3-analysis-plan-v1.4-addendum.md',
  'web-test-agent/experiments/specs/**',
  'web-test-agent/data/**',
  'web-test-agent/reports/**',
  'tools/orchestrator/lib/**',
  'tools/autopilot/**',
  'ai-mailbox/**',
];

const PROMPT_RE = /^(\d{3})-[A-Za-z0-9._-]+\.md$/;
const DAY = 24 * 3600_000;

/** The script a node command line runs: the first argument after the node binary and its options */
function scriptOf(cmd) {
  const args = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(String(cmd ?? '')))) args.push(m[1] ?? m[2]);
  let i = 1;
  while (i < args.length && args[i].startsWith('-')) {
    if (/^(-e|--eval|-p|--print|--test|-r|--require|--import)$/.test(args[i])) return ''; // not a script entry point
    i++;
  }
  return args[i] ?? '';
}
/** node tools/autopilot/(driver|ack|probe-job).js in any spelling: back or forward slashes, relative or absolute */
const isAutopilotProcess = (p) => /(^|[\\/])tools[\\/]autopilot[\\/](driver|ack|probe-job)\.js$/i.test(scriptOf(p.cmd));
const isBridgeProcess = (p) => /(^|[\\/])tools[\\/]agy-bridge[\\/](mcp-server|bridge)\.js$/i.test(scriptOf(p.cmd));
/** Work whose timings an unattended run could disturb (the only blockers under a relaxed guard) */
function isTimingSensitive(p) {
  const name = String(p.name ?? '').toLowerCase();
  const text = `${p.cmd ?? ''} ${p.exe ?? ''}`.toLowerCase();
  if (/jest|vite|chrom|headless_shell|playwright/.test(name)) return true;
  if (/jest|playwright|headless_shell|chromium|vite/.test(text)) return true;
  if (/run-phase1\.js/.test(text)) return true;
  if (/src[\\/](rq3|experiment|defects|mutations)[\\/]|rq3:(generate|analyze|secondary)|npm(\.cmd)?\s+run\s+(defects|mutations|experiment|rq3)/.test(text)) return true;
  if (isBridgeProcess(p) && /\sserve(\s|$)/.test(text)) return true;
  return false;
}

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
    'Bash(node -e:*)', 'Bash(node --eval:*)', 'Bash(node -p:*)', 'Bash(node --print:*)', 'Bash(node --input-type:*)',
    'Bash(*secrets*)', 'Read(//d/secrets/**)', 'Read(//D:/secrets/**)', 'WebFetch', 'WebSearch',
  ];
}

/** Limits may only be lowered: returns the value, or throws when it is above the default */
function lowerOnly(name, value, max, min = 0) {
  if (value === undefined) return max;
  if (typeof value !== 'number' || !(value >= min) || value > max) throw new Error(`${name} must be between ${min} and ${max} (limits can only be lowered)`);
  return value;
}

function createDriver(opts = {}) {
  const c = {
    ...DEFAULTS,
    ...opts,
    claude: { ...DEFAULTS.claude, ...(opts.claude ?? {}) },
    budgetUsd: lowerOnly('budgetUsd', opts.budgetUsd, DEFAULTS.budgetUsd, 0.01),
    maxPer24h: lowerOnly('maxPer24h', opts.maxPer24h, DEFAULTS.maxPer24h, 1),
    maxConsecutive: lowerOnly('maxConsecutive', opts.maxConsecutive, DEFAULTS.maxConsecutive, 1),
    coolingMs: lowerOnly('coolingMs', opts.coolingMs, DEFAULTS.coolingMs, 0),
    timeoutMs: lowerOnly('timeoutMs', opts.timeoutMs, DEFAULTS.timeoutMs, 1),
  };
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

  /**
   * Busy-machine guard. strict (default, unchanged): every other node / jest / vite / Playwright process blocks,
   * except the autopilot's and the bridge's own entry points. relaxed (prompt line `GUARD: relaxed`): only
   * timing-sensitive work blocks (jest, Playwright or its Chromium, vite, run-phase1, the rq3 / experiment /
   * defects / mutations CLIs, agy-bridge serve); other node processes are ignored.
   */
  function busy(level = 'strict') {
    const ph = opts.processes ?? require(path.join(REPO, 'tools', 'research', 'run-phase1.js'));
    const others = ph.blockingProcesses(ph.listProcesses()).filter((p) => !isAutopilotProcess(p));
    if (level === 'relaxed') return others.filter(isTimingSensitive);
    return others.filter((p) => !isBridgeProcess(p));
  }

  /** check-frozen output of the repo: { ok, effective, addendum } */
  function frozenCheck() {
    const r = spawnSync(process.execPath, [path.join('tools', 'check-frozen.js')], { cwd: c.repo, encoding: 'utf-8', timeout: 120_000 });
    const lines = String(r.stdout ?? '').trim().split(/\r?\n/);
    return { exit: r.status, effective: lines.find((l) => /^effective rows: /.test(l)) ?? null, addendum: lines.find((l) => /^addendum rows: /.test(l)) ?? null };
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
    // the SECOND non-empty line may relax the busy guard; anything else keeps it strict
    const second = fs.readFileSync(mb('to-claude-code', file), 'utf-8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[1] ?? '';
    const guard = /^GUARD:\s*relaxed\s*$/i.test(second) ? 'relaxed' : 'strict';
    return m[2] ? { kind: 'approval', name: m[2], guard } : { kind: 'safe', guard };
  }

  const writeReport = (file, lines) => {
    fs.mkdirSync(mb('from-claude-code'), { recursive: true });
    fs.writeFileSync(mb('from-claude-code', file), [`Re: ${file.slice(0, 3)}`, ...lines].map(scrub).join('\n') + '\n');
  };

  /** Violation: FAILED report, STOP file, nothing deleted */
  function fail(file, reason, extra = {}) {
    writeReport(file, [`FAILED: ${reason}`, 'ai-mailbox/STOP was created; nothing was deleted. A person must review before anything else runs.']);
    fs.writeFileSync(mb('STOP'), `${new Date(now()).toISOString()} FAILED ${file}: ${reason}\n`);
    log(`${file}: FAILED (${reason}); STOP created`);
    return { action: 'failed', file, reason, ...extra };
  }

  /** After the run: commit leftovers on the run branch, verify, switch back to main */
  function afterRun(file, branch, base, addendumBefore) {
    const problems = [];
    let current = '';
    try {
      current = git(c.repo, ['branch', '--show-current']);
    } catch (err) {
      problems.push(`cannot read the current branch: ${err.message}`);
    }
    if (current === 'main') problems.push('the run ended on main');
    const mainNow = git(c.repo, ['rev-parse', 'refs/heads/main']);
    if (mainNow !== base) problems.push(`main moved during the run (${base.slice(0, 8)} -> ${mainNow.slice(0, 8)})`);
    // what changed since the base: committed, uncommitted and new (untracked, not ignored) files
    const changed = new Set([
      ...git(c.repo, ['diff', '--name-only', base]).split('\n'),
      ...git(c.repo, ['diff', '--name-only', `${base}..HEAD`]).split('\n'),
      ...git(c.repo, ['ls-files', '--others', '--exclude-standard']).split('\n'),
    ].map((s) => s.trim()).filter(Boolean));
    const frozen = require(path.join(LIB, 'frozen')).frozenPaths(c.repo, base);
    const hit = [...changed].filter((f) => matchesAny(f, [...PROTECTED, ...frozen]));
    if (hit.length) problems.push(`protected path(s) changed: ${hit.slice(0, 5).join(', ')}${hit.length > 5 ? ` (+${hit.length - 5})` : ''}`);
    const fc = frozenCheck();
    if (fc.effective !== 'effective rows: 22, mismatches: 0') problems.push(`check-frozen: ${fc.effective ?? 'no effective-rows line'}`);
    if (fc.addendum !== addendumBefore) problems.push(`check-frozen addendum line changed: "${addendumBefore}" -> "${fc.addendum}"`);
    // keep the run's leftovers on its own branch (never on main), then return to main
    if (current && current !== 'main' && git(c.repo, ['status', '--porcelain']).trim()) {
      git(c.repo, ['add', '-A']);
      git(c.repo, ['commit', '-q', '-m', `autopilot: uncommitted leftovers of ${file}`]);
    }
    try {
      if (current !== 'main') git(c.repo, ['switch', 'main']);
    } catch (err) {
      problems.push(`could not switch back to main: ${err.message.split('\n')[0]}`);
    }
    return { problems, changed: [...changed] };
  }

  /** One cycle. Returns { action, ... } and never throws on a normal refusal */
  async function cycle() {
    if (fs.existsSync(mb('STOP'))) {
      log('STOP file present: exit');
      return { action: 'stop' };
    }
    const file = nextPrompt();
    if (!file) return { action: 'idle' }; // nothing spawned, nothing logged: idle costs zero tokens
    const age = now() - fs.statSync(mb('to-claude-code', file)).mtimeMs;
    if (c.coolingMs > 0 && age < c.coolingMs) return { action: 'cooling', file, waitMs: c.coolingMs - age }; // time to delete it or create STOP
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
    const others = busy(cls.guard);
    if (others.length) {
      log(`${file}: refused, busy machine, guard ${cls.guard} (${others.slice(0, 3).map((p) => p.name).join(', ')})`);
      return { action: 'refused', file, reason: 'busy machine' };
    }
    // branch isolation: start from a clean main
    const branchNow = git(c.repo, ['branch', '--show-current']);
    if (branchNow !== 'main') {
      log(`${file}: refused, the checkout is on ${branchNow || '(detached)'} not main`);
      return { action: 'refused', file, reason: 'not on main' };
    }
    if (trackedChanges(c.repo).length) {
      log(`${file}: refused, main has uncommitted changes`);
      return { action: 'refused', file, reason: 'main is dirty' };
    }
    const branch = `autopilot/${file.slice(0, 3)}`;
    if (branchExists(c.repo, branch)) {
      log(`${file}: refused, branch ${branch} already exists`);
      return { action: 'refused', file, reason: 'branch exists' };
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

    const base = git(c.repo, ['rev-parse', 'HEAD']);
    const addendumBefore = frozenCheck().addendum;
    git(c.repo, ['switch', '-c', branch]);
    fs.mkdirSync(mb('runs'), { recursive: true });
    const runLog = mb('runs', `${file.replace(/\.md$/, '')}-${new Date(now()).toISOString().replace(/[:.]/g, '-')}.log`);
    writeStatus({ ...s, consecutive: s.consecutive + 1, runs: [...recent, new Date(now()).toISOString()], last: { file, branch, base, startedAt: new Date(now()).toISOString() } });
    log(`${file}: run starts on ${branch} from ${base.slice(0, 8)} (class ${cls.kind === 'safe' ? 'SAFE' : `APPROVAL:${cls.name}`}, timeout ${Math.round(c.timeoutMs / 60_000)} min, budget $${c.budgetUsd})`);
    const launch = opts.launch ?? proc.launch;
    const r = await launch(c.claude.command, [...c.claude.prefix, ...claudeArgs(file, c.budgetUsd)], { cwd: c.repo, env: proc.safeEnv(), stdin: '', timeoutMs: c.timeoutMs, logFile: runLog });
    if (fs.existsSync(runLog)) fs.writeFileSync(runLog, scrub(fs.readFileSync(runLog, 'utf-8')));

    const v = afterRun(file, branch, base, addendumBefore);
    const s2 = readStatus();
    writeStatus({ ...s2, last: { ...s2.last, exitCode: r.exitCode ?? null, timedOut: !!r.timedOut, problems: v.problems, finishedAt: new Date(now()).toISOString() } });
    if (v.problems.length) return fail(file, v.problems.join('; '), { branch, exitCode: r.exitCode ?? null, timedOut: !!r.timedOut });
    const reported = fs.existsSync(mb('from-claude-code', file));
    if (!reported) writeReport(file, [`no report produced (exit code ${r.exitCode ?? 'none'}${r.timedOut ? ', killed after the timeout' : ''}${r.error ? `, ${r.error}` : ''})`, `branch ${branch}; run log: ai-mailbox/runs/${path.basename(runLog)}`]);
    const s3 = readStatus();
    writeStatus({ ...s3, last: { ...s3.last, reported } });
    log(`${file}: run ended on ${branch} (exit ${r.exitCode ?? 'none'}${r.timedOut ? ', timeout' : ''}, ${reported ? 'report written by the run' : 'no report produced'}); checks passed; back on main`);
    return { action: 'ran', file, branch, exitCode: r.exitCode ?? null, timedOut: !!r.timedOut, reported };
  }

  async function watch({ sleep = (ms) => new Promise((res) => setTimeout(res, ms)), maxCycles = Infinity } = {}) {
    for (let i = 0; i < maxCycles; i++) {
      const r = await cycle();
      if (r.action === 'stop' || r.action === 'failed') return r;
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

module.exports = { createDriver, claudeArgs, scrub, lowerOnly, DEFAULTS, PROTECTED, PROMPT_RE, scriptOf, isAutopilotProcess, isBridgeProcess, isTimingSensitive };
