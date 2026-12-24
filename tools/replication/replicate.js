#!/usr/bin/env node
'use strict';
// ============================================================
// tools/replication/replicate.js – repeat the study's measurements on this computer and compare
// every single run with the stored one. No LLM is called. See docs in web-test-agent/docs/TAI-LAP.md
//
//   node tools/replication/replicate.js --data-only      stored data and documents only (Node is enough)
//   node tools/replication/replicate.js                  + one repeat in a real browser:
//        RQ1 all scenarios on the clean page, RQ2 all conditions, RQ3 generation 1, the author's suite
//   node tools/replication/replicate.js --all            + RQ3 generations 2-3 and the v1.8 experiment
//        [--workers N] [--out <dir>]
// Exit code: 0 = everything equal, 1 = a difference or a failed check, 2 = usage error.
// The stored records are never changed; the new ones go to --out (default web-test-agent/tmp/, git-ignored).
// ============================================================
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fork, spawnSync } = require('child_process');
const { APP, SETS, AUTHOR, compute, killTable, healTable } = require('../analysis/report-data');

const REPO = path.resolve(__dirname, '..', '..');
const CHECKS = [
  ['File đóng băng của kế hoạch RQ3', 'tools/check-frozen.js'],
  ['File đóng băng của phần TodoMVC', 'tools/todomvc-freeze/check-todomvc-frozen.js'],
  ['Bảng, hình và tài liệu khớp dữ liệu gốc', 'tools/analysis/report-tables.js', '--check'],
];

