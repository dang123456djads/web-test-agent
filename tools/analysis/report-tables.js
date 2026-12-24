#!/usr/bin/env node
'use strict';
// ============================================================
// Tables, figures and trace of the report, from raw run records (see report-data.js).
//   node tools/analysis/report-tables.js            write web-test-agent/docs/results/report/
//   node tools/analysis/report-tables.js --check    exit 1 when those files are out of date
// Both also compare every number with (a) the totals stored by the original tools and (b) the result
// documents. Any difference stops the run: it is reported, never adjusted. No LLM, no network.
// ============================================================
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { APP, AUTHOR, compute } = require('./report-data');
const { FIGURES, FEATURES, CATEGORIES, renderPng } = require('./report-figures');

const OUT = path.join(APP, 'docs', 'results', 'report');
const vn = (x, digits = 1) => x.toFixed(digits).replace('.', ',');
const int = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const rate = (a, b) => `${a}/${b} (${vn((100 * a) / b)}%)`;
const BREAKAGE = { missing: 'Locator cũ không còn khớp phần tử nào', multiple_match: 'Locator cũ khớp nhiều phần tử', wrong_element: 'Locator cũ khớp nhầm phần tử khác' };
const LABELS = { M1: 'M1: không chạm chức năng', M2: 'M2: kiểm tra kết quả yếu', M3: 'M3: kịch bản không hợp lệ', M4: 'M4: lỗi thực thi', M5a: 'M5a: kiểm tra lệch chỗ', M5b: 'M5b: thiếu trường hợp con' };

