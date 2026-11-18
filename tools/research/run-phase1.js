#!/usr/bin/env node
'use strict';
// ============================================================
// Phase-1 wrapper for RQ3 (plan docs/rq3-analysis-plan.md v1.3, section 9 + 10). Class C: supervisor only.
// It only CALLS the repo's frozen npm scripts with the plan's flags; it never edits a frozen file.
//
//   node tools/research/run-phase1.js --max-calls <N> --i-confirm-preflight [--approve-llm] [--only <stage>] [--dry-run]
//
// Stages (resumable; a completed stage is skipped on re-run):
//   preflight      clean tree, 22 hashes, tags, key booleans (never the value)
//   plan-check     rq3:generate --dry-run for detailed,vague (no call). The plan v1.3 has no separate live smoke step.
//   generate       LLM. rq3:generate --spec-set detailed,vague --repeats 3 --order repeat-first --max-calls N [--resume]
//                  (ONE command for both sets, as section 9 and section 7 "repeat-first" require; not one stage per set)
//   defects-baseline   per spec version: defects --config baseline --no-llm --repeat 3
//   defects-full-agent per spec version: defects --config full-agent --no-llm --repeat 2   (section 10)
//   analyze        rq3:analyze --matrix <baseline per set> --scenarios experiments/generated-rq3-v1.3 --out <new dir>
//   secondary      per spec version: rq3:secondary --baseline <m> --full-agent <m> --out <new dir>
// Stops: first failure, any hash mismatch, dirty tree, 429/quota ("resume tomorrow" + exact command),
// budget reached (continue with the same command), truncation or API error (reported, not retried).
// State: tools/research/runs/PHASE1/state.json + JOURNAL.md (git-ignored, journal append-only).
// ============================================================

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..');
const STAGES = ['preflight', 'plan-check', 'generate', 'defects-baseline', 'defects-full-agent', 'analyze', 'secondary'];
const LLM_STAGES = new Set(['generate']);
const SPEC_VERSIONS = ['demo-site-v1', 'demo-site-vague-v1'];
const GEN_DIR = 'experiments/generated-rq3-v1.3';
const OUT_ROOT = 'reports/rq3-phase1'; // web-test-agent/reports/rq3-phase1: a new folder; existing reports/* are never written
const TAGS = ['generator-frozen-v1.4', 'rq3-analysis-v3'];

class Stop extends Error {
  constructor(message, { exitCode = 1, resume = null } = {}) {
    super(message);
    this.exitCode = exitCode;
    this.resume = resume;
  }
}

function parseArgs(argv) {
  const a = { maxCalls: null, confirm: false, approveLlm: false, only: null, dryRun: false, maxAttemptsPerUnit: MAX_INVALID_PER_UNIT };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--max-calls') a.maxCalls = Number(argv[++i]);
    else if (k === '--i-confirm-preflight') a.confirm = true;
    else if (k === '--approve-llm') a.approveLlm = true;
    else if (k === '--only') a.only = argv[++i];
    else if (k === '--dry-run') a.dryRun = true;
    else if (k === '--max-attempts-per-unit') a.maxAttemptsPerUnit = Number(argv[++i]);
    else throw new Stop(`unknown option ${k}`, { exitCode: 2 });
  }
  if (!Number.isInteger(a.maxCalls) || a.maxCalls < 1 || a.maxCalls > 30) throw new Stop('--max-calls <1..30> is required (no unlimited default)', { exitCode: 2 });
  if (!a.confirm) throw new Stop('--i-confirm-preflight is required', { exitCode: 2 });
  if (a.only && !STAGES.includes(a.only)) throw new Stop(`--only must be one of ${STAGES.join(', ')}`, { exitCode: 2 });
  if (!Number.isInteger(a.maxAttemptsPerUnit) || a.maxAttemptsPerUnit < 1 || a.maxAttemptsPerUnit > 10) throw new Stop('--max-attempts-per-unit must be an integer 1..10 (default 3)', { exitCode: 2 });
  return a;
}

