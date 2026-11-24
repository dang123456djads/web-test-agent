'use strict';
// ============================================================
// tools/agy-bridge/lib/bridge.js – a thin, bounded mailbox bridge over tools/orchestrator.
//
// A supervisor (Claude Desktop through mcp-server.js, or Claude Code through bridge.js) drops a task
// JSON into mailbox/inbox. `serve` runs ONE task at a time through the orchestrator's own delegate()
// (worktree, scrubbed env, forbidden paths, frozen hashes, main-checkout guard, acceptance commands)
// with the team-agy adapter, then writes a compact report (<= 60 lines) to mailbox/outbox.
//
// GREEN / RED comes only from the orchestrator's verdict (PASS / REJECT), never from the agent's words.
// Nothing here merges, pushes, or edits tools/orchestrator/lib/**; git runs only through that lib's git().
//
// Mailbox (untracked, excluded in .git/info/exclude):
//   inbox/<id>.json      submitted tasks, oldest first
//   running/<id>.json    the one task being run (+ <id>.md, the orchestrator task file built from it)
//   outbox/<id>.json     reports;  done/<id>.json  finished task files
//   session.json         counters of the current session;  read.json  reports already read by `next`
//   STOP                 stop file: checked before every step and before every agent / test call
// ============================================================

const fs = require('fs');
const path = require('path');

const ORCH = path.resolve(__dirname, '..', '..', 'orchestrator');
const { validateTask, matchesAny, globToRegExp } = require(path.join(ORCH, 'lib', 'task'));
const { BUILTIN_FORBIDDEN } = require(path.join(ORCH, 'lib', 'verify'));

const DEFAULT_LIMITS = Object.freeze({
  maxTasksPerSession: 5,
  maxSessionTokens: 1_000_000,
  maxTaskTokens: 300_000, // the team-agy per-task cap; a task gets min(this, what is left of the session)
  minTokensToStart: 50_000, // below this much session budget, no new task starts
  fixRounds: 2,
  taskMinutes: 20,
  reportMaxLines: 60,
  reportMaxBytes: 6_000,
  summaryLines: 10,
});

/** Paths a bridge task may never be allowed to change, on top of the orchestrator's built-in list and the frozen files */
const BRIDGE_FORBIDDEN = [
  'web-test-agent/docs/rq3-analysis-plan.md',
  'web-test-agent/src/safety/**',
  'web-test-agent/docs/origin-allowlist.json',
  'web-test-agent/experiments/**',
  'web-test-agent/data/**',
  'web-test-agent/reports/**',
  'tools/agy-bridge/**',
  'tools/autopilot/**',
  'ai-mailbox/**',
  'tools/research/**',
  'tools/orchestrator/delegate*.js',
  'tools/orchestrator/SAFETY.md',
  'tools/orchestrator/task.schema.json',
];

/** Added to every task text the worker sees (team-agy runs agy headless: shell commands are denied) */
const NO_SHELL_LINE = 'You cannot run shell commands; do not attempt Bash; read files and write only the allowed files';

