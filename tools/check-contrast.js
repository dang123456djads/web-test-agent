#!/usr/bin/env node
'use strict';
// ============================================================
// WCAG 2.x contrast check of the dashboard tokens (both themes). No dependencies.
//   node tools/check-contrast.js [--css web-test-agent/web/src/index.css]
// Reads :root (light) and [data-theme='dark'] (dark, inheriting :root), composites rgba() colours over the
// surface they sit on, and checks every text / background pair the UI actually uses:
//   text >= 4.5:1; large text (>= 24px, or >= 18.66px bold) and UI graphics / icons / input borders >= 3:1.
// Prints a table; exits 1 when any pair is below its minimum.
// ============================================================
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const cssFile = path.resolve(args[args.indexOf('--css') + 1] && args.includes('--css') ? args[args.indexOf('--css') + 1] : path.join(__dirname, '..', 'web-test-agent', 'web', 'src', 'index.css'));
const css = fs.readFileSync(cssFile, 'utf-8');

function block(selectorRe) {
  const m = css.match(selectorRe);
  if (!m) throw new Error(`block not found: ${selectorRe}`);
  const vars = {};
  for (const v of m[1].matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) vars[v[1]] = v[2].trim();
  return vars;
}
const light = block(/:root\s*\{([\s\S]*?)\n\}/);
const dark = { ...light, ...block(/\[data-theme='dark'\]\s*\{([\s\S]*?)\n\}/) };

function parseColor(v) {
  v = v.trim();
  let m = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1);
  }
  m = v.match(/^rgba?\(([^)]+)\)$/i);
  if (m) {
    const p = m[1].split(',').map((x) => parseFloat(x));
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }
  m = v.match(/linear-gradient\([^#]*(#[0-9a-f]{6})/i); // a gradient: use its first stop (the lighter / darker end shown behind the sign)
  if (m) return parseColor(m[1]);
  throw new Error(`unsupported colour: ${v}`);
}
const over = (fg, bg) => {
  const a = fg[3];
  return [0, 1, 2].map((i) => Math.round(fg[i] * a + bg[i] * (1 - a))).concat(1);
};
const lum = (c) => {
  const [r, g, b] = c.slice(0, 3).map((x) => {
    const s = x / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
};

// [name, foreground, background, base surface for translucent backgrounds, kind]
// kind: 'text' 4.5, 'large' 3, 'ui' 3. Values are token names or literal colours (hard-coded in the CSS).
const PAIRS = [
  ['body text', 'text', 'bg', null, 'text'],
  ['body text on card', 'text', 'panel', null, 'text'],
  ['body text on raised field', 'text', 'bg-elev', null, 'text'],
  ['muted text', 'text-muted', 'bg', null, 'text'],
  ['muted text on card', 'text-muted', 'panel', null, 'text'],
  ['muted text on raised field', 'text-muted', 'bg-elev', null, 'text'],
  ['link / accent text on card', 'accent', 'panel', null, 'text'],
  ['link / accent text on page', 'accent', 'bg', null, 'text'],
  ['index pill (accent on accent-soft)', 'accent', 'accent-soft', 'panel', 'text'],
  ['primary button text', 'btn-ink', 'btn', null, 'text'],
  ['accent-contrast on accent', 'accent-contrast', 'accent', null, 'text'],
  ['chip pass', 'pass', 'pass-bg', 'panel', 'text'],
  ['chip fail', 'fail', 'fail-bg', 'panel', 'text'],
  ['chip warn / running', 'warn', 'warn-bg', 'panel', 'text'],
  ['chip unknown', 'unknown', 'unknown-bg', 'panel', 'text'],
  ['status text pass on card', 'pass', 'panel', null, 'text'],
  ['status text fail on card', 'fail', 'panel', null, 'text'],
  ['nav selected text', 'text', 'violet-soft', 'panel', 'text'],
  ['whiteboard ink', 'board-ink', 'board', null, 'text'],
  ['whiteboard title (#3b2fa0)', '#3b2fa0', 'board', null, 'large'],
  ['whiteboard state / note (#4d4766)', '#4d4766', 'board', null, 'text'],
  ['whiteboard done mark (#0b6b49)', '#0b6b49', 'board', null, 'text'],
  ['whiteboard soon mark (#8a4b00)', '#8a4b00', 'board', null, 'text'],
  ['log text', 'log-text', 'log-bg', null, 'text'],
  ['log muted', 'log-muted', 'log-bg', null, 'text'],
  ['log module', 'log-module', 'log-bg', null, 'text'],
  ['log warn', 'log-warn', 'log-bg', null, 'text'],
  ['log error', 'log-error', 'log-bg', null, 'text'],
  ['neon sign title (large)', 'neon-text', 'sign-bg', 'wall', 'large'],
  ['neon sign subtitle', 'neon-text', 'sign-bg', 'wall', 'text'],
  ['brand subtitle on wall', 'text-muted', 'wall', null, 'text'],
  ['nav icon / selected bar (violet)', 'violet', 'panel', null, 'ui'],
  ['chart pass line', 'pass', 'panel', null, 'ui'],
  ['chart fail bars', 'fail', 'panel', null, 'ui'],
  ['input border', 'border-strong', 'bg-elev', null, 'ui'],
  ['focus ring (violet) on page', 'violet', 'bg', null, 'ui'],
];
const MIN = { text: 4.5, large: 3, ui: 3 };

function run(theme, vars) {
  const get = (k) => (k.startsWith('#') ? parseColor(k) : parseColor(vars[k] ?? (() => { throw new Error(`token --${k} missing (${theme})`); })()));
  return PAIRS.map(([name, fgK, bgK, baseK, kind]) => {
    let bg = get(bgK);
    if (bg[3] < 1) bg = over(bg, get(baseK ?? 'panel'));
    let fg = get(fgK);
    if (fg[3] < 1) fg = over(fg, bg);
    const r = ratio(fg, bg);
    return { theme, name, fg: fgK, bg: bgK, kind, ratio: r, min: MIN[kind], ok: r >= MIN[kind] };
  });
}

const rows = [...run('light', light), ...run('dark', dark)];
const pad = (s, n) => String(s).padEnd(n);
console.log(`${pad('theme', 6)} ${pad('pair', 38)} ${pad('ratio', 7)} ${pad('min', 4)} result`);
for (const r of rows) console.log(`${pad(r.theme, 6)} ${pad(r.name, 38)} ${pad(r.ratio.toFixed(2), 7)} ${pad(r.min, 4)} ${r.ok ? 'PASS' : 'FAIL'}`);
const failed = rows.filter((r) => !r.ok);
console.log(`\n${rows.length} pairs, ${failed.length} below minimum`);
if (require.main === module) process.exit(failed.length ? 1 : 0);
module.exports = { ratio, parseColor, over, rows };