/** Stages that drive a browser / generation: they need a quiet machine (timeouts under load, see mutation-e2e). */
const QUIET_STAGES = new Set(['generate', 'defects-baseline', 'defects-full-agent']);

/**
 * Processes that would compete with a generate / matrix stage: node, jest, vite and Playwright's Chromium.
 * Excluded: this process, its ancestors (e.g. the npm / shell that started it) and its descendants.
 * The desktop Chrome / Edge of the user is not counted (only browsers from the ms-playwright cache or a
 * headless shell are). list: [{ pid, ppid, name, cmd, exe }].
 */
function blockingProcesses(list, selfPid = process.pid) {
  const byPid = new Map(list.map((p) => [p.pid, p]));
  const ancestors = new Set();
  for (let cur = byPid.get(selfPid); cur && !ancestors.has(cur.ppid); cur = byPid.get(cur.ppid)) ancestors.add(cur.ppid);
  const descendants = new Set([selfPid]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of list) if (!descendants.has(p.pid) && descendants.has(p.ppid)) { descendants.add(p.pid); grew = true; }
  }
  const isBlocking = (p) => {
    const name = String(p.name ?? '').toLowerCase();
    const text = `${p.cmd ?? ''} ${p.exe ?? ''}`.toLowerCase();
    if (/^node(\.exe)?$/.test(name)) return true; // node itself: jest, vite, ts-node, npm all run on it
    if (/jest|vite/.test(name)) return true;
    if (/ms-playwright|headless_shell|chrome-headless-shell/.test(text)) return true; // Playwright browsers only
    if (/^chromium(\.exe)?$/.test(name)) return true;
    return false;
  };
  return list.filter((p) => p.pid !== selfPid && !ancestors.has(p.pid) && !descendants.has(p.pid) && isBlocking(p));
}

/** Snapshot of running processes (Windows: CIM; elsewhere: ps). */
function listProcesses() {
  if (process.platform === 'win32') {
    const ps = "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine,ExecutablePath | ConvertTo-Json -Compress";
    const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 });
    const data = JSON.parse(r.stdout || '[]');
    return (Array.isArray(data) ? data : [data]).map((x) => ({ pid: x.ProcessId, ppid: x.ParentProcessId, name: x.Name, cmd: x.CommandLine, exe: x.ExecutablePath }));
  }
  const r = spawnSync('ps', ['-eo', 'pid=,ppid=,comm=,args='], { encoding: 'utf-8' });
  return r.stdout.split('\n').filter(Boolean).map((l) => {
    const m = l.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/);
    return m ? { pid: Number(m[1]), ppid: Number(m[2]), name: m[3], cmd: m[4], exe: '' } : null;
  }).filter(Boolean);
}