/** Text that must never reach a worker: .env files and key-like strings */
const SECRET_TEXT = [/(^|[\s"'`/\\(])\.env(\.[A-Za-z0-9_-]+)?\b/i, /\bAIza[0-9A-Za-z_-]{20,}/, /\bAQ\.[0-9A-Za-z_-]{10,}/, /\b[A-Z0-9_]*(API_KEY|SECRET|TOKEN|PASSWORD)\s*=/, /\bGEMINI_API_KEY\b/];
/** Shell commands the runner would execute for the task: no publishing or destructive git */
const DANGEROUS_COMMAND = [/\bgit\s+(push|merge|rebase|reset|clean|cherry-pick|tag\s+-d|branch\s+-[dD])\b/i, /--force\b/, /\brm\s+-rf?\b/i, /\bRemove-Item\b.*-Recurse/i, /\bnpm\s+(publish|i|install|ci)\b/i, /\bnpx\s+(--yes|-y)\b/i];

const BOXES = ['inbox', 'running', 'outbox', 'done'];

/** The bridge's own entry points: a node process whose SCRIPT (first non-option argument) is one of these */
const OWN_ENTRY = /(^|[\\/])tools[\\/]agy-bridge[\\/](mcp-server|bridge)\.js$/i;

/** Split a command line into arguments (double quotes group; enough for Windows and POSIX process lists) */
function splitCommandLine(cmd) {
  const out = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(String(cmd ?? '')))) out.push(m[1] ?? m[2]);
  return out;
}

/**
 * True only for `node [node options] <path>/tools/agy-bridge/(mcp-server|bridge).js [args]`:
 * the MCP server started by Claude Desktop and other bridge CLI calls. A process that merely mentions
 * agy-bridge (node -e "...", jest running the bridge tests, an editor) still counts as busy.
 */
function isOwnBridgeProcess(p) {
  if (!/^node(\.exe)?$/i.test(String(p.name ?? ''))) return false;
  const args = splitCommandLine(p.cmd);
  if (!args.length || !/(^|[\\/])node(\.exe)?$/i.test(args[0])) return false;
  let i = 1;
  while (i < args.length && args[i].startsWith('-')) {
    if (/^(-e|--eval|-p|--print|-r|--require|--import|--test|--loader|--experimental-loader)$/.test(args[i])) return false;
    i++;
  }
  return i < args.length && OWN_ENTRY.test(args[i]);
}

/** A sample path a glob matches: "**\/" -> "", "**" -> "x/y.js", "*" -> "x", "?" -> "x" */
function samplesOf(glob) {
  const a = glob.replace(/\*\*\//g, '').replace(/\*\*/g, 'x/y.js').replace(/\*/g, 'x').replace(/\?/g, 'x');
  const b = glob.replace(/\*\*\//g, 'x/').replace(/\*\*/g, 'x/y.js').replace(/\*/g, 'x').replace(/\?/g, 'x');
  return [...new Set([a, b])];
}

/** Does allowed glob `a` overlap forbidden glob `f`? (sampled both ways; conservative enough for task review) */
function overlaps(a, f) {
  if (a === f) return true;
  return samplesOf(f).some((s) => globToRegExp(a).test(s)) || samplesOf(a).some((s) => globToRegExp(f).test(s));
}

/**
 * Check a submitted task. Returns { task, bridge, errors } where `task` is the schema part (what the
 * orchestrator loads) and `bridge` the bridge-only settings: { class: "G", teamTest?, fixRounds? }.
 */
function checkTask(input, { limits = DEFAULT_LIMITS, frozen = [] } = {}) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { errors: ['task must be a JSON object'] };
  const { bridge = {}, ...task } = input;
  errors.push(...validateTask(task));
  if (bridge.class !== 'G') errors.push('only class-G tasks are accepted: set "bridge": { "class": "G" }');
  for (const k of Object.keys(bridge)) if (!['class', 'teamTest', 'fixRounds'].includes(k)) errors.push(`unknown bridge field "${k}"`);
  if (bridge.fixRounds !== undefined && (!Number.isInteger(bridge.fixRounds) || bridge.fixRounds < 0 || bridge.fixRounds > limits.fixRounds)) {
    errors.push(`bridge.fixRounds must be an integer 0..${limits.fixRounds}`);
  }
  if (bridge.teamTest !== undefined && (typeof bridge.teamTest !== 'string' || !bridge.teamTest.trim())) errors.push('bridge.teamTest must be a non-empty command');
  if (errors.length) return { task, bridge, errors };

  const forbidden = [...BUILTIN_FORBIDDEN, ...BRIDGE_FORBIDDEN, ...frozen];
  for (const a of task.allowed_paths) {
    if (/^(\*\*|\*)(\/\*+)*$/.test(a) || /^[^/]+\/\*\*$/.test(a)) errors.push(`allowed path "${a}" is too broad (name the files or a narrow folder)`);
    const hit = forbidden.find((f) => overlaps(a, f));
    if (hit) errors.push(`allowed path "${a}" touches an always-forbidden path (${hit})`);
  }
  for (const c of task.context_files) if (matchesAny(c, BUILTIN_FORBIDDEN.filter((g) => /env|pem|key/.test(g)))) errors.push(`context file "${c}" is a secret-like file`);
  const commands = [...task.acceptance, ...(task.setup ?? []), ...(bridge.teamTest ? [bridge.teamTest] : [])];
  for (const c of commands) for (const re of DANGEROUS_COMMAND) if (re.test(c)) errors.push(`command refused (${re}): ${c.slice(0, 120)}`);
  const text = JSON.stringify(input);
  for (const re of SECRET_TEXT) if (re.test(text)) errors.push(`the task text mentions a secret (${re}); keys and .env files never reach a worker`);
  return { task, bridge, errors };
}

/** One JSON-quoted YAML-subset front matter (tools/orchestrator/lib/task.js parses it back) */
function toTaskMarkdown(task, note) {
  const list = (xs) => (xs.length ? `\n${xs.map((x) => `  - ${JSON.stringify(x)}`).join('\n')}` : ' []');
  const lines = ['---', `id: ${task.id}`, `title: ${JSON.stringify(task.title)}`, `goal: ${JSON.stringify(task.goal)}`];
  for (const k of ['context_files', 'allowed_paths', 'forbidden_paths', 'acceptance', 'setup']) lines.push(`${k}:${list(task[k] ?? [])}`);
  lines.push(`max_minutes: ${task.max_minutes}`, `max_attempts: ${task.max_attempts}`);
  if (task.model) lines.push(`model: ${task.model}`);
  lines.push('---', '', note, '');
  return lines.join('\n');
}

const cut = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** Render a report as JSON within maxLines / maxBytes: shorten lists, then strings, never break the JSON */
function fitReport(report, { maxLines, maxBytes }) {
  const r = JSON.parse(JSON.stringify(report));
  const render = () => JSON.stringify(r, null, 1);
  const fits = (s) => s.split('\n').length <= maxLines && Buffer.byteLength(s, 'utf-8') <= maxBytes;
  let out = render();
  const lists = [['changedFiles'], ['verify', 'reasons'], ['verify', 'acceptance'], ['deniedActions'], ['summary']];
  const get = (p) => p.reduce((o, k) => (o ? o[k] : undefined), r);
  for (let guard = 0; !fits(out) && guard < 200; guard++) {
    const longest = lists.map(get).filter((x) => Array.isArray(x) && x.length > 1).sort((a, b) => b.length - a.length)[0];
    if (longest) {
      longest.pop();
      r.truncated = true;
    } else break;
    out = render();
  }
  for (let width = 200; !fits(out) && width >= 20; width = Math.floor(width * 0.7)) {
    const shrink = (o) => {
      for (const k of Object.keys(o)) {
        if (typeof o[k] === 'string' && o[k].length > width && k !== 'id' && k !== 'status') o[k] = cut(o[k], width);
        else if (o[k] && typeof o[k] === 'object') shrink(o[k]);
      }
    };
    shrink(r);
    r.truncated = true;
    out = render();
  }
  if (!fits(out)) out = JSON.stringify({ id: report.id, status: report.status, truncated: true, log: cut(report.log, 200) });
  return out;
}

const readJson = (f, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf-8'));
  } catch {
    return fallback;
  }
};
const writeJson = (f, v) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2) + '\n');
  fs.renameSync(tmp, f);
};

