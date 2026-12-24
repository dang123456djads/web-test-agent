'use strict';
// Figures of the report as plain SVG strings (print size 16 cm wide). Data comes from report-data.js only.
// Dark / light / outline marks stay distinct in grey print; no figure relies on hue.
const INK = '#131c2c';
const MUTED = '#4b5870';
const RULE = '#d8dee8';
const DARK = '#1d4fa3';
const LIGHT = '#92b0e2';
const EDGE = '#76839a';
const W = 720;
const PAD = 8;
const FEATURES = { counter: 'Bộ đếm', login: 'Đăng nhập', logout: 'Đăng xuất', navigation: 'Điều hướng', 'role-selection': 'Chọn vai trò' };
const CATEGORIES = { validation: 'Kiểm tra dữ liệu nhập', feedback: 'Thông báo', action: 'Thao tác', state: 'Trạng thái', navigation: 'Điều hướng' };

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const text = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size ?? 13}" fill="${o.fill ?? INK}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${o.bold ? ' font-weight="600"' : ''}>${esc(s)}</text>`;
/** kind: dark | light | open (outline drawn inside the box so that all kinds have the same size) */
const box = (x, y, w, h, kind, r = 2) =>
  kind === 'open'
    ? `<rect x="${x + 0.75}" y="${y + 0.75}" width="${w - 1.5}" height="${h - 1.5}" rx="${r}" fill="#ffffff" stroke="${EDGE}" stroke-width="1.5"/>`
    : `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${kind === 'dark' ? DARK : LIGHT}"/>`;
const svg = (h, title, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-PAD} ${-PAD} ${W + 2 * PAD} ${h + 2 * PAD}" width="${W + 2 * PAD}" height="${h + 2 * PAD}" role="img" aria-label="${esc(title)}" font-family="'Segoe UI', Arial, sans-serif">\n<rect x="${-PAD}" y="${-PAD}" width="${W + 2 * PAD}" height="${h + 2 * PAD}" fill="#ffffff"/>\n${body.join('\n')}\n</svg>\n`;

function legend(items, y) {
  const out = [];
  let x = 0;
  for (const [kind, label, width] of items) {
    out.push(box(x, y - 11, 13, 13, kind), text(x + 19, y, label, { fill: MUTED }));
    x += width;
  }
  return out;
}

/** Horizontal stacked bars: rows { label, parts: [[count, kind]], value }, one unit = `unit` px */
function bars(rows, { x0, y, unit, step = 28, h = 16 }) {
  const out = [];
  rows.forEach((r, i) => {
    const top = y + i * step;
    out.push(text(0, top + 13, r.label));
    let x = x0;
    for (const [n, kind] of r.parts) {
      if (n > 0) out.push(box(x, top, n * unit - 2, h, kind));
      x += n * unit;
    }
    out.push(text(x + 8, top + 13, r.value, { bold: true }));
  });
  return out;
}

function fig1(d) {
  const body = legend([['dark', 'Hợp lệ và kiểm tra được kết quả', 235], ['light', 'Hợp lệ nhưng kiểm tra yếu', 200], ['open', 'Không hợp lệ', 120]], 14);
  let y = 50;
  for (const [key, title] of [['detailed', 'Yêu cầu chi tiết'], ['vague', 'Yêu cầu mơ hồ']]) {
    const s = d.rq1[key];
    body.push(text(0, y, `${title}: ${s.valid}/${s.accepted} hợp lệ`, { bold: true, size: 14 }));
    body.push(...bars(s.features.map((f) => ({ label: FEATURES[f.feature], value: `${f.valid}/${f.accepted}`, parts: [[f.observable, 'dark'], [f.valid - f.observable, 'light'], [f.accepted - f.valid, 'open']] })), { x0: 120, y: y + 14, unit: 19 }));
    y += 14 + 5 * 28 + 30;
  }
  return svg(y - 26, 'Kịch bản do AI sinh theo chức năng', body);
}

function fig2(d) {
  const { none, rules, claude, breaking } = d.rq2;
  const n = breaking.length;
  const byClaude = [...claude.healed].filter((id) => !rules.healed.has(id)).length;
  const body = legend([['dark', 'Phục hồi bằng luật', 160], ['light', 'Phục hồi thêm nhờ Claude', 200], ['open', 'Không phục hồi', 130]], 14);
  body.push(...bars([
    { label: 'Không có cơ chế', value: `${none.count}/${n}`, parts: [[n, 'open']] },
    { label: 'Luật', value: `${rules.count}/${n}`, parts: [[rules.count, 'dark'], [n - rules.count, 'open']] },
    { label: 'Luật và Claude', value: `${claude.count}/${n}`, parts: [[claude.count - byClaude, 'dark'], [byClaude, 'light'], [n - claude.count, 'open']] },
  ], { x0: 130, y: 36, unit: 22, step: 32, h: 20 }));
  return svg(134, 'Số thay đổi giao diện được phục hồi', body);
}