/** default system hooks; tests replace them */
function realDeps(repo = REPO) {
  const run = (cmd, args, cwd) => {
    const r = spawnSync(cmd, args, { cwd, encoding: 'utf-8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024 });
    return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  };
  const wta = path.join(repo, 'web-test-agent');
  return {
    repo,
    stateDir: path.join(repo, 'tools', 'research', 'runs', 'PHASE1'),
    trackedChanges: () => run('git', ['status', '--porcelain', '--untracked-files=no'], repo).out.trim(),
    frozen: () => {
      const r = run('node', ['tools/check-frozen.js'], repo);
      const m = r.out.match(/effective rows: (\d+), mismatches: (\d+)/);
      return { ok: r.status === 0 && !!m && m[1] === '22' && m[2] === '0', line: m ? m[0] : r.out.trim().split('\n').pop() };
    },
    tagExists: (t) => run('git', ['rev-parse', '-q', '--verify', `refs/tags/${t}`], repo).status === 0,
    keyFacts: () => {
      const f = path.join(wta, '.env');
      const exists = fs.existsSync(f);
      const defines = exists && /^\s*GEMINI_API_KEY\s*=\s*\S+/m.test(fs.readFileSync(f, 'utf-8'));
      return { envFileExists: exists, definesKey: defines, ignored: run('git', ['check-ignore', '-q', 'web-test-agent/.env'], repo).status === 0 };
    },
    npm: (script, args) => run('npm', ['run', '-s', script, '--', ...args], wta),
    listJson: (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => path.join(dir, f)) : []),
    exists: (p) => fs.existsSync(p),
    otherProcesses: () => blockingProcesses(listProcesses()),
    readRunsLog: (sv) => {
      const f = path.join(wta, GEN_DIR, sv, '_runs.jsonl');
      return fs.existsSync(f) ? fs.readFileSync(f, 'utf-8') : '';
    },
  };
}

function loadState(d) {
  try {
    return JSON.parse(fs.readFileSync(path.join(d.stateDir, 'state.json'), 'utf-8'));
  } catch {
    return { stages: {}, createdAt: new Date().toISOString() };
  }
}
function saveState(d, s) {
  fs.mkdirSync(d.stateDir, { recursive: true });
  s.updatedAt = new Date().toISOString();
  fs.writeFileSync(path.join(d.stateDir, 'state.json'), JSON.stringify(s, null, 2) + '\n');
}
function journal(d, line) {
  fs.mkdirSync(d.stateDir, { recursive: true });
  const f = path.join(d.stateDir, 'JOURNAL.md');
  if (!fs.existsSync(f)) fs.writeFileSync(f, '# PHASE1 journal (append-only)\n\n');
  fs.appendFileSync(f, `- ${new Date().toISOString()} ${line}\n`);
}

function resumeCommand(a) {
  const att = a.maxAttemptsPerUnit !== MAX_INVALID_PER_UNIT ? ` --max-attempts-per-unit ${a.maxAttemptsPerUnit}` : '';
  return `node tools/research/run-phase1.js --max-calls ${a.maxCalls} --i-confirm-preflight --approve-llm${att}`;
}

/** newest matrix json written into a stage folder */
function newestJson(d, dir) {
  const files = d.listJson(dir).sort();
  if (!files.length) throw new Stop(`no defect matrix .json found in ${dir}`);
  return files[files.length - 1];
}

/** invalid_* attempts per unit "<specVersion>/<specId>/r<repeat>", from the driver's _runs.jsonl files (read-only) */
const MAX_INVALID_PER_UNIT = 3;
function invalidAttempts(d) {
  const counts = {};
  for (const sv of SPEC_VERSIONS) {
    const text = d.readRunsLog(sv);
    if (!text) continue;
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let e;
      try {
        e = JSON.parse(line);
      } catch {
        continue;
      }
      if (!/^invalid_/.test(e.status ?? '')) continue;
      const key = `${e.specVersion ?? sv}/${e.specId}/r${e.repeat}`;
      counts[key] ??= { invalid_quota: 0, invalid_api: 0, invalid_truncated: 0 };
      if (e.status in counts[key]) counts[key][e.status]++;
    }
  }
  return counts;
}

