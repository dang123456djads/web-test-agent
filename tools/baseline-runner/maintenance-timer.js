#!/usr/bin/env node
'use strict';
// ============================================================
// tools/baseline-runner/maintenance-timer.js - stopwatch log for the RQ4 repair study (arm H: hand-written suite).
// NO TIMING IS EXECUTED BY THIS FILE: a human repairer runs start / stop. It only keeps order, clock and log honest.
//
//   init   --summary <summary.json> [--seed N]     or  --ids m1,m2,...   (the mutations that break the baseline)
//   next                                           which mutation is due
//   start  <mutationId>                            only the due one; the frozen suite must be restored first
//   stop   [--notes "text"]                        closes the open repair, appends one row to the log
//   --void <mutationId> --reason "text"            append a voiding row (never deletes a row): the latest valid row of that
//                                                  mutation stops counting and the mutation becomes due again
//   status                                         order, done / due / open, restore check
//   check                                          restore-frozen-suite check only (exit 1 when a file differs)
//
// Options (all commands): --kit <dir> (default baseline-kit)  --specs <dir> (default <kit>/specs)
//   --log <csv> (default <kit>/maintenance-log.csv)  --order <json> (default <kit>/maintenance-order.json)
//   --state <json> (default <kit>/maintenance-timer.state.json)
// Order: a seeded random permutation (mulberry32 + Fisher-Yates) of the mutations that break the baseline, written ONCE
//   at init together with a SHA-256 snapshot (LF-normalised) of every file in <specs>; it never overwrites.
// Restore check: before every start (so between mutations) every snapshot file must match again and no extra file may
//   exist; otherwise start is refused and the differing files are listed. Restore with git or the frozen copy.
// Log: <kit>/maintenance-log.csv, header mutation_id,order,start,stop,minutes,notes, one row appended per stop;
//   existing rows are never edited or removed, and a mutation that already has a row cannot be started again.
// ============================================================

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO = path.resolve(__dirname, '..', '..');
const HEADER = 'mutation_id,order,start,stop,minutes,notes';

// ─── pure helpers (tested) ───────────────────────────────────

