import { failedFirst } from './builder';
import { ReportV2, StepV2, TestV2 } from './model';
import { candidatesNote } from './healing';

// ============================================================
// Report v2 HTML – web-test-agent / src/report-v2/html.ts
// One self-contained page (no external assets; screenshots by relative
// path inside reports/<runId>/): summary cards, failed-first test list
// with expandable steps, evidence gallery, filter by verdict, light/dark
// (Smart Lab tokens, follows the system theme, toggle button) and a print
// stylesheet. All text in Vietnamese.
// ============================================================

export function htmlEscape(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const VERDICT_VI: Record<string, string> = { PASS: 'ĐẠT', FAIL: 'LỖI', UNKNOWN: 'KHÔNG RÕ' };
const OUTCOME_VI: Record<string, string> = { passed: 'đạt', failed: 'lỗi', blocked: 'bị chặn', not_run: 'không chạy' };

const ms = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`);

function stepRows(steps: StepV2[]): string {
  return steps
    .map((s) => {
      const ev = s.evidence;
      const extra: string[] = [];
      if (s.error) extra.push(`<div class="err">${htmlEscape(s.error)}</div>`);
      if (ev?.domSnippet) extra.push(`<details><summary>Đoạn DOM</summary><pre>${htmlEscape(ev.domSnippet)}</pre></details>`);
      if (ev?.consoleErrors.length)
        extra.push(`<details open><summary>Lỗi console (${ev.consoleErrors.length})</summary><ul>${ev.consoleErrors.map((c) => `<li><code>${htmlEscape(c.text)}</code></li>`).join('')}</ul></details>`);
      if (ev?.failedRequests.length)
        extra.push(
          `<details open><summary>Request thất bại (${ev.failedRequests.length})</summary><ul>${ev.failedRequests
            .map((r) => `<li><code>${htmlEscape(r.method)} ${htmlEscape(r.url)}</code> – ${htmlEscape(r.failure)}</li>`)
            .join('')}</ul></details>`
        );
      if (ev?.screenshot) extra.push(`<a href="${htmlEscape(ev.screenshot)}" target="_blank" rel="noreferrer"><img class="thumb" src="${htmlEscape(ev.screenshot)}" alt="Ảnh bước ${s.order}"></a>`);
      else if (ev?.screenshotSkipped && s.outcome !== 'passed') extra.push(`<div class="muted">Không có ảnh: ${htmlEscape(ev.screenshotSkipped)}</div>`);
      return `<tr class="o-${s.outcome}">
  <td class="mono">${s.order}</td><td>${htmlEscape(s.action)}</td>
  <td><code>${htmlEscape(s.target)}</code>${s.healed ? ` <span class="tag heal">đã tự sửa → <code>${htmlEscape(s.locator)}</code></span>` : ''}${s.value ? `<div class="muted">giá trị: <code>${htmlEscape(s.value)}</code></div>` : ''}</td>
  <td><span class="pill p-${s.outcome}">${OUTCOME_VI[s.outcome] ?? s.outcome}</span></td>
  <td class="mono">${ms(s.durationMs)}</td>
  <td class="url">${htmlEscape(s.urlAfter ?? '')}${extra.length ? `<div class="ev">${extra.join('')}</div>` : ''}</td>
</tr>`;
    })
    .join('\n');
}

function testBlock(t: TestV2, open: boolean): string {
  const assertions = t.assertions.length
    ? `<table class="tbl"><thead><tr><th>Loại</th><th>Đích</th><th>Mong đợi</th><th>Thực tế</th><th>Kết quả</th></tr></thead><tbody>${t.assertions
        .map(
          (a) =>
            `<tr class="${a.passed ? '' : 'bad'}"><td>${htmlEscape(a.type)}<div class="muted">${htmlEscape(a.description)}</div></td><td><code>${htmlEscape(a.target ?? '')}</code></td><td>${htmlEscape(a.expected ?? '')}</td><td>${htmlEscape(a.actual ?? a.error ?? '')}</td><td><span class="pill p-${a.passed ? 'passed' : 'failed'}">${a.passed ? 'đạt' : 'lỗi'}</span></td></tr>`
        )
        .join('')}</tbody></table>`
    : '<p class="muted">Test không có assertion.</p>';
  const healing = t.healing.length
    ? `<h4>Tự sửa locator (healing)</h4><table class="tbl"><thead><tr><th>Bước</th><th>Locator cũ</th><th>Locator mới</th><th>Chiến lược</th><th>Độ tin cậy</th><th>Ứng viên (mỗi dòng 1 phần tử)</th><th>Kết quả</th></tr></thead><tbody>${t.healing
        .map(
          (h) =>
            `<tr><td class="mono">${h.stepOrder}</td><td><code>${htmlEscape(h.oldLocator)}</code></td><td><code>${htmlEscape(h.newLocator ?? '–')}</code></td><td>${htmlEscape(h.strategy ?? '–')}${h.usedLlm ? ' (LLM)' : ''}</td><td class="mono">${h.confidence === null ? '–' : h.confidence.toFixed(2)}</td><td>${(() => {
              const note = candidatesNote(h.distinctElements, h.topCandidates);
              return note ? `<div class="muted">${htmlEscape(note)}</div>` : '';
            })()}<ol>${h.topCandidates
              .map(
                (c) =>
                  `<li><code>${htmlEscape(c.locator)}</code> <span class="muted">${htmlEscape(c.strategy)} ${c.score.toFixed(2)}</span>${
                    c.alsoMatchedBy?.length ? `<div class="muted">cùng phần tử, cũng khớp qua: ${c.alsoMatchedBy.map((l) => `<code>${htmlEscape(l)}</code>`).join(', ')}</div>` : ''
                  }</li>`
              )
              .join('')}</ol></td><td><span class="pill p-${h.accepted ? 'passed' : 'failed'}">${h.accepted ? 'chấp nhận' : 'từ chối'}</span><div class="muted">${htmlEscape(h.reason)}</div></td></tr>`
        )
        .join('')}</tbody></table>`
    : '';
  const hints = t.nextSteps.length ? `<h4>Nên làm gì tiếp</h4><ul class="hints">${t.nextSteps.map((n) => `<li>${htmlEscape(n)}</li>`).join('')}</ul>` : '';
  const final = t.finalScreenshot
    ? `<figure><a href="${htmlEscape(t.finalScreenshot)}" target="_blank" rel="noreferrer"><img class="thumb" src="${htmlEscape(t.finalScreenshot)}" alt="Ảnh sau bước cuối"></a><figcaption>Sau bước cuối</figcaption></figure>`
    : '';
  return `<details class="test v-${t.verdict}" data-verdict="${t.verdict}"${open ? ' open' : ''}>
<summary><span class="pill v-${t.verdict}">${VERDICT_VI[t.verdict]}</span> <strong>${htmlEscape(t.name)}</strong> <span class="mono muted">${ms(t.durationMs)}</span><div class="reason">${htmlEscape(t.reason)}</div></summary>
<div class="body">
<p class="muted mono">${htmlEscape(t.testCaseId)} · ${htmlEscape(t.startUrl)}</p>
<h4>Các bước</h4>
<div class="scroll"><table class="tbl steps"><thead><tr><th>#</th><th>Thao tác</th><th>Đích</th><th>Kết quả</th><th>Thời gian</th><th>URL / bằng chứng</th></tr></thead><tbody>${stepRows(t.steps)}</tbody></table></div>
<h4>Assertion</h4><div class="scroll">${assertions}</div>
${healing}${hints}${final}
</div></details>`;
}

function gallery(r: ReportV2): string {
  const shots: Array<{ src: string; cap: string }> = [];
  for (const t of failedFirst(r.tests)) {
    for (const s of t.steps) if (s.evidence?.screenshot) shots.push({ src: s.evidence.screenshot, cap: `${t.name} – bước ${s.order} (${OUTCOME_VI[s.outcome]})` });
    if (t.finalScreenshot) shots.push({ src: t.finalScreenshot, cap: `${t.name} – sau bước cuối` });
  }
  if (!shots.length) return '<p class="muted">Không có ảnh chụp.</p>';
  return `<div class="gallery">${shots
    .map((s) => `<figure><a href="${htmlEscape(s.src)}" target="_blank" rel="noreferrer"><img src="${htmlEscape(s.src)}" alt="${htmlEscape(s.cap)}" loading="lazy"></a><figcaption>${htmlEscape(s.cap)}</figcaption></figure>`)
    .join('')}</div>`;
}

const CSS = `
:root{color-scheme:light;--bg:#f3f5f6;--panel:#fff;--border:#d3dce2;--text:#13202a;--muted:#4b5c69;--accent:#0f766e;--pass:#157a3a;--pass-bg:#e5f4ea;--fail:#b42318;--fail-bg:#fdecea;--unk:#475467;--unk-bg:#edf0f3;--warn:#8f5400;--warn-bg:#fcf1db;--code:#f6f8f9;--mono:ui-monospace,'Cascadia Mono',Consolas,monospace}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){color-scheme:dark;--bg:#090e13;--panel:#111921;--border:#223140;--text:#e3eaf0;--muted:#97a7b6;--accent:#2dd4bf;--pass:#4ade80;--pass-bg:rgba(74,222,128,.12);--fail:#ff8a80;--fail-bg:rgba(255,138,128,.12);--unk:#a9b6c3;--unk-bg:rgba(169,182,195,.12);--warn:#f5c451;--warn-bg:rgba(245,196,81,.12);--code:#0c131b}}
:root[data-theme=dark]{color-scheme:dark;--bg:#090e13;--panel:#111921;--border:#223140;--text:#e3eaf0;--muted:#97a7b6;--accent:#2dd4bf;--pass:#4ade80;--pass-bg:rgba(74,222,128,.12);--fail:#ff8a80;--fail-bg:rgba(255,138,128,.12);--unk:#a9b6c3;--unk-bg:rgba(169,182,195,.12);--warn:#f5c451;--warn-bg:rgba(245,196,81,.12);--code:#0c131b}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
main{max-width:1180px;margin:0 auto;padding:16px}
header{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between;margin-bottom:12px}
h1{font-size:20px;margin:0}h2{font-size:15px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:24px 0 8px}h4{margin:16px 0 6px}
.mono,code,pre{font-family:var(--mono)}code{background:var(--code);padding:1px 4px;border-radius:3px;word-break:break-all}pre{background:var(--code);padding:8px;border-radius:4px;white-space:pre-wrap;word-break:break-all;max-height:220px;overflow:auto;font-size:12px}
.muted{color:var(--muted);font-size:12px}
.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:4px 16px;background:var(--panel);border:1px solid var(--border);border-radius:6px;padding:10px 12px;font-size:13px}
.meta div{min-width:0;overflow-wrap:anywhere}.meta span{color:var(--muted)}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}
.card{background:var(--panel);border:1px solid var(--border);border-radius:6px;padding:10px 12px}.card b{display:block;font-size:22px;font-family:var(--mono)}.card span{color:var(--muted);font-size:12px}
.card.fail b{color:var(--fail)}.card.pass b{color:var(--pass)}.card.unk b{color:var(--unk)}.card.warn b{color:var(--warn)}
.toolbar{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
button{font:inherit;border:1px solid var(--border);background:var(--panel);color:var(--text);border-radius:999px;padding:4px 12px;cursor:pointer}button[aria-pressed=true]{border-color:var(--accent);color:var(--accent);font-weight:600}
.test{background:var(--panel);border:1px solid var(--border);border-left:4px solid var(--unk);border-radius:6px;margin:8px 0}
.test.v-FAIL{border-left-color:var(--fail)}.test.v-PASS{border-left-color:var(--pass)}
.test>summary{cursor:pointer;padding:10px 12px;list-style:none}.test>summary::-webkit-details-marker{display:none}
.reason{margin-top:4px}.body{padding:0 12px 12px}
.pill{display:inline-block;border-radius:999px;padding:0 8px;font-size:12px;font-weight:600;white-space:nowrap}
.v-PASS.pill,.p-passed{background:var(--pass-bg);color:var(--pass)}.v-FAIL.pill,.p-failed{background:var(--fail-bg);color:var(--fail)}.v-UNKNOWN.pill,.p-not_run{background:var(--unk-bg);color:var(--unk)}.p-blocked{background:var(--warn-bg);color:var(--warn)}
.tag.heal{background:var(--warn-bg);color:var(--warn);border-radius:4px;padding:0 4px;font-size:12px}
.scroll{overflow-x:auto}
.tbl{border-collapse:collapse;width:100%;font-size:13px}.tbl th,.tbl td{border-bottom:1px solid var(--border);padding:6px;text-align:left;vertical-align:top}.tbl th{color:var(--muted);font-weight:600;font-size:12px}
.tbl tr.bad td,.tbl tr.o-failed td,.tbl tr.o-blocked td{background:var(--fail-bg)}
.url{max-width:380px;overflow-wrap:anywhere;font-size:12px}.err{color:var(--fail);font-family:var(--mono);font-size:12px}
.ev details{margin-top:4px}.thumb{max-width:260px;width:100%;border:1px solid var(--border);border-radius:4px;margin-top:6px}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}.gallery img{width:100%;border:1px solid var(--border);border-radius:4px}figure{margin:0}figcaption{font-size:12px;color:var(--muted)}
.hints li{margin:4px 0}ol{margin:0;padding-left:18px}
.events li{margin:4px 0}
@media (max-width:600px){main{padding:10px}.tbl{font-size:12px}.card b{font-size:18px}.url{max-width:200px}}
@media print{body{background:#fff;color:#000}.toolbar,#theme{display:none}details.test{break-inside:avoid}details>*{display:block}.test{border-color:#999}a{color:#000}}
`;

const SCRIPT = `
(function(){
var btns=document.querySelectorAll('[data-filter]');
btns.forEach(function(b){b.addEventListener('click',function(){var f=b.getAttribute('data-filter');btns.forEach(function(x){x.setAttribute('aria-pressed',String(x===b))});document.querySelectorAll('.test').forEach(function(t){t.hidden=!(f==='ALL'||t.getAttribute('data-verdict')===f)})})});
var th=document.getElementById('theme');if(th){th.addEventListener('click',function(){var r=document.documentElement;var dark=r.getAttribute('data-theme')==='dark'||(!r.getAttribute('data-theme')&&matchMedia('(prefers-color-scheme: dark)').matches);r.setAttribute('data-theme',dark?'light':'dark')})}
window.addEventListener('beforeprint',function(){document.querySelectorAll('details').forEach(function(d){d.setAttribute('open','')})});
})();`;

export function renderReportV2Html(r: ReportV2): string {
  const h = r.header;
  const s = r.summary;
  const tests = failedFirst(r.tests);
  const events = r.safety.events.length
    ? `<ul class="events">${r.safety.events.map((e) => `<li><span class="pill p-blocked">${htmlEscape(e.rule)}</span> ${htmlEscape(e.reason)} <div class="muted mono">${htmlEscape(e.detail)}</div></li>`).join('')}</ul>`
    : '<p class="muted">Không có thao tác nào bị chặn.</p>';
  const llm = r.llm.calls
    ? `${r.llm.calls} lần gọi · ${r.llm.totalTokens} token (vào ${r.llm.inputTokens}, ra ${r.llm.outputTokens}) · yêu cầu ${htmlEscape(r.llm.requestedModels.join(', ') || '–')} · phục vụ ${htmlEscape(r.llm.servedModels.join(', ') || '–')}`
    : 'Không gọi LLM.';
  return `<!DOCTYPE html>
<html lang="vi">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Báo cáo kiểm thử – ${htmlEscape(h.command)}</title><style>${CSS}</style></head>
<body><main>
<header><div><h1>Báo cáo kiểm thử</h1><div class="muted">Web Test Agent · Smart Lab · ${htmlEscape(r.schemaVersion)}</div></div><button id="theme" type="button">Sáng / tối</button></header>
<section class="meta" aria-label="Thông tin lượt chạy">
<div><span>Lệnh:</span> ${htmlEscape(h.command)}</div><div><span>Nguồn test:</span> ${h.source === 'library' ? 'thư viện có sẵn' : h.source === 'heuristic-generated' ? 'tự sinh (heuristic, không AI)' : 'AI sinh'} (chế độ ${htmlEscape(h.mode)})</div>
<div><span>URL:</span> <code>${htmlEscape(h.url)}</code></div><div><span>Bắt đầu:</span> ${htmlEscape(h.startedAt)}</div><div><span>Kết thúc:</span> ${htmlEscape(h.finishedAt)}</div>
<div><span>Run ID:</span> <code>${htmlEscape(h.runId)}</code></div><div><span>Commit:</span> <code>${htmlEscape(h.commitHash ?? '–')}</code></div><div><span>Trình duyệt:</span> ${htmlEscape(h.browserVersion ?? '–')}</div>
</section>
<h2>Tổng quan</h2>
<section class="cards" aria-label="Tổng quan">
<div class="card"><b>${s.total}</b><span>Tổng số test</span></div><div class="card pass"><b>${s.passed}</b><span>Đạt</span></div><div class="card fail"><b>${s.failed}</b><span>Lỗi</span></div><div class="card unk"><b>${s.unknown}</b><span>Không rõ</span></div>
<div class="card"><b>${s.passRate}%</b><span>Tỉ lệ đạt</span></div><div class="card"><b>${ms(s.durationMs)}</b><span>Thời gian</span></div><div class="card warn"><b>${s.healingCount}</b><span>Lần tự sửa locator (${s.healedAccepted} chấp nhận)</span></div><div class="card warn"><b>${s.blockedActions}</b><span>Thao tác bị chặn</span></div>
</section>
<h2>Các test (lỗi trước)</h2>
<div class="toolbar" role="group" aria-label="Lọc theo kết quả"><button type="button" data-filter="ALL" aria-pressed="true">Tất cả (${s.total})</button><button type="button" data-filter="FAIL" aria-pressed="false">Lỗi (${s.failed})</button><button type="button" data-filter="UNKNOWN" aria-pressed="false">Không rõ (${s.unknown})</button><button type="button" data-filter="PASS" aria-pressed="false">Đạt (${s.passed})</button></div>
${tests.map((t) => testBlock(t, t.verdict !== 'PASS')).join('\n')}
<h2>Ảnh chụp</h2>
${gallery(r)}
<h2>Sự kiện an toàn</h2>
<p class="muted">Mạng ${r.safety.readOnlyNetwork ? 'chỉ đọc (trang không phải site của dự án)' : 'cho phép ghi cùng origin (site của dự án)'} · ${r.safety.usage.actions}/${r.safety.limits.maxActions} thao tác · ${r.safety.usage.llmCalls}/${r.safety.limits.maxLlmCalls} lần gọi LLM${r.safety.halted ? ` · đã dừng: ${htmlEscape(r.safety.haltReason)}` : ''}</p>
${events}
<h2>LLM</h2><p>${llm}</p>
<h2>Tái hiện</h2><pre>${htmlEscape(r.reproduce.command)}</pre><p class="muted">${htmlEscape(r.reproduce.note)}</p>
<p class="muted">Tệp: <a href="report.json">report.json</a> · <a href="junit.xml">junit.xml</a>${r.files.legacyHtml ? ` · <a href="../${htmlEscape(r.files.legacyHtml)}">báo cáo v1</a>` : ''}</p>
</main><script>${SCRIPT}</script></body></html>
`;
}