// ─── Tables ──────────────────────────────────────────────────
function tables(d) {
  const { detailed: D, vague: V } = d.rq1;
  const { detailed: RD, vague: RV } = d.rq3.sets;
  const { detailed: SD, vague: SV } = d.secondary;
  const { detailed: OD, vague: OV } = d.observation;
  const A = d.authorSuite;
  const nDef = d.rq3.catalog.length;
  const nMut = d.rq4.total;
  const out = [];
  const add = (section, name, title, src, note, head, rows) => out.push({ section, no: out.length + 1, name, title, src, note, head, rows });

  add('RQ1. Sinh kịch bản từ yêu cầu', 'rq1-tong-hop', 'Kết quả sinh kịch bản', ['rq1.detailed', 'rq1.vague'],
    'Tỉ lệ hợp lệ cao hơn ở yêu cầu mơ hồ không có nghĩa là kịch bản tốt hơn: kiểm tra ít thì ít sai. Chỉ số "kiểm tra được kết quả" là mức thấp nhất. Ba lần sinh rất giống nhau nên khoảng nhỏ nhất – lớn nhất không phải khoảng tin cậy.',
    ['Chỉ số', 'Yêu cầu chi tiết', 'Yêu cầu mơ hồ'], [
      ['Kịch bản sinh ra (5 chức năng × 3 lần sinh)', D.generated, V.generated],
      ['Bộ luật kiểm định chấp nhận', rate(D.accepted, D.generated), rate(V.accepted, V.generated)],
      ['Hợp lệ: đạt cả 3 lần trên trang sạch', rate(D.valid, D.accepted), rate(V.valid, V.accepted)],
      ['– từng lần sinh: trung bình (nhỏ nhất – lớn nhất)', ...[D, V].map((s) => `${vn(s.validRate.mean)}% (${vn(s.validRate.min)} – ${vn(s.validRate.max)})`)],
      ['Hợp lệ và kiểm tra được kết quả', rate(D.observable, D.accepted), rate(V.observable, V.accepted)],
      ['Lượt gọi mô hình', D.calls, V.calls],
      ['Thời gian mỗi lượt gọi, giây: trung bình (nhỏ nhất – lớn nhất)', ...[D, V].map((s) => `${vn(s.latency.mean)} (${vn(s.latency.min)} – ${vn(s.latency.max)})`)],
    ]);
  add('RQ1. Sinh kịch bản từ yêu cầu', 'rq1-theo-chuc-nang', 'Kịch bản hợp lệ theo chức năng', ['rq1.detailed', 'rq1.vague'],
    'Số trong ngoặc là số kịch bản hợp lệ và kiểm tra được kết quả.',
    ['Chức năng', 'Yêu cầu chi tiết', 'Yêu cầu mơ hồ'],
    D.features.map((f) => [FEATURES[f.feature], ...[f, V.features.find((g) => g.feature === f.feature)].map((g) => `${g.valid}/${g.accepted} (${g.observable})`)]));

  add('RQ2. Tự phục hồi khi giao diện thay đổi', 'rq2-dieu-kien', 'Số thay đổi được phục hồi', ['rq2'],
    'Các thay đổi do tác giả thiết kế, trên một ứng dụng. Claude được gọi ở 6 thay đổi, quá ít để suy rộng.',
    ['Điều kiện', 'Phục hồi', 'Lặp', 'Ca chập chờn', 'Đối chứng đạt'], [
      ['Không có cơ chế', d.rq2.none], ['Luật, không dùng AI', d.rq2.rules], ['Luật và Claude', d.rq2.claude],
    ].map(([name, h]) => [name, rate(h.count, nMut), 3, h.flaky, `${h.controls}/${d.rq2.controls}`]));
  add('RQ2. Tự phục hồi khi giao diện thay đổi', 'rq2-loai-hong', 'Phục hồi theo kiểu hỏng', ['rq2'],
    'Khi locator cũ khớp nhầm phần tử khác, không bước nào báo hỏng nên cả luật lẫn Claude đều không được gọi. Đây là giới hạn của cách phát hiện hỏng.',
    ['Kiểu hỏng', 'Không có cơ chế', 'Luật', 'Luật và Claude'],
    d.rq2.byBreakage.map((b) => [BREAKAGE[b.breakage], `${b.none}/${b.total}`, `${b.rules}/${b.total}`, `${b.claude}/${b.total}`]));

  add('RQ3. Phát hiện lỗi cài sẵn', 'rq3-tong-hop', 'Kết quả phát hiện lỗi', ['rq3.detailed', 'rq3.vague'],
    'Không kết luận yêu cầu chi tiết tốt hơn: chênh lệch chỉ là 2 lỗi, và yêu cầu chi tiết đã nêu sẵn kết quả mong đợi của phần lớn lỗi (kế hoạch, mục 6.1).',
    ['Chỉ số', 'Yêu cầu chi tiết', 'Yêu cầu mơ hồ'], [
      [`Lỗi phát hiện trên ${nDef}`, rate(RD.detected.length, nDef), rate(RV.detected.length, nDef)],
      ['– từng lần sinh 1 · 2 · 3', ...[RD, RV].map((s) => s.perGeneration.map((g) => g.length).join(' · '))],
      ['Báo động giả: kịch bản thất bại trên trang sạch', ...[RD, RV].map((s) => rate(s.scenarios - s.valid, s.scenarios))],
      ['Ô chập chờn', RD.flaky, RV.flaky],
      ['Lượt chạy', int(RD.runs), int(RV.runs)],
    ]);
  add('RQ3. Phát hiện lỗi cài sẵn', 'rq3-nhom-loi', 'Lỗi phát hiện theo nhóm', ['rq3.detailed', 'rq3.vague'], null,
    ['Nhóm lỗi', 'Yêu cầu chi tiết', 'Yêu cầu mơ hồ'],
    Object.entries(CATEGORIES).map(([cat, label]) => {
      const ids = d.rq3.catalog.filter((c) => c.category === cat).map((c) => c.id);
      return [label, ...[RD, RV].map((s) => `${ids.filter((id) => s.detected.includes(id)).length}/${ids.length}`)];
    }));
  const labelCount = (s, l) => s.misses.filter((m) => m.label === l).length;
  add('RQ3. Phát hiện lỗi cài sẵn', 'rq3-ly-do-bo-sot', 'Vì sao bỏ sót', ['rq3.detailed.labels', 'rq3.vague.labels'],
    'Nhãn theo quy tắc của kế hoạch, mục 4. Ba nhãn M5 cần xem bằng tay do tác giả quyết định sau khi đã biết kết quả của cả hai bộ, khác quy trình đã đăng ký.',
    ['Lý do', `Yêu cầu chi tiết (${RD.misses.length} lỗi)`, `Yêu cầu mơ hồ (${RV.misses.length} lỗi)`],
    Object.entries(LABELS).map(([l, label]) => [label, labelCount(RD, l), labelCount(RV, l)]));
  add('RQ3. Phát hiện lỗi cài sẵn', 'rq3-che-loi', 'Phân tích phụ: bật tự phục hồi bằng luật có che lỗi không', ['secondary.detailed', 'secondary.vague'],
    'Chỉ đúng với 25 lỗi này. Bộ lỗi không được thiết kế để thử việc che lỗi, và phần AI bị tắt.',
    ['Chỉ số', 'Yêu cầu chi tiết', 'Yêu cầu mơ hồ'], [
      ['Lỗi phát hiện: tắt → bật', ...[SD, SV].map((s) => `${s.off} → ${s.on}`)],
      ['Cặp (lỗi, kịch bản) bắt được ở cả hai', SD.pairs.both, SV.pairs.both],
      ['Cặp bị che', SD.pairs.masked, SV.pairs.masked],
      ['Lượt có gọi tự phục hồi', ...[SD, SV].map((s) => `${int(s.attempted)}/${int(s.runs)}`)],
      ['– trong đó thành "đạt"', SD.attemptedPass, SV.attemptedPass],
    ]);

  add('Thử nghiệm bổ sung: cho AI thấy phần tử hiển thị giá trị', 'bo-sung-quan-sat', 'Trước và sau khi bổ sung 3 phần tử', ['observation.detailed', 'observation.vague'],
    'Thiết kế và đăng ký sau khi đã biết kết quả RQ3, nên không thay kết quả chính. Giả thuyết H1 được ủng hộ, H2 không được xác nhận. Các nhãn M5? của thử nghiệm này còn chờ tác giả quyết định.',
    ['Chỉ số', 'Yêu cầu chi tiết', 'Yêu cầu mơ hồ'], [
      [`Lỗi phát hiện trên ${nDef}`, ...[OD, OV].map((o) => `${o.before} → ${o.after}`)],
      ['– từng lần sinh, sau khi bổ sung', ...[OD, OV].map((o) => o.afterPerGeneration.join(' · '))],
      ['Lỗi bắt thêm · lỗi bị mất', ...[OD, OV].map((o) => `${o.gained.length} · ${o.lost.length}`)],
      ['Kịch bản hợp lệ', ...[OD, OV].map((o) => `${o.validBefore} → ${o.validAfter}`)],
      ['Báo động giả', ...[OD, OV].map((o) => `${o.falseBefore} → ${o.falseAfter}`)],
    ]);

  const only = (a, b) => a.filter((x) => !b.includes(x)).length;
  add('Đặt cạnh bộ test do tác giả viết', 'rq3-canh-bo-tac-gia', 'Lỗi phát hiện của hai bên', ['rq3.detailed', 'rq3.vague', 'author.defects'],
    'Tác giả biết trước danh sách lỗi và có dùng AI để sửa lỗi code. Chỉ mô tả, không kết luận bên nào hơn, kém hay ngang.',
    ['', 'Bộ tác giả', 'Agent', 'Chỉ bộ tác giả bắt được', 'Chỉ agent bắt được'], [
      ['Yêu cầu chi tiết', `${A.detailed.length}/${nDef}`, `${RD.detected.length}/${nDef}`, only(A.detailed, RD.detected), only(RD.detected, A.detailed)],
      ['Yêu cầu mơ hồ', `${A.vague.length}/${nDef}`, `${RV.detected.length}/${nDef}`, only(A.vague, RV.detected), only(RV.detected, A.vague)],
      [`Cả ${A.files} file`, `${A.detected.length}/${nDef}`, '–', '–', '–'],
    ]);
  const Q = d.rq4;
  add('Đặt cạnh bộ test do tác giả viết', 'rq4-can-sua', 'RQ4: số thay đổi giao diện cần người sửa', ['rq2', 'author.mutations'],
    'Bộ tác giả tìm phần tử theo tên hiển thị, kịch bản của agent tìm theo mã phần tử, nên đây không phải phép đo riêng tác dụng của tự phục hồi.',
    ['', `Cần sửa trên ${nMut}`, 'Chỉ bộ tác giả cần sửa', 'Chỉ agent cần sửa'], [
      ['Bộ test do tác giả viết', `${Q.author.length}/${nMut}`, '–', '–'],
      ['Agent, phục hồi bằng luật', `${Q.rules.length}/${nMut}`, only(Q.author, Q.rules), only(Q.rules, Q.author)],
      ['Agent, luật và Claude', `${Q.claude.length}/${nMut}`, only(Q.author, Q.claude), only(Q.claude, Q.author)],
    ]);

  const yes = (list, id) => (list.includes(id) ? 'x' : '');
  add('Phụ lục', 'phu-luc-25-loi', 'Từng lỗi cài sẵn ("x" là bắt được)', ['rq3.detailed', 'rq3.vague', 'observation.detailed', 'observation.vague', 'author.defects'], null,
    ['Lỗi', 'Mã', 'Agent, chi tiết', 'Agent, mơ hồ', 'Bổ sung quan sát, chi tiết', 'Bổ sung quan sát, mơ hồ', 'Bộ tác giả, chi tiết', 'Bộ tác giả, mơ hồ'],
    d.rq3.catalog.map((c) => [c.title, c.id, ...[RD.detected, RV.detected, OD.detectedAfter, OV.detectedAfter, A.detailed, A.vague].map((l) => yes(l, c.id))]));
  add('Phụ lục', 'phu-luc-23-thay-doi', 'Từng thay đổi giao diện ("x" là không cần người sửa)', ['rq2', 'author.mutations'], null,
    ['Thay đổi', 'Mã', 'Agent, luật', 'Agent, luật và Claude', 'Bộ tác giả'],
    d.rq2.breaking.map((b) => [b.title, b.id, ...[Q.rules, Q.claude, Q.author].map((l) => (l.includes(b.id) ? '' : 'x'))]));
  return out;
}