function parseArgs(argv) {
  const a = { all: false, dataOnly: false, workers: Math.max(1, Math.min(6, Math.floor(os.cpus().length / 3))), out: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--all') a.all = true;
    else if (argv[i] === '--data-only') a.dataOnly = true;
    else if (argv[i] === '--workers') a.workers = Number(argv[++i]);
    else if (argv[i] === '--out') a.out = path.resolve(argv[++i] ?? '');
    else throw new Error(`unknown option ${argv[i]}`);
  }
  if (!Number.isInteger(a.workers) || a.workers < 1) throw new Error('--workers must be a positive integer');
  if (a.all && a.dataOnly) throw new Error('--all and --data-only exclude each other');
  a.out ??= path.join(APP, 'tmp', `tai-lap-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  for (const dir of ['reports', 'experiments', 'data', 'docs']) {
    const rel = path.relative(path.join(APP, dir), a.out);
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error(`--out must not be inside web-test-agent/${dir}`);
  }
  return a;
}

/** Stored verdict per cell; the experiments had no mixed cell, so every repeat must agree */
function storedCells(records, cellOf) {
  const cells = new Map();
  for (const r of records) {
    const cell = cellOf(r);
    const old = cells.get(cell);
    if (old && old.verdict !== r.verdict) throw new Error(`stored repeats differ for ${cell}`);
    if (!old) cells.set(cell, r);
  }
  return cells;
}

/** Differences between stored cells and rerun records; `fields` are compared besides the verdict */
function compareCells(stored, records, fields = []) {
  const diff = [];
  for (const r of records) {
    const s = stored.get(r.cell);
    if (!s) diff.push({ cell: r.cell, field: 'cell', stored: 'không có', rerun: r.verdict });
    else for (const f of ['verdict', ...fields]) if ((s[f] ?? null) !== (r[f] ?? null)) diff.push({ cell: r.cell, field: f, stored: s[f] ?? null, rerun: r[f] ?? null });
  }
  return diff;
}

/** Groups of runs: jobs, the stored cells they must equal, and the headline numbers made from them */
function plan(d, all) {
  const json = (rel) => JSON.parse(fs.readFileSync(path.join(APP, rel), 'utf-8'));
  const defectIds = d.rq3.catalog.map((c) => c.id);
  const scenarioCell = (r) => `${r.scenarioId}|${r.defectId ?? ''}`;
  const groups = [];

  const generated = (key, title, metas, matrixFile, fullGens, numbers) => {
    const jobs = metas.flatMap((meta) => {
      const gen = Number(/\/r(\d+)\/_run\.meta\.json$/.exec(meta)[1]);
      return json(meta).verdicts.filter((v) => v.accepted).map((v) => ({ kind: 'scenario', dir: path.posix.dirname(meta), scenarioId: v.scenarioId, gen, defects: fullGens.includes(gen) ? defectIds : [] }));
    });
    const genOf = new Map(jobs.map((j) => [j.scenarioId, j.gen]));
    groups.push({
      key, title, jobs, expected: jobs.reduce((n, j) => n + 1 + j.defects.length, 0),
      stored: storedCells(json(matrixFile).records, scenarioCell), fields: ['failureKind'],
      numbers: (records) => numbers((gens) => {
        const list = records.filter((r) => gens.includes(genOf.get(r.scenarioId)));
        return killTable(list, 1);
      }, records),
    });
  };
  const GENS = [1, 2, 3];
  for (const { key } of SETS) {
    const metas = d.src[`rq1.${key}`].filter((f) => f.endsWith('_run.meta.json'));
    const label = key === 'detailed' ? 'yêu cầu chi tiết' : 'yêu cầu mơ hồ';
    generated(`rq3.${key}`, `RQ1 và RQ3, ${label}`, metas, d.src[`rq3.${key}`][0], all ? GENS : [1], (table, records) => {
      const valid = killTable(records.filter((r) => r.defectId === null), 1).valid.size;
      const out = [[`RQ1, ${label}: kịch bản hợp lệ`, `${d.rq1[key].valid}/${d.rq1[key].accepted}`, `${valid}/${d.rq1[key].accepted}`]];
      for (const g of all ? GENS : [1]) out.push([`RQ3, ${label}: lỗi phát hiện, lần sinh ${g}`, d.rq3.sets[key].perGeneration[g - 1].length, table([g]).detected.length]);
      if (all) out.push([`RQ3, ${label}: lỗi phát hiện, cả ba lần sinh`, d.rq3.sets[key].detected.length, table(GENS).detected.length]);
      return out;
    });
    if (all) {
      const src = d.src[`observation.${key}`];
      generated(`observation.${key}`, `Thử nghiệm bổ sung, ${label}`, src.filter((f) => f.endsWith('_run.meta.json')), src[src.length - 2], GENS, (table) => [
        [`Bổ sung quan sát, ${label}: lỗi phát hiện`, d.observation[key].after, table(GENS).detected.length],
      ]);
    }
  }

  const breaking = d.rq2.breaking.map((b) => b.id);
  const [rules, claude] = d.src.rq2;
  const mutations = json(rules).catalog.map((c) => c.id);
  for (const [name, file, configuration, withReplay, original] of [
    ['không có cơ chế', rules, 'baseline', false, d.rq2.none], ['luật', rules, 'full-agent', false, d.rq2.rules], ['luật và câu trả lời đã lưu của Claude', claude, 'full-agent', true, d.rq2.claude],
  ]) {
    groups.push({
      key: `rq2.${configuration}${withReplay ? '.claude' : ''}`, title: `RQ2, ${name}`, expected: mutations.length,
      jobs: mutations.map((mutationId) => ({ kind: 'mutation', mutationId, configuration, withReplay })),
      stored: storedCells(json(file).records.filter((r) => r.configuration === configuration), (r) => r.mutationId),
      fields: ['failureKind', 'healingStatus', 'llmCalls'],
      numbers: (records) => {
        const h = healTable(records, 1);
        return [[`RQ2, ${name}: thay đổi được phục hồi`, `${original.count}/${breaking.length}`, `${breaking.filter((id) => h.healed.has(id)).length}/${breaking.length}`]];
      },
    });
  }

  const lines = (rel) => fs.readFileSync(path.join(APP, rel), 'utf-8').trim().split('\n').map((l) => JSON.parse(l));
  const chunk = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
  for (const [key, title, file, field] of [['author.defects', 'Bộ test của tác giả, lỗi cài sẵn', `${AUTHOR}/defect-run/runs.jsonl`, 'defectId'], ['author.mutations', 'Bộ test của tác giả, thay đổi giao diện', `${AUTHOR}/mutation-run/runs.jsonl`, 'mutationId']]) {
    const stored = storedCells(lines(file), (r) => `${r.scenarioId}|${r[field] ?? ''}`);
    const specs = [...new Set([...stored.values()].map((r) => r.scenarioId))];
    const ids = [null, ...(field === 'defectId' ? defectIds : mutations)].filter((id) => stored.has(`${specs[0]}|${id ?? ''}`));
    groups.push({
      key, title, stored, expected: specs.length * ids.length, fields: ['failureKind'],
      jobs: specs.flatMap((scenarioId) => chunk(ids, 9).map((part) => ({ kind: 'author', scenarioId, field, ids: part }))),
      numbers: (records) => {
        if (field === 'defectId') return [['Bộ test của tác giả: lỗi phát hiện', d.authorSuite.detected.length, killTable(records, 1).detected.length]];
        const broken = breaking.filter((id) => records.some((r) => r.mutationId === id && r.verdict === 'FAIL'));
        return [['RQ4, bộ test của tác giả: thay đổi cần sửa', d.rq4.author.length, broken.length]];
      },
    });
  }
  return groups;
}

/** Runs all jobs on N worker processes; onDone(job, records) as they finish. A failed job is reported, not retried. */
function runJobs(jobs, workers, onDone) {
  return new Promise((resolve) => {
    const queue = [...jobs];
    const failed = [];
    let alive = 0;
    const open = () => {
      const child = fork(path.join(__dirname, 'worker.js'), { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
      let current = null;
      alive++;
      const next = () => {
        current = queue.shift() ?? null;
        child.send(current ?? 'stop');
      };
      child.on('message', (m) => {
        if (m.error) failed.push({ job: current, error: m.error });
        else if (m.records) onDone(current, m.records);
        next();
      });
      child.on('exit', (code) => {
        if (current) failed.push({ job: current, error: `worker ended with code ${code}` });
        if (--alive === 0) {
          for (const job of queue) failed.push({ job, error: 'no worker left' });
          resolve(failed);
        }
      });
    };
    for (let i = 0; i < Math.min(workers, jobs.length); i++) open();
  });
}

const row = (r) => `| ${r.map((v) => String(v).replace(/\|/g, '/')).join(' | ')} |`;

async function main() {
  const a = parseArgs(process.argv.slice(2));
  let ok = true;
  console.log('1. Dữ liệu đã lưu');
  // A Windows clone without long-path support silently misses files (see TAI-LAP.md)
  const missing = spawnSync('git', ['ls-files', '-d'], { cwd: REPO, encoding: 'utf-8' });
  if (missing.status !== 0) console.log('   BỎ QUA Kiểm tra tải về đủ file: thư mục này không phải bản git clone');
  else {
    const list = missing.stdout.split('\n').filter(Boolean);
    ok &&= list.length === 0;
    console.log(`   ${list.length ? `LỖI  Thiếu ${list.length} file so với git, ví dụ ${list[0]}` : 'ĐẠT  Tải về đủ file'}`);
  }
  for (const [name, ...cmd] of CHECKS) {
    const r = spawnSync(process.execPath, cmd, { cwd: REPO, encoding: 'utf-8' });
    ok &&= r.status === 0;
    console.log(`   ${r.status === 0 ? 'ĐẠT ' : 'LỖI '} ${name}`);
    if (r.status !== 0) console.log(`${r.stdout}${r.stderr}`.trim().split('\n').slice(-15).map((l) => `        ${l}`).join('\n'));
  }
  if (a.dataOnly) return ok;

  const groups = plan(compute(), a.all);
  const jobs = groups.flatMap((g) => g.jobs.map((j) => ({ ...j, group: g.key }))).map((j, no) => ({ ...j, no }));
  const total = groups.reduce((n, g) => n + g.expected, 0);
  console.log(`2. Chạy lại trên trình duyệt: ${total} lượt, ${a.workers} tiến trình, không gọi AI`);
  fs.mkdirSync(a.out, { recursive: true });
  const file = path.join(a.out, 'luot-chay.jsonl');
  const t0 = Date.now();
  const records = new Map(groups.map((g) => [g.key, []]));
  let done = 0;
  let shown = 0;
  const failed = await runJobs(jobs, a.workers, (job, list) => {
    records.get(job.group).push(...list);
    fs.appendFileSync(file, list.map((r) => JSON.stringify({ group: job.group, ...r }) + '\n').join(''));
    done += list.length;
    if (done / total >= shown + 0.1 || done === total) {
      shown = done / total;
      console.log(`   ${done}/${total} lượt, ${((Date.now() - t0) / 60000).toFixed(1)} phút`);
    }
  });
  for (const f of failed) console.log(`   LỖI KHI CHẠY ${f.job.group} ${f.job.scenarioId ?? f.job.mutationId}: ${f.error}`);

  const numbers = [];
  const cells = [];
  const diffs = [];
  for (const g of groups) {
    const list = records.get(g.key);
    const diff = compareCells(g.stored, list, g.fields);
    diffs.push(...diff.map((x) => ({ group: g.title, ...x })));
    cells.push([g.title, g.expected, list.length, new Set(diff.map((x) => x.cell)).size]);
    if (list.length === g.expected) numbers.push(...g.numbers(list).map(([n, s, r]) => [n, s, r, String(s) === String(r) ? 'có' : 'KHÔNG']));
  }
  const good = failed.length === 0 && diffs.length === 0 && cells.every((c) => c[1] === c[2]) && numbers.every((n) => n[3] === 'có');
  const version = (p) => JSON.parse(fs.readFileSync(path.join(APP, 'node_modules', p, 'package.json'), 'utf-8')).version;
  const git = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf-8' });
  const md = ['# Kết quả chạy lại', '',
    `${good ? 'Mọi lượt chạy giống dữ liệu đã lưu.' : '**Có khác biệt hoặc lượt chưa chạy được, xem bên dưới.**'} ${new Date().toISOString()}, ${((Date.now() - t0) / 60000).toFixed(1)} phút, ${a.workers} tiến trình, ${a.all ? 'mức đầy đủ (`--all`)' : 'mức thường'}, mỗi lượt chạy một lần.`, '',
    `Node ${process.version}, Playwright ${version('playwright')}, ${os.type()} ${os.release()}, commit \`${(git.stdout || '').trim() || 'không rõ'}\`. Không gọi AI.`, '',
    '## Số liệu chính', '', row(['Số liệu', 'Đã lưu', 'Chạy lại', 'Khớp']), row(['---', '---', '---', '---']), ...numbers.map(row), '',
    '## So từng lượt', '', 'So kết luận đạt hay lỗi, kiểu thất bại, và với RQ2 cả trạng thái phục hồi và số lần hỏi AI.', '',
    row(['Phần', 'Số lượt cần chạy', 'Đã chạy', 'Lượt khác']), row(['---', '---', '---', '---']), ...cells.map(row), '',
    ...(diffs.length ? ['## Khác biệt', '', row(['Phần', 'Lượt', 'Trường', 'Đã lưu', 'Chạy lại']), row(['---', '---', '---', '---', '---']), ...diffs.map((x) => row([x.group, x.cell, x.field, x.stored, x.rerun])), ''] : []),
    ...(failed.length ? ['## Lượt không chạy được', '', ...failed.map((f) => `- ${f.job.group} ${f.job.scenarioId ?? f.job.mutationId}: ${f.error.split('\n')[0]}`), ''] : [])].join('\n');
  fs.writeFileSync(path.join(a.out, 'KET-QUA.md'), md);
  console.log('3. So với dữ liệu đã lưu');
  for (const n of numbers) console.log(`   ${n[3] === 'có' ? 'KHỚP ' : 'KHÁC '} ${n[0]}: ${n[1]} → ${n[2]}`);
  console.log(`   Lượt khác: ${diffs.length ? cells.reduce((n, c) => n + c[3], 0) : 0}/${done}. Chi tiết: ${path.relative(process.cwd(), path.join(a.out, 'KET-QUA.md'))}`);
  return ok && good;
}

module.exports = { parseArgs, storedCells, compareCells, plan, runJobs };
if (require.main === module) {
  let usage = true;
  try { parseArgs(process.argv.slice(2)); usage = false; } catch (err) { console.error(err.message); }
  if (usage) process.exit(2);
  main().then((ok) => {
    console.log(ok ? 'KẾT LUẬN: khớp.' : 'KẾT LUẬN: CÓ KHÁC BIỆT.');
    process.exit(ok ? 0 : 1);
  }, (err) => { console.error(err); process.exit(1); });
}
