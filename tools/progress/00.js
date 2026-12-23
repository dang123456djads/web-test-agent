#!/usr/bin/env node
'use strict';
// Research progress: reads KE-HOACH.md, checks the steps that leave files behind, and prints
// what is running, what comes next and who does it. Read-only: writes nothing, calls no LLM.
//   node tools/progress/00.js [--all]      shortcuts: .\00 (PowerShell), /00 (Claude Code)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const APP = path.join(ROOT, 'web-test-agent');
const LINE = /^- \[([ x~])\] \*\*([A-Z]\d+)\*\* \(([^)]*)\) (.+)$/;

function parsePlan(text) {
  const steps = [];
  let group = '';
  for (const line of text.split(/\r?\n/)) {
    const h = line.match(/^## ([A-Z])\. (.+)$/);
    if (h) group = `${h[1]}. ${h[2]}`;
    const m = line.match(LINE);
    if (!m) {
      if (/^- \[.?\] \*\*/.test(line)) throw new Error(`KE-HOACH.md: không đọc được dòng: ${line}`);
      continue;
    }
    const [who, ...rest] = m[3].split(';').map((s) => s.trim());
    const get = (k) => rest.find((r) => r.startsWith(`${k}:`))?.slice(k.length + 1).trim();
    steps.push({
      id: m[2], group, who, text: m[4], mark: m[1],
      after: (get('sau') || '').split(',').map((s) => s.trim()).filter(Boolean),
      check: get('kiểm') || null, optional: rest.includes('tuỳ chọn'),
    });
  }
  const ids = new Set(steps.map((s) => s.id));
  if (ids.size !== steps.length) throw new Error('KE-HOACH.md: có mã bước bị trùng');
  for (const s of steps) for (const a of s.after) if (!ids.has(a)) throw new Error(`KE-HOACH.md: ${s.id} chờ bước không tồn tại ${a}`);
  return steps;
}

// ─── Checks on real files: { done, count?, total?, note? } ──────
const ls = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
const tracked = (rel) => {
  try { return execFileSync('git', ['ls-files', '--', rel], { cwd: ROOT, encoding: 'utf-8' }).trim() !== ''; } catch { return false; }
};
const RQ1 = path.join(APP, 'experiments', 'generated-rq3-v1.5-claude');
const matrices = (suffix) => ['detailed', 'vague'].filter((s) => ls(path.join(APP, 'reports', 'defects-v1.5-claude', s + suffix)).some((f) => /^defect-matrix-.*\.json$/.test(f))).length;
const outOf = (count, total, note) => ({ done: count >= total, count, total, note });

/** Live counter of a running RQ3 matrix, from its console log in the temp folder */
function matrixRuns(prefix) {
  const parts = [];
  for (const [set, name] of [['detailed', 'chi tiết'], ['vague', 'mơ hồ']]) {
    try {
      const log = path.join(os.tmpdir(), `${prefix}-${set}.log`);
      const last = fs.readFileSync(log, 'utf-8').match(/^\[ *\d+\/\d+\]/gm).pop().replace(/[[\] ]/g, '');
      parts.push(`${name} ${last} lượt, lúc ${fs.statSync(log).mtime.toLocaleTimeString('vi-VN')}`);
    } catch { /* not started */ }
  }
  return parts.join('; ') || undefined;
}

/** Live counter of the resumable full-agent matrices: saved (repeat, scenario) units */
function savedUnits() {
  return [['detailed', 'chi tiết', 186], ['vague', 'mơ hồ', 170]].map(([set, name, total]) => {
    const dir = path.join(APP, 'reports', 'defects-v1.5-claude', `${set}-full-agent`, '_parts');
    const n = ls(dir).reduce((sum, file) => sum + fs.readFileSync(path.join(dir, file), 'utf-8').split('\n').length - 1, 0);
    return `${name} ${n}/${total} nhóm lượt đã lưu`;
  }).join('; ');
}

const CHECKS = {
  'addendum-v1.5': () => ({ done: tracked('web-test-agent/docs/rq3-analysis-plan-v1.5-addendum.md') }),
  'addendum-v1.6': () => ({ done: tracked('web-test-agent/docs/rq4-addendum-v1.6.md') }),
  'addendum-v1.7': () => ({ done: tracked('web-test-agent/docs/rq2-addendum-v1.7.md') }),
  'rq2-matrix': () => ({ done: ls(path.join(APP, 'reports', 'mutations-v1.7-claude')).some((f) => /^mutation-matrix-.*\.json$/.test(f)) }),
  'rq1-units': () => {
    let n = 0, last = 0;
    for (const set of ['demo-site-v1', 'demo-site-vague-v1'])
      for (const spec of ls(path.join(RQ1, set)))
        for (const r of ls(path.join(RQ1, set, spec)).filter((x) => /^r\d+$/.test(x))) {
          const f = path.join(RQ1, set, spec, r, '_run.meta.json');
          if (!fs.existsSync(f)) continue;
          n++;
          last = Math.max(last, fs.statSync(f).mtimeMs);
        }
    return outOf(n, 30, last ? `lượt gần nhất ${new Date(last).toLocaleString('vi-VN')}` : undefined);
  },
  'rq1-clean': () => ({ done: ls(RQ1).some((f) => /^_clean-run-.*\.json$/.test(f)) }),
  'rq1-report': () => ({ done: tracked('web-test-agent/docs/results/RQ1-CLAUDE.md') }),
  'rq3-matrix': () => outOf(matrices(''), 2, matrixRuns('rq3')),
  'rq3-secondary': () => outOf(matrices('-full-agent'), 2, savedUnits()),
  'baseline-modules': () => outOf(ls(path.join(ROOT, 'baseline-kit', 'specs')).filter((f) => f.endsWith('.js') && f !== 'example.js').length, 10),
  'baseline-freeze': () => ({ done: tracked('web-test-agent/docs/rq3-baseline-freeze-v1.md') }),
  'todomvc-freeze': () => ({ done: tracked('web-test-agent/docs/rq1-todomvc-freeze-v1.md') }),
};

/** A step with a check is judged by the check only; the others by their mark */
function evaluate(steps, checks = CHECKS) {
  const out = steps.map((s) => {
    if (!s.check) return { ...s, state: s.mark === 'x' ? 'done' : s.mark === '~' ? 'doing' : 'todo' };
    if (!checks[s.check]) throw new Error(`KE-HOACH.md: ${s.id} dùng phép kiểm không tồn tại "${s.check}"`);
    const r = checks[s.check]();
    return { ...s, ...r, state: r.done ? 'done' : r.count > 0 || s.mark === '~' ? 'doing' : 'todo' };
  });
  const done = new Set(out.filter((s) => s.state === 'done').map((s) => s.id));
  for (const s of out) s.waiting = s.after.filter((a) => !done.has(a));
  return out;
}

function render(steps, all) {
  const L = [];
  const isDone = (s) => s.state === 'done';
  const main = steps.filter((s) => !s.optional);
  const n = main.filter(isDone).length;
  const bar = (a, b, w = 24) => '█'.repeat(Math.round((w * a) / b)) + '░'.repeat(w - Math.round((w * a) / b));
  const line = (s) => `  ${s.id}  [${s.who}] ${s.text}${s.total ? `  → ${s.count}/${s.total}` : ''}${s.note ? ` (${s.note})` : ''}${s.optional ? '  (tuỳ chọn)' : ''}`;

  L.push('', 'TIẾN ĐỘ NGHIÊN CỨU', `${bar(n, main.length)} ${n}/${main.length} bước bắt buộc đã xong`, '');
  for (const g of [...new Set(steps.map((s) => s.group))]) {
    const inG = steps.filter((s) => s.group === g);
    L.push(`  ${bar(inG.filter(isDone).length, inG.length, 10)} ${inG.filter(isDone).length}/${inG.length}  ${g}`);
  }
  const doing = steps.filter((s) => s.state === 'doing');
  const ready = steps.filter((s) => s.state === 'todo' && !s.waiting.length);
  L.push('', 'ĐANG LÀM', ...(doing.length ? doing.map(line) : ['  (không có bước nào đang dở)']));
  const claude = (s) => s.who === 'Claude';
  L.push('', 'BƯỚC TIẾP THEO – Claude làm được ngay', ...(ready.some(claude) ? ready.filter(claude).map(line) : ['  (đang chờ bước khác)']));
  L.push('', 'BƯỚC TIẾP THEO – cần bạn hoặc người khác', ...(ready.some((s) => !claude(s)) ? ready.filter((s) => !claude(s)).map(line) : ['  (không có)']));
  if (all) {
    L.push('', 'CÒN CHỜ', ...steps.filter((s) => s.state === 'todo' && s.waiting.length).map((s) => `${line(s)}  [chờ ${s.waiting.join(', ')}]`));
    L.push('', 'ĐÃ XONG', ...steps.filter(isDone).map(line));
  } else L.push('', 'Xem toàn bộ: .\\00 --all · Kế hoạch: KE-HOACH.md');
  return L.join('\n');
}

function frozenLine() {
  try {
    const out = execFileSync('node', [path.join(ROOT, 'tools', 'check-frozen.js')], { cwd: ROOT, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] });
    return /effective rows: 22, mismatches: 0/.test(out) ? 'File đóng băng: 22/22 khớp' : 'CẢNH BÁO: file đóng băng bị lệch, chạy node tools/check-frozen.js';
  } catch {
    return 'CẢNH BÁO: file đóng băng bị lệch, chạy node tools/check-frozen.js';
  }
}

if (require.main === module) {
  try {
    const steps = evaluate(parsePlan(fs.readFileSync(path.join(ROOT, 'KE-HOACH.md'), 'utf-8')));
    console.log(render(steps, process.argv.includes('--all')));
    console.log(frozenLine());
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}

module.exports = { parsePlan, evaluate, render, CHECKS };