// ─── Comparison with stored totals and with the documents ────
function checks(d, app = APP) {
  const json = (rel) => JSON.parse(fs.readFileSync(path.join(app, rel), 'utf-8'));
  const out = [];
  const eq = (what, mine, theirs, where) => out.push({ what, mine: String(mine), theirs: String(theirs), where, ok: String(mine) === String(theirs) });
  const same = (list) => [...list].sort().join(' ');
  const lastOf = (key) => d.src[key][d.src[key].length - 1];

  const clean = fs.readdirSync(path.join(app, 'experiments/generated-rq3-v1.5-claude')).filter((f) => /^_clean-run-.*\.json$/.test(f)).pop();
  const cleanRows = json(`experiments/generated-rq3-v1.5-claude/${clean}`).rows;
  for (const [key, name] of [['detailed', 'demo-site-v1'], ['vague', 'demo-site-vague-v1']]) {
    const s = d.rq3.sets[key];
    const m = json(lastOf(`rq3.${key}`)).metrics[0];
    eq(`${key}: lỗi phát hiện`, s.detected.length, m.detectedDefects, lastOf(`rq3.${key}`));
    eq(`${key}: kịch bản hợp lệ`, s.valid, m.validScenarios, lastOf(`rq3.${key}`));
    eq(`${key}: hợp lệ ở lần chạy sạch riêng`, s.valid, cleanRows.filter((r) => r.set === name && r.valid).length, clean);
    const an = json(d.src[`rq3.${key}.labels`][0]);
    eq(`${key}: danh sách lỗi phát hiện`, same(s.detected), same(an.union.defects.filter((x) => x.detected).map((x) => x.defectId)), d.src[`rq3.${key}.labels`][0]);
    const mask = json(`reports/rq3-secondary-v1.5-claude/${key}/masking.json`).counts;
    const p = d.secondary[key].pairs;
    eq(`${key}: cặp cả hai · bị che · ngược`, `${p.both} ${p.masked} ${p.reverse}`, `${mask.both} ${mask.masked} ${mask.reverse}`, `reports/rq3-secondary-v1.5-claude/${key}/masking.json`);
    const cmpDir = 'reports/defects-v1.8-observation';
    const cmpFile = fs.readdirSync(path.join(app, cmpDir)).filter((f) => f.startsWith('observation-comparison-')).pop();
    const cmp = json(`${cmpDir}/${cmpFile}`)[key];
    const o = d.observation[key];
    eq(`${key}: bổ sung quan sát, trước → sau`, `${o.before} ${o.after} ${o.afterPerGeneration}`, `${cmp.ddr.historical} ${cmp.ddr.treatment} ${cmp.ddr.treatmentPerGeneration}`, `${cmpDir}/${cmpFile}`);
    eq(`${key}: lỗi bắt thêm`, same(o.gained), same(cmp.gained), `${cmpDir}/${cmpFile}`);
  }
  const [rulesFile, claudeFile] = d.src.rq2;
  const stored = (rel, cfg) => json(rel).metrics.find((m) => m.configuration === cfg);
  for (const [what, mine, rel, cfg] of [['không cơ chế', d.rq2.none, rulesFile, 'baseline'], ['luật', d.rq2.rules, rulesFile, 'full-agent'], ['luật, grounding-only', d.rq2.rulesGrounding, rulesFile, 'grounding-only'], ['luật và Claude', d.rq2.claude, claudeFile, 'full-agent'], ['Claude, grounding-only', d.rq2.claudeGrounding, claudeFile, 'grounding-only']]) {
    const m = stored(rel, cfg);
    eq(`RQ2 ${what}: phục hồi · chập chờn · gọi AI`, `${mine.count} ${mine.flaky} ${mine.llmCalls}`, `${m.recovered} ${m.flakyCases} ${m.llmCalls ?? 0}`, rel);
  }
  const sum = json(`${AUTHOR}/summary.json`);
  eq('Bộ tác giả: lỗi phát hiện', same(d.authorSuite.detected), same(sum.defects.filter((x) => x.detected).map((x) => x.defectId)), `${AUTHOR}/summary.json`);
  eq('Bộ tác giả: thay đổi cần sửa', d.authorSuite.broken.length, sum.totals.brokenMutations, `${AUTHOR}/summary.json`);
  let page = 'khớp';
  try {
    execFileSync(process.execPath, [path.join(app, 'scripts', 'build-research-summary.js'), '--check'], { stdio: 'pipe' });
  } catch {
    page = 'khác dữ liệu gốc';
  }
  eq('Trang "Kết quả" của giao diện', 'khớp', page, 'web/src/data/research.json');

  // The documents: the exact row or phrase, written from the numbers computed here
  const { detailed: D, vague: V } = d.rq1;
  const { detailed: RD, vague: RV } = d.rq3.sets;
  const { detailed: OD, vague: OV } = d.observation;
  const { detailed: SD, vague: SV } = d.secondary;
  const A = d.authorSuite;
  const doc = (file, rows) => {
    const text = fs.readFileSync(path.join(app, 'docs', 'results', file), 'utf-8').replace(/\*\*/g, '').replace(/\s+/g, ' ');
    for (const r of rows) out.push({ what: r, mine: 'có trong tài liệu', theirs: text.includes(r) ? 'có trong tài liệu' : 'KHÔNG THẤY', where: `docs/results/${file}`, ok: text.includes(r) });
  };
  const gens = (s) => s.perGeneration.map((g) => g.length).join(' · ');
  const n = d.rq3.catalog.length;
  doc('RQ1-CLAUDE.md', [
    `| Hợp lệ / được chấp nhận | ${rate(D.valid, D.accepted)} | ${rate(V.valid, V.accepted)} |`.replace('| Hợp lệ', '| 2. Hợp lệ'),
    `| 3. Hợp lệ và quan sát được kết quả / được chấp nhận | ${rate(D.observable, D.accepted)} | ${rate(V.observable, V.accepted)} |`,
    ...D.features.map((f) => `| ${FEATURES[f.feature]} | ${f.valid}/${f.accepted} | ${((g) => `${g.valid}/${g.accepted}`)(V.features.find((g) => g.feature === f.feature))} |`),
  ]);
  const cnt = (k) => d.rq2.byBreakage.find((b) => b.breakage === k);
  doc('RQ2-CLAUDE.md', [
    `| Không có cơ chế | ${d.rq2.none.count}/23 (0%) | 3 | ${d.rq2.none.flaky} |`,
    `| Heuristic, không LLM | ${rate(d.rq2.rules.count, 23)} | 3 | ${d.rq2.rules.flaky} |`,
    `| Heuristic + Claude | ${rate(d.rq2.claude.count, 23)} | 3 | ${d.rq2.claude.flaky} |`,
    `| Locator cũ khớp nhầm phần tử khác | ${cnt('wrong_element').claude}/${cnt('wrong_element').total} |`,
    `Đủ ${d.rq2.claudeRuns}/150 lượt trong một lần chạy, ${d.rq2.claude.llmCalls + d.rq2.claudeGrounding.llmCalls} lượt gọi model`,
  ]);
  doc('RQ3-CLAUDE.md', [
    `| DDR_union | ${RD.detected.length}/${n} (68%) | ${RV.detected.length}/${n} (60%) |`,
    `| DDR từng lần sinh (1 · 2 · 3) | ${gens(RD)} | ${gens(RV)} |`,
    `| Báo động giả | ${rate(RD.scenarios - RD.valid, RD.scenarios)} | ${rate(RV.scenarios - RV.valid, RV.scenarios)} |`,
    `| Cặp (lỗi, kịch bản) bắt được ở cả hai | ${SD.pairs.both} | ${SV.pairs.both} |`,
    `| Lượt có gọi tự phục hồi | ${SD.attempted}/${SD.runs} | ${SV.attempted}/${SV.runs} |`,
    `${int(d.rq3.runs).replace('.', ' ')} lượt chạy`,
  ]);
  doc('RQ3-OBSERVATION.md', [
    `| Lỗi phát hiện trên ${n} | ${OD.before} → ${OD.after} | ${OV.before} → ${OV.after} |`,
    `| Kịch bản hợp lệ | ${OD.validBefore} → ${OD.validAfter} | ${OV.validBefore} → ${OV.validAfter} |`,
    `| Báo động giả | ${OD.falseBefore} → ${OD.falseAfter} | ${OV.falseBefore} → ${OV.falseAfter} |`,
    `${int(OD.runs + OV.runs).replace('.', ' ')} lượt chạy`,
  ]);
  doc('RQ3-RQ4-AUTHOR-SUITE.md', [
    `| Từ yêu cầu chi tiết | ${A.detailed.length}/${n} (5 file) | ${RD.detected.length}/${n} |`,
    `| Từ yêu cầu mơ hồ | ${A.vague.length}/${n} (5 file) | ${RV.detected.length}/${n} |`,
    `| Bộ test do tác giả viết | ${d.rq4.author.length}/23 |`,
    `| Agent, tự phục hồi bằng luật | ${d.rq4.rules.length}/23 |`,
    `| Agent, có thêm Claude | ${d.rq4.claude.length}/23 |`,
  ]);
  return out;
}