function fig3(d) {
  const cols = [
    ['Agent', 'chi tiết', new Set(d.rq3.sets.detailed.detected)],
    ['Agent', 'mơ hồ', new Set(d.rq3.sets.vague.detected)],
    ['Bộ tác giả', 'chi tiết', new Set(d.authorSuite.detailed)],
    ['Bộ tác giả', 'mơ hồ', new Set(d.authorSuite.vague)],
  ];
  const cx = (i) => 425 + i * 80;
  const dot = (x, y, on) => (on ? `<circle cx="${x}" cy="${y}" r="6" fill="${DARK}"/>` : `<circle cx="${x}" cy="${y}" r="5.25" fill="#ffffff" stroke="${EDGE}" stroke-width="1.5"/>`);
  const body = [dot(6, 10, true), text(18, 14, 'Bắt được', { fill: MUTED }), dot(96, 10, false), text(108, 14, 'Bỏ sót', { fill: MUTED })];
  cols.forEach(([a, b], i) => body.push(text(cx(i), 14, a, { anchor: 'middle', bold: true }), text(cx(i), 30, b, { anchor: 'middle', fill: MUTED })));
  let y = 44;
  for (const [cat, label] of Object.entries(CATEGORIES)) {
    body.push(`<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="${RULE}"/>`, text(0, y + 18, label, { bold: true }));
    y += 26;
    for (const def of d.rq3.catalog.filter((c) => c.category === cat)) {
      body.push(text(12, y + 13, def.title, { size: 12.5 }));
      cols.forEach(([, , set], i) => body.push(dot(cx(i), y + 9, set.has(def.id))));
      y += 20;
    }
    y += 8;
  }
  body.push(`<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="${EDGE}"/>`, text(0, y + 20, 'Tổng', { bold: true }));
  cols.forEach(([, , set], i) => body.push(text(cx(i), y + 20, `${set.size}/${d.rq3.catalog.length}`, { anchor: 'middle', bold: true })));
  return svg(y + 28, 'Từng lỗi cài sẵn được bắt hay bỏ sót', body);
}

function fig4(d) {
  const total = d.rq3.catalog.length;
  const body = legend([['light', 'Như thử nghiệm chính', 175], ['dark', 'Khi AI thấy thêm 3 phần tử hiển thị giá trị', 300]], 14);
  let y = 50;
  for (const [key, title] of [['detailed', 'Yêu cầu chi tiết'], ['vague', 'Yêu cầu mơ hồ']]) {
    const o = d.observation[key];
    body.push(text(0, y + 24, title));
    for (const [i, [n, kind]] of [[o.before, 'light'], [o.after, 'dark']].entries()) {
      body.push(box(130, y + i * 20, n * 20, 18, kind), text(130 + n * 20 + 8, y + i * 20 + 14, `${n}/${total}`, { bold: true }));
    }
    y += 58;
  }
  return svg(y - 10, 'Số lỗi phát hiện trước và sau khi bổ sung phần tử quan sát', body);
}

function fig5(d) {
  const { author, rules, claude, total } = d.rq4;
  const row = (label, n) => ({ label, value: `${n}/${total}`, parts: [[n, 'dark']] });
  return svg(100, 'Số thay đổi giao diện cần người sửa kịch bản', bars([row('Bộ test do tác giả viết', author.length), row('Agent, phục hồi bằng luật', rules.length), row('Agent, luật và Claude', claude.length)], { x0: 190, y: 4, unit: 20, step: 32, h: 20 }));
}

const FIGURES = [
  { file: 'hinh-1-rq1-kich-ban', draw: fig1, caption: 'Kịch bản do AI sinh ra theo chức năng và loại yêu cầu (RQ1). Mỗi con số là hợp lệ trên tổng số.' },
  { file: 'hinh-2-rq2-phuc-hoi', draw: fig2, caption: 'Số thay đổi giao diện được phục hồi, trên 23 thay đổi làm hỏng locator (RQ2).' },
  { file: 'hinh-3-rq3-tung-loi', draw: fig3, caption: 'Từng lỗi cài sẵn được bắt hay bỏ sót (RQ3). Tác giả biết trước danh sách lỗi khi viết bộ test của mình.' },
  { file: 'hinh-4-bo-sung-quan-sat', draw: fig4, caption: 'Số lỗi phát hiện khi AI được thấy thêm các phần tử hiển thị giá trị (thử nghiệm thiết kế sau khi biết kết quả RQ3).' },
  { file: 'hinh-5-rq4-can-sua', draw: fig5, caption: 'Số thay đổi giao diện cần người sửa kịch bản, trên 23 (RQ4). Hai bên tìm phần tử theo cách khác nhau.' },
];

/** PNG at 3x plus a layout check: no text may leave the figure or touch another text */
async function renderPng(chromium, figures, outDir) {
  const path = require('path');
  const browser = await chromium.launch();
  const problems = [];
  try {
    const page = await (await browser.newContext({ deviceScaleFactor: 3, viewport: { width: W + 2 * PAD, height: 900 } })).newPage();
    for (const f of figures) {
      await page.setContent(`<body style="margin:0">${f.svg}</body>`);
      problems.push(...(await page.evaluate((name) => {
        const root = document.querySelector('svg').getBoundingClientRect();
        const t = [...document.querySelectorAll('text')].map((e) => ({ s: e.textContent, r: e.getBoundingClientRect() }));
        const bad = t.filter(({ r }) => r.left < root.left - 0.5 || r.right > root.right + 0.5 || r.bottom > root.bottom + 0.5 || r.top < root.top - 0.5).map(({ s }) => `${name}: "${s}" leaves the figure`);
        t.forEach((a, i) => t.slice(i + 1).forEach((b) => {
          if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top + 4 < b.r.bottom && b.r.top + 4 < a.r.bottom) bad.push(`${name}: "${a.s}" overlaps "${b.s}"`);
        }));
        return bad;
      }, f.file)));
      await page.locator('svg').screenshot({ path: path.join(outDir, `${f.file}.png`) });
    }
  } finally {
    await browser.close();
  }
  return problems;
}

module.exports = { FIGURES, FEATURES, CATEGORIES, renderPng };