/** deterministic PRNG in [0,1) from a 32-bit seed */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** seeded Fisher-Yates over a sorted copy, so the result depends only on the id SET and the seed */
function seededOrder(ids, seed) {
  const a = [...new Set(ids)].sort();
  const rnd = mulberry32(seed);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const sha256Lf = (buf) => crypto.createHash('sha256').update(buf.toString('utf8').replace(/\r\n/g, '\n'), 'utf8').digest('hex');

/** { 'rel/path.js': sha256 } of every file under dir (recursive, sorted, forward slashes) */
function snapshotDir(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((x, y) => x.name.localeCompare(y.name))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[path.relative(dir, p).replace(/\\/g, '/')] = sha256Lf(fs.readFileSync(p));
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out;
}

/** differences between the frozen snapshot and the folder now */
function diffSnapshot(expected, actual) {
  const problems = [];
  for (const f of Object.keys(expected)) {
    if (!(f in actual)) problems.push(`${f}: missing`);
    else if (actual[f] !== expected[f]) problems.push(`${f}: changed`);
  }
  for (const f of Object.keys(actual)) if (!(f in expected)) problems.push(`${f}: extra file`);
  return problems;
}

const csvCell = (v) => (/[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

const VOID_PREFIX = 'VOID:';

/** minimal CSV reader (quotes, doubled quotes, newlines inside quotes) */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') (row.push(cell), (cell = ''));
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

/** log rows after the header; a voiding row (notes start with "VOID:") cancels the latest valid row of the same mutation */
function logState(logFile) {
  if (!fs.existsSync(logFile)) return { valid: [], voided: [] };
  const rows = parseCsv(fs.readFileSync(logFile, 'utf8').replace(/^﻿/, '')).slice(1);
  const valid = [];
  const voided = [];
  for (const r of rows) {
    const rec = { id: r[0], order: r[1], start: r[2], stop: r[3], minutes: r[4], notes: r[5] || '' };
    if (rec.notes.startsWith(VOID_PREFIX)) {
      for (let i = valid.length - 1; i >= 0; i--) {
        if (valid[i].id === rec.id) {
          voided.push(...valid.splice(i, 1));
          break;
        }
      }
    } else valid.push(rec);
  }
  return { valid, voided };
}

/** mutation ids with a valid (not voided) row in the log */
function loggedIds(logFile) {
  return logState(logFile).valid.map((r) => r.id);
}

// ─── commands ────────────────────────────────────────────────

function paths(o) {
  const kit = o.kit || path.join(REPO, 'baseline-kit');
  return {
    kit,
    specs: o.specs || path.join(kit, 'specs'),
    log: o.log || path.join(kit, 'maintenance-log.csv'),
    order: o.order || path.join(kit, 'maintenance-order.json'),
    state: o.state || path.join(kit, 'maintenance-timer.state.json'),
  };
}

function readOrder(p) {
  if (!fs.existsSync(p.order)) throw new Error(`no order file (${p.order}): run init first`);
  return JSON.parse(fs.readFileSync(p.order, 'utf8'));
}

function restoreCheck(p, order) {
  return diffSnapshot(order.suiteHashes, snapshotDir(p.specs));
}

function dueMutation(order, logFile) {
  const done = new Set(loggedIds(logFile));
  return order.mutations.find((m) => !done.has(m.id)) || null;
}

function init(o) {
  const p = paths(o);
  if (fs.existsSync(p.order)) throw new Error(`${p.order} already exists; refusing to overwrite (the order is fixed once)`);
  let ids;
  if (o.ids) ids = o.ids.split(',').map((x) => x.trim()).filter(Boolean);
  else if (o.summary) {
    const s = JSON.parse(fs.readFileSync(o.summary, 'utf8').replace(/^﻿/, ''));
    if (!Array.isArray(s.mutations)) throw new Error('--summary has no "mutations" array (use the output of tools/baseline-runner/summarize.js)');
    ids = s.mutations.filter((m) => m.expectation !== 'control' && m.anySpecFailed).map((m) => m.mutationId);
  } else throw new Error('no data yet: give --summary <summarize.js output> (or --ids a,b,c)');
  if (!ids.length) throw new Error('no data yet: no mutation breaks the baseline in that summary');
  const seed = o.seed === undefined ? Math.floor(Date.now() % 4294967296) : Number(o.seed);
  if (!Number.isInteger(seed) || seed < 0) throw new Error('--seed must be a non-negative integer');
  const suite = snapshotDir(p.specs);
  if (!Object.keys(suite).length) throw new Error(`${p.specs} is empty: the frozen suite must exist before the study`);
  const ordered = seededOrder(ids, seed).map((id, i) => ({ id, order: i + 1 }));
  fs.mkdirSync(path.dirname(p.order), { recursive: true });
  fs.writeFileSync(p.order, JSON.stringify({ seed, createdAt: (o.now ? o.now() : new Date()).toISOString(), mutations: ordered, suiteHashes: suite }, null, 2) + '\n', { flag: 'wx' });
  if (!fs.existsSync(p.log)) fs.writeFileSync(p.log, HEADER + '\n', { flag: 'wx' });
  return { seed, count: ordered.length, first: ordered[0].id, files: Object.keys(suite).length };
}

function next(o) {
  const p = paths(o);
  const order = readOrder(p);
  const due = dueMutation(order, p.log);
  return due ? { done: false, mutation: due.id, order: due.order, total: order.mutations.length } : { done: true, total: order.mutations.length };
}

function start(o) {
  const p = paths(o);
  const order = readOrder(p);
  if (fs.existsSync(p.state)) throw new Error(`a repair is already open (${JSON.parse(fs.readFileSync(p.state, 'utf8')).mutation}); run stop first`);
  const due = dueMutation(order, p.log);
  if (!due) throw new Error('every mutation already has a row in the log: the study is finished');
  if (o.mutation !== due.id) throw new Error(`out of order: the due mutation is "${due.id}" (order ${due.order}), not "${o.mutation}"`);
  const problems = restoreCheck(p, order);
  if (problems.length) throw new Error(`restore the frozen suite before starting (${problems.length} difference(s)): ${problems.join('; ')}`);
  const at = (o.now ? o.now() : new Date()).toISOString();
  fs.writeFileSync(p.state, JSON.stringify({ mutation: due.id, order: due.order, start: at }, null, 2) + '\n', { flag: 'wx' });
  return { mutation: due.id, order: due.order, start: at };
}

function stop(o) {
  const p = paths(o);
  if (!fs.existsSync(p.state)) throw new Error('no repair is open: run start first');
  const st = JSON.parse(fs.readFileSync(p.state, 'utf8'));
  const at = o.now ? o.now() : new Date();
  const minutes = Math.round(((at - new Date(st.start)) / 60000) * 100) / 100;
  if (!(minutes >= 0)) throw new Error('the clock went backwards; not logging');
  if (!fs.existsSync(p.log)) fs.writeFileSync(p.log, HEADER + '\n', { flag: 'wx' });
  fs.appendFileSync(p.log, [st.mutation, st.order, st.start, at.toISOString(), minutes, o.notes || ''].map(csvCell).join(',') + '\n');
  fs.unlinkSync(p.state);
  return { mutation: st.mutation, order: st.order, minutes };
}

function voidRow(o) {
  const p = paths(o);
  const order = readOrder(p);
  if (!o.voidId) throw new Error('usage: --void <mutationId> --reason "text"');
  if (!o.reason || !o.reason.trim()) throw new Error('--reason "<text>" is required: say why the measurement is void');
  const entry = order.mutations.find((m) => m.id === o.voidId);
  if (!entry) throw new Error(`"${o.voidId}" is not in the order file`);
  if (fs.existsSync(p.state) && JSON.parse(fs.readFileSync(p.state, 'utf8')).mutation === o.voidId) throw new Error(`a repair of "${o.voidId}" is open; run stop first`);
  const target = logState(p.log).valid.filter((r) => r.id === o.voidId).pop();
  if (!target) throw new Error(`"${o.voidId}" has no valid row in the log to void`);
  const at = (o.now ? o.now() : new Date()).toISOString();
  const note = `${VOID_PREFIX} ${o.reason.trim()} (voids the row started ${target.start}, ${target.minutes} min)`;
  fs.appendFileSync(p.log, [o.voidId, entry.order, '', at, '', note].map(csvCell).join(',') + '\n');
  return { mutation: o.voidId, order: entry.order, voidedStart: target.start, voidedMinutes: target.minutes };
}

function status(o) {
  const p = paths(o);
  const order = readOrder(p);
  const done = new Set(loggedIds(p.log));
  const open = fs.existsSync(p.state) ? JSON.parse(fs.readFileSync(p.state, 'utf8')) : null;
  return {
    seed: order.seed,
    mutations: order.mutations.map((m) => ({ ...m, state: done.has(m.id) ? 'done' : open && open.mutation === m.id ? 'open' : 'todo' })),
    due: dueMutation(order, p.log),
    open,
    restore: restoreCheck(p, order),
  };
}

function check(o) {
  const p = paths(o);
  return restoreCheck(p, readOrder(p));
}

// ─── CLI ─────────────────────────────────────────────────────

function parseArgs(argv) {
  let [cmd, ...rest] = argv;
  const o = {};
  if (cmd === '--void') {
    if (rest.length < 1 || rest[0].startsWith('--')) throw new Error('usage: --void <mutationId> --reason "text"');
    o.voidId = rest[0];
    rest = rest.slice(1);
    cmd = 'void';
  }
  const pos = [];
  for (let i = 0; i < rest.length; i++) {
    const k = rest[i];
    if (k.startsWith('--')) {
      if (i + 1 >= rest.length) throw new Error(`missing value for ${k}`);
      const v = rest[++i];
      const key = k.slice(2);
      if (['kit', 'specs', 'log', 'order', 'state', 'summary'].includes(key)) o[key] = path.resolve(v);
      else if (['seed', 'ids', 'notes', 'reason'].includes(key)) o[key] = v;
      else throw new Error(`unknown option ${k}`);
    } else pos.push(k);
  }
  if (cmd === 'start') {
    if (pos.length !== 1) throw new Error('usage: start <mutationId>');
    o.mutation = pos[0];
  } else if (pos.length) throw new Error(`unexpected argument ${pos[0]}`);
  return { cmd, o };
}

function main(argv = process.argv.slice(2), log = (s) => console.log(s)) {
  const { cmd, o } = parseArgs(argv);
  switch (cmd) {
    case 'init': {
      const r = init(o);
      log(`order written: ${r.count} mutations, seed ${r.seed}, ${r.files} suite file(s) snapshotted; first: ${r.first}`);
      return r;
    }
    case 'next': {
      const r = next(o);
      log(r.done ? `finished (${r.total}/${r.total})` : `due: ${r.mutation} (${r.order}/${r.total})`);
      return r;
    }
    case 'start': {
      const r = start(o);
      log(`started ${r.mutation} (order ${r.order}) at ${r.start}`);
      return r;
    }
    case 'stop': {
      const r = stop(o);
      log(`stopped ${r.mutation}: ${r.minutes} minute(s) logged`);
      return r;
    }
    case 'void': {
      const r = voidRow(o);
      log(`voided the row of ${r.mutation} (started ${r.voidedStart}, ${r.voidedMinutes} min); it is due again`);
      return r;
    }
    case 'status': {
      const r = status(o);
      for (const m of r.mutations) log(`${String(m.order).padStart(2)}. ${m.id}  ${m.state}`);
      log(r.restore.length ? `suite NOT restored: ${r.restore.join('; ')}` : 'suite matches the frozen snapshot');
      return r;
    }
    case 'check': {
      const r = check(o);
      log(r.length ? `suite NOT restored: ${r.join('; ')}` : 'suite matches the frozen snapshot');
      if (r.length) process.exitCode = 1;
      return r;
    }
    default:
      throw new Error('usage: maintenance-timer.js init|next|start <id>|stop|status|check|--void <id> --reason "text" [options]');
  }
}

module.exports = { main, init, next, start, stop, status, check, voidRow, logState, seededOrder, snapshotDir, diffSnapshot, mulberry32, HEADER };

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error(`maintenance-timer: ${e.message}`);
    process.exitCode = 2;
  }
}