/**
 * @param {object} o
 * @param {string} o.mailbox   mailbox directory
 * @param {string} o.repo      repository root (task files and the orchestrator runs refer to it)
 * @param {object} [o.limits]  overrides of DEFAULT_LIMITS
 * @param {object} [o.deps]    injectable: delegate, createAdapter, listProcesses, blockingProcesses, frozenPaths, diffStat, now, agentOptions
 */
function createBridge(o) {
  const limits = { ...DEFAULT_LIMITS, ...(o.limits ?? {}) };
  const mailbox = path.resolve(o.mailbox);
  const repo = path.resolve(o.repo);
  const d = o.deps ?? {};
  const now = d.now ?? (() => Date.now());
  const box = (b, f = '') => path.join(mailbox, b, f);
  const STOP = path.join(mailbox, 'STOP');
  const SESSION = path.join(mailbox, 'session.json');
  const READ = path.join(mailbox, 'read.json');
  let active = false; // one task at a time inside this process; running/ guards across processes

  const ensure = () => BOXES.forEach((b) => fs.mkdirSync(box(b), { recursive: true }));
  const list = (b) => (fs.existsSync(box(b)) ? fs.readdirSync(box(b)).filter((f) => f.endsWith('.json')).sort((x, y) => fs.statSync(box(b, x)).mtimeMs - fs.statSync(box(b, y)).mtimeMs || x.localeCompare(y)) : []);
  const frozen = () => (d.frozenPaths ? d.frozenPaths() : require(path.join(ORCH, 'lib', 'frozen')).frozenPaths(repo, 'HEAD'));
  const stopped = () => fs.existsSync(STOP);

  function session() {
    return readJson(SESSION, null) ?? newSession();
  }
  function newSession() {
    const s = { id: new Date(now()).toISOString(), tasksRun: 0, tokensUsed: 0, tokensUnknown: 0, limits };
    ensure();
    writeJson(SESSION, s);
    return s;
  }

  function submit(input) {
    ensure();
    const { task, errors } = checkTask(input, { limits, frozen: frozen() });
    if (errors.length) return { accepted: false, errors };
    for (const b of ['inbox', 'running']) if (fs.existsSync(box(b, `${task.id}.json`))) return { accepted: false, errors: [`task ${task.id} is already in ${b}/`] };
    if (fs.existsSync(box('done', `${task.id}.json`))) return { accepted: false, errors: [`task ${task.id} already ran (done/); use a new id`] };
    writeJson(box('inbox', `${task.id}.json`), input);
    return { accepted: true, id: task.id, path: box('inbox', `${task.id}.json`) };
  }

  function status() {
    ensure();
    const s = session();
    const read = new Set(readJson(READ, []));
    return {
      session: { id: s.id, tasksRun: s.tasksRun, tokensUsed: s.tokensUsed, tokensUnknown: s.tokensUnknown, limits: s.limits },
      stopFile: stopped(),
      inbox: list('inbox').map((f) => f.slice(0, -5)),
      running: list('running').map((f) => f.slice(0, -5)),
      reports: list('outbox').map((f) => ({ id: f.slice(0, -5), status: readJson(box('outbox', f), {}).status ?? '?', read: read.has(f.slice(0, -5)) })),
    };
  }

  function report(id) {
    const f = box('outbox', `${id}.json`);
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf-8') : null;
  }

  function next() {
    const read = readJson(READ, []);
    const f = list('outbox').find((x) => !read.includes(x.slice(0, -5)));
    if (!f) return null;
    writeJson(READ, [...read, f.slice(0, -5)]);
    return fs.readFileSync(box('outbox', f), 'utf-8');
  }

  function stop(reason = 'stop requested') {
    ensure();
    fs.writeFileSync(STOP, `${new Date(now()).toISOString()} ${reason}\n`);
    return STOP;
  }

  function writeReport(r) {
    const text = fitReport(r, { maxLines: limits.reportMaxLines, maxBytes: limits.reportMaxBytes });
    fs.writeFileSync(box('outbox', `${r.id}.json`), text + '\n');
    // a fresh report for this id is unread again
    writeJson(READ, readJson(READ, []).filter((x) => x !== r.id));
    return text;
  }

  /** STOPPED report for a task that could not start; the task stays where it is */
  function stoppedReport(id, why, extra = {}) {
    return writeReport({ id, status: 'STOPPED', verify: null, summary: [why, 'The task was not started and stays in the inbox. Ask the user before doing anything else.'], ...extra, log: null });
  }

  function busy() {
    if (!d.listProcesses && !d.blockingProcesses) {
      const ph = require(path.resolve(__dirname, '..', '..', 'research', 'run-phase1.js'));
      d.listProcesses = ph.listProcesses;
      d.blockingProcesses = ph.blockingProcesses;
    }
    // this bridge's own processes (MCP server, CLI) are not "other work" on the machine
    return d.blockingProcesses(d.listProcesses()).filter((p) => !isOwnBridgeProcess(p));
  }

  /** Why no new task may start now (null = it may) */
  function gate(s) {
    if (stopped()) return 'STOP file present';
    if (s.tasksRun >= limits.maxTasksPerSession) return `session task cap reached (${s.tasksRun}/${limits.maxTasksPerSession})`;
    if (limits.maxSessionTokens - s.tokensUsed < limits.minTokensToStart) return `session token cap reached (${s.tokensUsed}/${limits.maxSessionTokens})`;
    if (s.tokensUnknown > 0) return 'a previous task reported no token usage; the session budget cannot be trusted';
    const others = busy();
    if (others.length) return `busy machine: ${others.slice(0, 3).map((p) => `${p.name} pid ${p.pid}`).join(', ')}${others.length > 3 ? ` (+${others.length - 3})` : ''}`;
    return null;
  }

  /** Wrap a launcher / shell so that every agent or test call first checks STOP and the task's wall clock */
  function guarded(fn, deadline, flags, kind) {
    return async (...args) => {
      const opts = args[args.length - 1] ?? {};
      if (stopped()) {
        flags.stopped = true;
        return { exitCode: null, timedOut: false, durationMs: 0, error: 'STOPPED by the STOP file', stdoutTail: '', stderrTail: 'STOPPED by the STOP file' };
      }
      const left = deadline - now();
      if (left <= 0) {
        flags.overTime = true;
        return { exitCode: null, timedOut: true, durationMs: 0, error: `task wall clock (${limits.taskMinutes} min) used up`, stdoutTail: '', stderrTail: 'wall clock used up' };
      }
      flags.calls[kind] = (flags.calls[kind] ?? 0) + 1;
      args[args.length - 1] = { ...opts, timeoutMs: Math.max(1_000, Math.min(opts.timeoutMs ?? left, left)) };
      return fn(...args);
    };
  }

  /** Run the oldest inbox task, if the gates allow it. Returns the report text or a { skipped } note */
  async function runNext() {
    ensure();
    if (active || list('running').length) return { skipped: 'another task is running (one task at a time)' };
    const first = list('inbox')[0];
    if (!first) return { skipped: 'inbox empty' };
    const id = first.slice(0, -5);
    const s = session();
    const why = gate(s);
    if (why) return { stopped: why, report: stoppedReport(id, why) };

    active = true;
    const started = now();
    const deadline = started + limits.taskMinutes * 60_000;
    const flags = { stopped: false, overTime: false, calls: {} };
    const input = readJson(box('inbox', first), null);
    fs.renameSync(box('inbox', first), box('running', first));
    try {
      // re-check at claim time (the frozen list or the file could have changed since submit)
      const { task, bridge, errors } = checkTask(input, { limits, frozen: frozen() });
      if (errors.length) {
        return finish(id, { id, status: 'RED', verify: { verdict: 'REFUSED', reasons: errors }, summary: ['Refused by the bridge before any agent call.', ...errors], log: null });
      }
      const clamped = { ...task, max_minutes: Math.min(task.max_minutes, limits.taskMinutes), max_attempts: 1, setup: task.setup ?? [] };
      const mdFile = box('running', `${task.id}.md`);
      fs.writeFileSync(mdFile, toTaskMarkdown(clamped, `${NO_SHELL_LINE}

(written by tools/agy-bridge from ${first}; max_minutes clamped to ${clamped.max_minutes}, fix rounds ${bridge.fixRounds ?? limits.fixRounds})`));
      if (stopped()) {
        fs.rmSync(mdFile, { force: true });
        fs.renameSync(box('running', first), box('inbox', first));
        return { stopped: 'STOP file present', report: stoppedReport(id, 'STOP file present') };
      }
      const tokenCap = Math.min(limits.maxTaskTokens, limits.maxSessionTokens - s.tokensUsed);
      const fixRounds = Math.min(bridge.fixRounds ?? limits.fixRounds, limits.fixRounds);
      const { launch, runShell } = require(path.join(ORCH, 'lib', 'proc'));
      const createAdapter = d.createAdapter ?? require(path.join(ORCH, 'lib', 'adapters')).createAdapter;
      const inner = createAdapter('team-agy', {
        ...(d.agentOptions ?? {}),
        testCommand: bridge.teamTest ?? clamped.acceptance[0],
        fixRounds,
        tokenCap,
        launcher: guarded(d.launcher ?? launch, deadline, flags, 'agent'),
        shell: guarded(d.shell ?? runShell, deadline, flags, 'test'),
      });
      const adapter = {
        ...inner,
        name: inner.name,
        async run(ctx) {
          if (stopped()) {
            flags.stopped = true;
            return { completion: 'error', exitCode: null, timedOut: false, durationMs: 0, agentReport: null, detail: 'STOPPED by the STOP file before the agent started' };
          }
          return inner.run({ ...ctx, timeoutMs: Math.min(ctx.timeoutMs, Math.max(1_000, deadline - now())) });
        },
      };
      const delegate = d.delegate ?? require(path.join(ORCH, 'lib', 'runner')).delegate;
      const v = await delegate({ ...(d.delegateOptions ?? {}), taskFile: mdFile, adapter, repo, commandTimeoutMs: Math.max(60_000, Math.min(10 * 60_000, deadline - now())) });
      const team = (v.attempts ?? []).map((a) => a.agentOutput?.team).filter(Boolean);
      const tokens = team.reduce((n, t) => n + (Number(t.tokensSpent) || 0), 0);
      const unknown = team.length === 0 && (flags.calls.agent ?? 0) > 0;
      const rounds = team.reduce((n, t) => n + Math.max(0, (t.tests?.length ?? 0) - 1), 0);
      const denied = (v.attempts ?? []).flatMap((a) => a.agentOutput?.deniedActions ?? []).map((x) => (x.displayName ? `${x.action} (${x.displayName})` : String(x.action ?? x)));
      let diffStat = null;
      try {
        diffStat = d.diffStat ? d.diffStat(v) : require(path.join(ORCH, 'lib', 'git')).git(repo, ['diff', '--shortstat', v.baseCommit, v.headCommit]).trim() || '0 files changed';
      } catch (err) {
        diffStat = `unavailable: ${cut(err.message, 80)}`;
      }
      const status = flags.stopped || stopped() ? 'STOPPED' : v.verdict === 'PASS' ? 'GREEN' : 'RED';
      const s2 = session();
      writeJson(SESSION, { ...s2, tasksRun: s2.tasksRun + 1, tokensUsed: s2.tokensUsed + tokens, tokensUnknown: s2.tokensUnknown + (unknown ? 1 : 0) });
      const summary = [
        `orchestrator verdict ${v.verdict} on branch ${v.branch} (not merged, not pushed)`,
        ...(v.reasons ?? []).slice(0, 4).map((r) => `reason: ${r}`),
        `acceptance: ${(v.acceptance ?? []).map((c) => c.exitCode ?? 'not run').join(', ') || 'none'}`,
        `tokens ${tokens}${unknown ? ' (agent reported no usage)' : ''} of task cap ${tokenCap}; fix rounds ${rounds}/${fixRounds}`,
        flags.stopped ? 'STOP file seen during the task: remaining agent and test calls were refused' : null,
        flags.overTime ? `wall clock of ${limits.taskMinutes} min used up: remaining calls were refused` : null,
        v.model?.mismatch ? `model mismatch: requested ${v.model.requested}, reported ${v.model.reported}` : null,
      ].filter(Boolean).slice(0, limits.summaryLines);
      return finish(id, {
        id,
        status,
        verify: { verdict: v.verdict, reasons: (v.reasons ?? []).map((r) => cut(r, 200)), acceptance: (v.acceptance ?? []).map((c) => `[${c.exitCode ?? 'not run'}] ${cut(c.command, 120)}`), frozenMismatches: v.frozen?.mismatches?.length ?? null },
        diffStat,
        changedFiles: v.changedFiles ?? [],
        deniedActions: denied,
        tokensUsed: tokens,
        tokenCap,
        roundsUsed: rounds,
        fixRoundsAllowed: fixRounds,
        minutes: Math.round((now() - started) / 600) / 100,
        branch: v.branch,
        summary,
        log: path.relative(repo, path.join(ORCH, 'tasks', 'runs', v.task, 'verdict.json')).replace(/\\/g, '/'),
      });
    } catch (err) {
      return finish(id, { id, status: 'RED', verify: { verdict: 'ERROR', reasons: [cut(err.message, 300)] }, summary: ['The bridge or the orchestrator failed before a verdict.', cut(err.message, 200)], log: null });
    } finally {
      active = false;
    }
  }

  function finish(id, r) {
    const text = writeReport(r);
    for (const f of [`${id}.json`, `${id}.md`]) {
      const src = box('running', f);
      if (fs.existsSync(src)) fs.renameSync(src, box('done', f));
    }
    return { report: text, status: r.status };
  }

  /** Daemon: run tasks one at a time until the inbox is empty (once) or a gate stops it */
  async function serve({ pollMs = 5_000, once = false, log = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    ensure();
    for (;;) {
      if (stopped()) return { ended: 'STOP file present' };
      const r = await runNext();
      if (r.stopped) {
        log(`stopped: ${r.stopped}`);
        return { ended: r.stopped };
      }
      if (r.status) log(`report written: ${r.status}`);
      if (r.skipped && once) return { ended: r.skipped };
      if (r.skipped) await sleep(pollMs);
    }
  }

  return { submit, status, report, next, stop, runNext, serve, newSession, session, limits, paths: { mailbox, STOP, SESSION } };
}

module.exports = { createBridge, checkTask, fitReport, toTaskMarkdown, overlaps, isOwnBridgeProcess, splitCommandLine, DEFAULT_LIMITS, BRIDGE_FORBIDDEN, NO_SHELL_LINE };