const stageImpl = {
  preflight(d) {
    const tags = Object.fromEntries(TAGS.map((t) => [t, d.tagExists(t)]));
    const key = d.keyFacts();
    if (Object.values(tags).some((v) => !v)) throw new Stop(`missing tag(s): ${JSON.stringify(tags)}`);
    return { tags, ...key };
  },
  'plan-check'(d, a) {
    const r = d.npm('rq3:generate', ['--dry-run', '--spec-set', 'detailed,vague', '--repeats', '3', '--order', 'repeat-first', '--max-calls', String(a.maxCalls)]);
    if (r.status !== 0) throw new Stop(`rq3:generate --dry-run failed (exit ${r.status})`);
    const total = r.out.match(/Total\s*:\s*(\d+) unit\(s\), (\d+) LLM call\(s\) expected, (\d+) HTTP requests worst case/);
    return { units: total ? Number(total[1]) : null, expectedCalls: total ? Number(total[2]) : null, worstCaseHttp: total ? Number(total[3]) : null };
  },
  generate(d, a, st) {
    // Per-unit attempt cap (the frozen driver has none: an invalid_* unit writes no _run.meta.json, so every
    // --resume tries it again). Read the driver's own _runs.jsonl logs before any call.
    const counts = invalidAttempts(d);
    const truncated = Object.entries(counts).filter(([, c]) => c.invalid_truncated > 0);
    if (truncated.length) {
      throw new Stop(`invalid_truncated recorded for ${truncated.map(([u]) => u).join(', ')}: plan v1.3 section 7 / A13 - a rerun at the same output limit is not useful and raising it needs a new plan version; not retried`, { exitCode: 5 });
    }
    const cap = a.maxAttemptsPerUnit ?? MAX_INVALID_PER_UNIT;
    const over = Object.entries(counts).filter(([, c]) => c.invalid_quota + c.invalid_api >= cap);
    if (over.length) {
      throw new Stop(`unit(s) with ${cap}+ invalid attempts (quota/api): ${over.map(([u, c]) => `${u} (quota ${c.invalid_quota}, api ${c.invalid_api})`).join(', ')}; stopped for a human decision instead of retrying again`, { exitCode: 5 });
    }
    const resume = !!st.stages.generate?.started;
    const args = ['--spec-set', 'detailed,vague', '--repeats', '3', '--order', 'repeat-first', '--max-calls', String(a.maxCalls), ...(resume ? ['--resume'] : [])];
    st.stages.generate = { ...(st.stages.generate ?? {}), started: true };
    const r = d.npm('rq3:generate', args);
    const by = (r.out.match(/stopped by (\w+)/) ?? [])[1] ?? null;
    if (r.status === 0 && by === 'finished') return { stoppedBy: by, resume };
    if (by === 'quota' || /HTTP 429/.test(r.out)) throw new Stop('HTTP 429 / quota: stopped cleanly; resume tomorrow', { exitCode: 3, resume: resumeCommand(a) });
    if (by === 'budget') throw new Stop(`--max-calls ${a.maxCalls} reached; units left`, { exitCode: 3, resume: resumeCommand(a) });
    throw new Stop(`rq3:generate stopped by ${by ?? `exit ${r.status}`} (truncation / API error are reported, not retried)`);
  },
  'defects-baseline'(d) {
    return matrices(d, 'baseline', '3');
  },
  'defects-full-agent'(d) {
    return matrices(d, 'full-agent', '2');
  },
  analyze(d, a, st) {
    const base = st.stages['defects-baseline']?.result?.matrices ?? {};
    const args = [];
    for (const sv of SPEC_VERSIONS) args.push('--matrix', base[sv]);
    args.push('--scenarios', GEN_DIR, '--out', `${OUT_ROOT}/analysis`);
    const r = d.npm('rq3:analyze', args);
    if (r.status !== 0) throw new Stop(`rq3:analyze failed (exit ${r.status})`);
    return { out: `${OUT_ROOT}/analysis` };
  },
  secondary(d, a, st) {
    const base = st.stages['defects-baseline']?.result?.matrices ?? {};
    const full = st.stages['defects-full-agent']?.result?.matrices ?? {};
    const outs = {};
    for (const sv of SPEC_VERSIONS) {
      const r = d.npm('rq3:secondary', ['--baseline', base[sv], '--full-agent', full[sv], '--out', `${OUT_ROOT}/secondary/${sv}`]);
      if (r.status !== 0) throw new Stop(`rq3:secondary failed for ${sv} (exit ${r.status})`);
      outs[sv] = `${OUT_ROOT}/secondary/${sv}`;
    }
    return { outs };
  },
};