// ─── Files ───────────────────────────────────────────────────
const cell = (v) => String(v).replace(/\|/g, '\\|');
const row = (r) => `| ${r.map(cell).join(' | ')} |`;
const csv = (t) => '﻿' + [t.head, ...t.rows].map((r) => r.map((v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(',')).join('\n') + '\n';

function build(d) {
  const T = tables(d);
  const C = checks(d);
  const files = {};
  const md = ['# Bảng và biểu đồ cho báo cáo', '',
    'File này do `node tools/analysis/report-tables.js` tạo ra; không sửa tay. Mọi số được tính lại từ từng lượt chạy trong dữ liệu gốc. Nguồn từng số: [TRUY-VET.md](TRUY-VET.md). Mỗi bảng có một file CSV trong `bang/`, mỗi hình có bản SVG và PNG trong `hinh/`.', '',
    `Một ứng dụng thử nghiệm tự xây dựng, một mô hình (\`${d.rq1.detailed.models.join(', ')}\`), 3 lần sinh, ${d.rq3.catalog.length} lỗi cài sẵn, ${d.rq2.breaking.length} thay đổi giao diện. Kết quả của Gemini không được gộp vào đây.`, ''];
  let section = '';
  const figureAfter = { 'rq1-theo-chuc-nang': 0, 'rq2-loai-hong': 1, 'rq3-nhom-loi': 2, 'bo-sung-quan-sat': 3, 'rq4-can-sua': 4 };
  for (const t of T) {
    if (t.section !== section) md.push(`## ${(section = t.section)}`, '');
    md.push(`**Bảng ${t.no}. ${t.title}**`, '', row(t.head), row(t.head.map(() => '---')), ...t.rows.map(row), '');
    if (t.note) md.push(`*Đọc cho đúng:* ${t.note}`, '');
    md.push(`*Nguồn:* ${t.src.map((s) => `\`${s}\``).join(', ')}`, '');
    if (t.name in figureAfter) {
      const i = figureAfter[t.name];
      md.push(`![${FIGURES[i].caption}](hinh/${FIGURES[i].file}.svg)`, '', `**Hình ${i + 1}.** ${FIGURES[i].caption}`, '');
    }
    files[`bang/bang-${String(t.no).padStart(2, '0')}-${t.name}.csv`] = csv(t);
  }
  files['BANG-SO-LIEU.md'] = md.join('\n').trimEnd() + '\n';
  for (const f of FIGURES) files[`hinh/${f.file}.svg`] = f.draw(d);

  const tr = ['# Truy vết số liệu', '',
    'Do `node tools/analysis/report-tables.js` tạo ra; không sửa tay. Kiểm tra lại: `node tools/analysis/report-tables.js --check`.', '',
    '## Nguồn của từng bảng', '', row(['Bảng', 'Nội dung', 'Mã nguồn']), row(['---', '---', '---']), ...T.map((t) => row([t.no, t.title, t.src.map((s) => `\`${s}\``).join(', ')])), '',
    '## File gốc của từng mã nguồn', '', 'Đường dẫn tính từ `web-test-agent/`. SHA-256 tính trên nội dung với xuống dòng LF.', '',
    row(['Mã nguồn', 'File', 'SHA-256']), row(['---', '---', '---']),
    ...Object.entries(d.src).flatMap(([k, list]) => list.map((f) => row([`\`${k}\``, `\`${f}\``, `\`${d.files.get(f)}\``]))), '',
    '## Đối chiếu', '', `${C.filter((c) => c.ok).length}/${C.length} phép đối chiếu khớp. "Tính lại" là số của công cụ này; "Đang ghi" là số do công cụ gốc lưu hoặc câu trong tài liệu.`, '',
    row(['Nội dung', 'Tính lại', 'Đang ghi', 'Nơi ghi', 'Khớp']), row(['---', '---', '---', '---', '---']),
    ...C.map((c) => row([c.what.replace(/\|/g, '·').trim(), c.mine, c.theirs, `\`${c.where}\``, c.ok ? 'có' : '**KHÔNG**'])), ''];
  files['TRUY-VET.md'] = tr.join('\n');
  return { files, checks: C, tables: T };
}

async function main() {
  const { files, checks: C, tables: T } = build(compute());
  const bad = C.filter((c) => !c.ok);
  for (const c of bad) console.error(`KHÔNG KHỚP: ${c.what}\n  tính lại: ${c.mine}\n  đang ghi: ${c.theirs}\n  tại: ${c.where}`);
  console.log(`${T.length} tables, ${FIGURES.length} figures, ${C.length - bad.length}/${C.length} comparisons match`);
  if (bad.length) process.exit(1);
  if (process.argv.includes('--check')) {
    const stale = Object.entries(files).filter(([f, text]) => {
      const p = path.join(OUT, f);
      return !fs.existsSync(p) || fs.readFileSync(p, 'utf-8').replace(/\r\n/g, '\n') !== text;
    });
    console.log(stale.length ? `OUT OF DATE: ${stale.map(([f]) => f).join(', ')}` : 'report files match the raw data');
    process.exit(stale.length ? 1 : 0);
  }
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(OUT, f)), { recursive: true });
    fs.writeFileSync(path.join(OUT, f), text);
  }
  const { chromium } = require(path.join(APP, 'node_modules', 'playwright'));
  const problems = await renderPng(chromium, FIGURES.map((f) => ({ file: f.file, svg: files[`hinh/${f.file}.svg`] })), path.join(OUT, 'hinh'));
  problems.forEach((p) => console.error(`LAYOUT ${p}`));
  console.log(`written ${path.relative(process.cwd(), OUT)} (${Object.keys(files).length} files + ${FIGURES.length} PNG)`);
  if (problems.length) process.exit(1);
}

module.exports = { build, tables, checks };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