function matrices(d, config, repeat) {
  const out = {};
  for (const sv of SPEC_VERSIONS) {
    const scen = path.join(d.repo, 'web-test-agent', GEN_DIR, sv);
    if (!d.exists(scen)) throw new Stop(`no generated scenarios for ${sv} (${GEN_DIR}/${sv}); run the generate stage first`);
    const outDir = path.join(d.repo, 'web-test-agent', OUT_ROOT, config, sv);
    const r = d.npm('defects', ['--scenarios', `${GEN_DIR}/${sv}`, '--config', config, '--no-llm', '--repeat', repeat, '--output', outDir]);
    if (r.status !== 0) throw new Stop(`defects --config ${config} failed for ${sv} (exit ${r.status})`);
    out[sv] = newestJson(d, outDir);
  }
  return { matrices: out };
}

/** run the pipeline; returns { done: [...], skipped: [...], stoppedAt, reason, resume } */
function runPhase1(argv, d = realDeps()) {
  const a = parseArgs(argv);
  const st = loadState(d);
  const done = [];
  const skipped = [];
  const order = a.only ? [a.only] : STAGES;
  const dirty = d.trackedChanges();
  if (dirty) throw new Stop(`refused: the working tree has uncommitted tracked changes:\n${dirty}`);
  for (const stage of order) {
    if (st.stages[stage]?.status === 'completed') {
      skipped.push(stage);
      continue;
    }
    if (LLM_STAGES.has(stage) && !a.approveLlm) throw new Stop(`stage ${stage} makes real LLM calls: it needs --approve-llm`, { exitCode: 4 });
    // quiet-machine guard (no override flag): other node / jest / vite / Playwright-browser processes running
    if (QUIET_STAGES.has(stage) && !a.dryRun) {
      const others = d.otherProcesses();
      if (others.length) {
        throw new Stop(
          `stage ${stage} refused: the machine is not quiet; stop these processes first:\n${others.map((p) => `  pid ${p.pid} ${p.name} ${String(p.cmd ?? '').slice(0, 120)}`).join('\n')}`,
          { exitCode: 6 },
        );
      }
    }
    if (a.dryRun) {
      done.push(`${stage} (dry-run: not executed)`);
      continue;
    }
    const before = d.frozen();
    if (!before.ok) throw new Stop(`hash check failed before ${stage}: ${before.line}`);
    journal(d, `START ${stage}`);
    let result;
    try {
      result = stageImpl[stage](d, a, st);
    } catch (e) {
      st.stages[stage] = { ...(st.stages[stage] ?? {}), status: 'stopped', reason: e.message, at: new Date().toISOString() };
      saveState(d, st);
      journal(d, `STOP ${stage}: ${e.message}${e.resume ? ` | resume: ${e.resume}` : ''}`);
      throw e;
    }
    const after = d.frozen();
    if (!after.ok) {
      st.stages[stage] = { ...(st.stages[stage] ?? {}), status: 'stopped', reason: `hash mismatch after stage: ${after.line}` };
      saveState(d, st);
      journal(d, `STOP ${stage}: hash mismatch after stage`);
      throw new Stop(`hash check failed after ${stage}: ${after.line}`);
    }
    st.stages[stage] = { ...(st.stages[stage] ?? {}), status: 'completed', result, at: new Date().toISOString() };
    saveState(d, st);
    journal(d, `DONE ${stage} ${JSON.stringify(result)}`);
    done.push(stage);
  }
  return { done, skipped };
}

if (require.main === module) {
  try {
    const r = runPhase1(process.argv.slice(2));
    console.log(`phase1: done [${r.done.join(', ')}] skipped (already completed) [${r.skipped.join(', ')}]`);
  } catch (e) {
    console.error(`phase1: STOP: ${e.message}`);
    if (e.resume) console.error(`phase1: resume with: ${e.resume}`);
    process.exit(e.exitCode ?? 1);
  }
}

module.exports = { runPhase1, parseArgs, STAGES, LLM_STAGES, QUIET_STAGES, Stop, stageImpl, invalidAttempts, MAX_INVALID_PER_UNIT, blockingProcesses, listProcesses };
