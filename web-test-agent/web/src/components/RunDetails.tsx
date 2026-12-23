import { useEffect, useMemo, useState } from 'react'
import './RunDetails.css'

// Detailed report v2 of one run (GET /api/runs/:id/report) and the
// comparison with the previous run of each test (GET /api/runs/:id/compare).
// Same content as reports/<runId>/report.html, in the dashboard theme.

type Verdict = 'PASS' | 'FAIL' | 'UNKNOWN'

interface StepEvidence {
  screenshot: string | null
  screenshotSkipped: string | null
  domSnippet: string | null
  consoleErrors: { text: string; at: string }[]
  failedRequests: { method: string; url: string; status: number | null; failure: string }[]
}
interface Step {
  order: number
  action: string
  target: string
  locator: string | null
  value: string | null
  outcome: 'passed' | 'failed' | 'blocked' | 'not_run'
  durationMs: number
  urlAfter: string | null
  error: string | null
  healed: boolean
  evidence: StepEvidence | null
}
interface Assertion {
  type: string
  description: string
  target: string | null
  expected: string | null
  actual: string | null
  passed: boolean
  error: string | null
}
interface Healing {
  stepOrder: number
  oldLocator: string
  newLocator: string | null
  strategy: string | null
  confidence: number | null
  topCandidates: { locator: string; strategy: string; score: number; alsoMatchedBy?: string[] }[]
  distinctElements?: number
  accepted: boolean
  reason: string
  usedLlm: boolean
}
interface TestV2 {
  testCaseId: string
  name: string
  verdict: Verdict
  reason: string
  durationMs: number
  steps: Step[]
  assertions: Assertion[]
  healing: Healing[]
  finalScreenshot: string | null
  nextSteps: string[]
}
export interface ReportV2 {
  schemaVersion: string
  header: { runId: string; command: string; source: string; mode: string; url: string; startedAt: string; durationMs: number; commitHash: string | null; browserVersion: string | null }
  summary: { total: number; passed: number; failed: number; unknown: number; passRate: number; durationMs: number; healingCount: number; healedAccepted: number; blockedActions: number }
  tests: TestV2[]
  safety: { events: { rule: string; reason: string; detail: string }[]; readOnlyNetwork: boolean; usage: { actions: number; llmCalls: number }; limits: { maxActions: number; maxLlmCalls: number } }
  llm: { calls: number; totalTokens: number; inputTokens: number; outputTokens: number; requestedModels: string[]; servedModels: string[] }
  reproduce: { command: string; note: string }
}
interface Files {
  json: string
  html: string
  junit: string
  base: string
}
interface Comparison {
  testCaseId: string
  name: string
  current: { verdict: Verdict; durationMs: number }
  previous: { runId: string; startedAt: string; verdict: Verdict; durationMs: number } | null
  verdictChanged: boolean
  durationDeltaMs: number | null
  healingChanges: { added: { stepOrder: number; oldLocator: string; newLocator: string | null }[]; removed: { stepOrder: number; oldLocator: string; newLocator: string | null }[] }
  summary: string
}

const VERDICT_VI: Record<Verdict, string> = { PASS: 'Đạt', FAIL: 'Lỗi', UNKNOWN: 'Không rõ' }
const OUTCOME_VI: Record<Step['outcome'], string> = { passed: 'đạt', failed: 'lỗi', blocked: 'bị chặn', not_run: 'không chạy' }
const RANK: Record<Verdict, number> = { FAIL: 0, UNKNOWN: 1, PASS: 2 }
const ms = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`)

function VerdictPill({ verdict }: { verdict: Verdict }) {
  return <span className={`verdict-pill verdict-pill--${verdict}`}>{VERDICT_VI[verdict]}</span>
}

function Shot({ base, src, alt }: { base: string; src: string; alt: string }) {
  return (
    <a href={base + src} target="_blank" rel="noreferrer" className="rd-shot">
      <img src={base + src} alt={alt} loading="lazy" />
    </a>
  )
}

function TestItem({ t, base, open }: { t: TestV2; base: string; open: boolean }) {
  return (
    <details className={`rd-test rd-test--${t.verdict}`} open={open}>
      <summary>
        <VerdictPill verdict={t.verdict} /> <strong>{t.name}</strong> <span className="mono rd-muted">{ms(t.durationMs)}</span>
        <div className="rd-reason">{t.reason}</div>
      </summary>
      <div className="rd-test__body">
        <h4>Các bước</h4>
        <div className="table-responsive">
          <table className="data-table rd-table">
            <thead>
              <tr><th>#</th><th>Thao tác</th><th>Đích</th><th>Kết quả</th><th>Thời gian</th></tr>
            </thead>
            <tbody>
              {t.steps.map(s => (
                <tr key={s.order} className={s.outcome === 'failed' || s.outcome === 'blocked' ? 'rd-row--bad' : ''}>
                  <td className="mono">{s.order}</td>
                  <td>{s.action}</td>
                  <td>
                    <code>{s.target}</code>
                    {s.healed && <span className="rd-heal-tag">đã tìm lại → <code>{s.locator}</code></span>}
                    {s.value && <div className="rd-muted">giá trị: <code>{s.value}</code></div>}
                    {s.error && <div className="rd-error">{s.error}</div>}
                    {s.evidence && s.outcome !== 'passed' && (
                      <div className="rd-evidence">
                        {s.evidence.screenshot && <Shot base={base} src={s.evidence.screenshot} alt={`Ảnh bước ${s.order}`} />}
                        {s.evidence.domSnippet && (
                          <details><summary>Đoạn DOM</summary><pre>{s.evidence.domSnippet}</pre></details>
                        )}
                        {s.evidence.consoleErrors.length > 0 && (
                          <details open><summary>Lỗi console ({s.evidence.consoleErrors.length})</summary>
                            <ul>{s.evidence.consoleErrors.map((c, i) => <li key={i}><code>{c.text}</code></li>)}</ul>
                          </details>
                        )}
                        {s.evidence.failedRequests.length > 0 && (
                          <details open><summary>Request thất bại ({s.evidence.failedRequests.length})</summary>
                            <ul>{s.evidence.failedRequests.map((r, i) => <li key={i}><code>{r.method} {r.url}</code> – {r.failure}</li>)}</ul>
                          </details>
                        )}
                      </div>
                    )}
                  </td>
                  <td><span className={`rd-outcome rd-outcome--${s.outcome}`}>{OUTCOME_VI[s.outcome]}</span></td>
                  <td className="mono nowrap">{ms(s.durationMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h4>Kiểm tra kết quả</h4>
        {t.assertions.length === 0 ? (
          <p className="rd-muted">Kịch bản không có bước kiểm tra kết quả.</p>
        ) : (
          <div className="table-responsive">
            <table className="data-table rd-table">
              <thead>
                <tr><th>Loại</th><th>Đích</th><th>Mong đợi</th><th>Thực tế</th><th>Kết quả</th></tr>
              </thead>
              <tbody>
                {t.assertions.map((a, i) => (
                  <tr key={i} className={a.passed ? '' : 'rd-row--bad'}>
                    <td>{a.type}<div className="rd-muted">{a.description}</div></td>
                    <td><code>{a.target ?? ''}</code></td>
                    <td>{a.expected ?? ''}</td>
                    <td>{a.actual ?? a.error ?? ''}</td>
                    <td><span className={`rd-outcome rd-outcome--${a.passed ? 'passed' : 'failed'}`}>{a.passed ? 'đạt' : 'lỗi'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {t.healing.length > 0 && (
          <>
            <h4>Tự phục hồi</h4>
            <div className="table-responsive">
              <table className="data-table rd-table">
                <thead>
                  <tr><th>Bước</th><th>Vị trí cũ → mới</th><th>Chiến lược</th><th>Ứng viên (mỗi dòng 1 phần tử)</th><th>Kết quả</th></tr>
                </thead>
                <tbody>
                  {t.healing.map((h, i) => (
                    <tr key={i}>
                      <td className="mono">{h.stepOrder}</td>
                      <td><code>{h.oldLocator}</code> → <code>{h.newLocator ?? '–'}</code></td>
                      <td>{h.strategy ?? '–'}{h.confidence !== null && <span className="mono"> {h.confidence.toFixed(2)}</span>}{h.usedLlm && ' (LLM)'}</td>
                      <td>
                        {h.distinctElements === 1 && (
                          <div className="rd-muted">
                            Chỉ có 1 phần tử khớp mô tả{h.topCandidates[0]?.alsoMatchedBy?.length ? ` (tìm thấy qua ${1 + h.topCandidates[0].alsoMatchedBy.length} locator khác nhau)` : ''}; không có phần tử thay thế nào để so sánh.
                          </div>
                        )}
                        {h.distinctElements === 0 && <div className="rd-muted">Không có phần tử nào khớp mô tả.</div>}
                        <ol className="rd-cands">
                          {h.topCandidates.map((c, j) => (
                            <li key={j}>
                              <code>{c.locator}</code> <span className="rd-muted">{c.strategy} {c.score.toFixed(2)}</span>
                              {c.alsoMatchedBy?.length ? <div className="rd-muted">cùng phần tử, cũng khớp qua: {c.alsoMatchedBy.join(', ')}</div> : null}
                            </li>
                          ))}
                        </ol>
                      </td>
                      <td>
                        <span className={`rd-outcome rd-outcome--${h.accepted ? 'passed' : 'failed'}`}>{h.accepted ? 'chấp nhận' : 'từ chối'}</span>
                        <div className="rd-muted">{h.reason}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {t.nextSteps.length > 0 && (
          <>
            <h4>Nên làm gì tiếp</h4>
            <ul className="rd-hints">{t.nextSteps.map((n, i) => <li key={i}>{n}</li>)}</ul>
          </>
        )}
        {t.finalScreenshot && (
          <figure className="rd-final">
            <Shot base={base} src={t.finalScreenshot} alt="Ảnh sau bước cuối" />
            <figcaption className="rd-muted">Sau bước cuối</figcaption>
          </figure>
        )}
      </div>
    </details>
  )
}

export default function RunDetails({ runId, finished, legacyHref }: { runId: string; finished: boolean; legacyHref?: string | null }) {
  const [report, setReport] = useState<ReportV2 | null>(null)
  const [files, setFiles] = useState<Files | null>(null)
  const [missing, setMissing] = useState(false)
  const [compare, setCompare] = useState<Comparison[] | null>(null)
  const [filter, setFilter] = useState<'ALL' | Verdict>('ALL')

  useEffect(() => {
    setReport(null)
    setFiles(null)
    setCompare(null)
    setMissing(false)
    setFilter('ALL')
    if (!finished) return
    fetch(`/api/runs/${runId}/report`)
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (!data) {
          setMissing(true)
          return
        }
        setReport(data.report)
        setFiles(data.files)
      })
      .catch(() => setMissing(true))
    fetch(`/api/runs/${runId}/compare`)
      .then(res => (res.ok ? res.json() : null))
      .then(data => setCompare(data?.tests ?? null))
      .catch(() => {})
  }, [runId, finished])

  const tests = useMemo(() => {
    if (!report) return []
    return report.tests
      .map((t, i) => ({ t, i }))
      .sort((a, b) => RANK[a.t.verdict] - RANK[b.t.verdict] || a.i - b.i)
      .map(x => x.t)
      .filter(t => filter === 'ALL' || t.verdict === filter)
  }, [report, filter])

  if (!finished) return null
  if (missing)
    return (
      <p className="rd-missing" role="status">
        <strong>Lượt chạy này không có báo cáo chi tiết.</strong> Nó được tạo từ trước khi có báo cáo chi tiết, hoặc đã dừng trước khi chạy kịch bản.{legacyHref && <> <a href={legacyHref} target="_blank" rel="noreferrer" className="report-link">Mở báo cáo HTML cũ</a></>}
      </p>
    )
  if (!report || !files) return <p className="rd-muted">Đang tải báo cáo chi tiết…</p>

  const s = report.summary
  const gallery = tests.flatMap(t => [
    ...t.steps.filter(st => st.evidence?.screenshot).map(st => ({ src: st.evidence!.screenshot!, cap: `${t.name} – bước ${st.order}` })),
    ...(t.finalScreenshot ? [{ src: t.finalScreenshot, cap: `${t.name} – sau bước cuối` }] : []),
  ])

  return (
    <section className="run-details" aria-labelledby="run-details-title">
      <div className="rd-head">
        <h3 id="run-details-title" className="rd-title">Báo cáo chi tiết</h3>
        <div className="rd-downloads" role="group" aria-label="Tải báo cáo">
          <a className="btn btn--secondary btn--sm" href={files.html} target="_blank" rel="noreferrer">Mở HTML</a>
          <a className="btn btn--secondary btn--sm" href={files.json} download={`report-${runId}.json`}>Tải JSON</a>
          <a className="btn btn--secondary btn--sm" href={files.html} download={`report-${runId}.html`}>Tải HTML</a>
          <a className="btn btn--secondary btn--sm" href={files.junit} download={`junit-${runId}.xml`}>Tải JUnit XML</a>
        </div>
      </div>

      <div className="rd-cards" aria-label="Tổng quan">
        <div className="rd-card"><b>{s.total}</b><span>Kịch bản</span></div>
        <div className="rd-card rd-card--pass"><b>{s.passed}</b><span>Đạt</span></div>
        <div className="rd-card rd-card--fail"><b>{s.failed}</b><span>Lỗi</span></div>
        <div className="rd-card rd-card--unknown"><b>{s.unknown}</b><span>Không rõ</span></div>
        <div className="rd-card"><b>{s.passRate}%</b><span>Tỉ lệ đạt</span></div>
        <div className="rd-card"><b>{ms(s.durationMs)}</b><span>Thời gian</span></div>
        <div className="rd-card rd-card--warn"><b>{s.healingCount}</b><span>Lần tìm lại phần tử ({s.healedAccepted} thành công)</span></div>
        <div className="rd-card rd-card--warn"><b>{s.blockedActions}</b><span>Thao tác bị chặn</span></div>
      </div>

      <div className="command-examples rd-filter" role="group" aria-label="Lọc theo kết quả">
        {(['ALL', 'FAIL', 'UNKNOWN', 'PASS'] as const).map(f => (
          <button key={f} type="button" className="chip-btn" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f === 'ALL' ? `Tất cả (${s.total})` : `${VERDICT_VI[f]} (${f === 'FAIL' ? s.failed : f === 'PASS' ? s.passed : s.unknown})`}
          </button>
        ))}
      </div>

      <div className="rd-tests">
        {tests.length === 0 && <p className="rd-muted">Không có kịch bản nào ở bộ lọc này.</p>}
        {tests.map(t => <TestItem key={t.testCaseId + t.name} t={t} base={files.base} open={t.verdict !== 'PASS'} />)}
      </div>

      <h4 className="rd-h">So với lượt chạy trước</h4>
      {!compare ? (
        <p className="rd-muted">Đang so sánh…</p>
      ) : (
        <div className="table-responsive">
          <table className="data-table rd-table">
            <thead>
              <tr><th>Kịch bản</th><th>Trước</th><th>Nay</th><th>Thời gian</th><th>Tự phục hồi</th></tr>
            </thead>
            <tbody>
              {compare.map(c => (
                <tr key={c.testCaseId + c.name} className={c.verdictChanged ? 'rd-row--changed' : ''}>
                  <td>{c.name}<div className="rd-muted">{c.summary}</div></td>
                  <td>{c.previous ? <VerdictPill verdict={c.previous.verdict} /> : '–'}</td>
                  <td><VerdictPill verdict={c.current.verdict} /></td>
                  <td className="mono nowrap">{c.durationDeltaMs === null ? '–' : `${c.durationDeltaMs >= 0 ? '+' : ''}${Math.round(c.durationDeltaMs)} ms`}</td>
                  <td>
                    {c.healingChanges.added.map((h, i) => <div key={`a${i}`}>+ <code>{h.oldLocator}</code> → <code>{h.newLocator ?? '–'}</code></div>)}
                    {c.healingChanges.removed.map((h, i) => <div key={`r${i}`} className="rd-muted">− <code>{h.oldLocator}</code> → <code>{h.newLocator ?? '–'}</code></div>)}
                    {c.healingChanges.added.length + c.healingChanges.removed.length === 0 && '–'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h4 className="rd-h">Ảnh chụp</h4>
      {gallery.length === 0 ? (
        <p className="rd-muted">Không có ảnh chụp.</p>
      ) : (
        <div className="rd-gallery">
          {gallery.map((g, i) => (
            <figure key={i}>
              <Shot base={files.base} src={g.src} alt={g.cap} />
              <figcaption className="rd-muted">{g.cap}</figcaption>
            </figure>
          ))}
        </div>
      )}

      <h4 className="rd-h">An toàn và LLM</h4>
      <p className="rd-muted">
        Mạng {report.safety.readOnlyNetwork ? 'chỉ đọc' : 'cho phép ghi cùng origin'} · {report.safety.usage.actions}/{report.safety.limits.maxActions} thao tác ·{' '}
        {report.llm.calls ? `${report.llm.calls} lần gọi LLM, ${report.llm.totalTokens} token (${report.llm.servedModels.join(', ') || report.llm.requestedModels.join(', ')})` : 'không gọi LLM'}
      </p>
      {report.safety.events.length === 0 ? (
        <p className="rd-muted">Không có thao tác nào bị chặn.</p>
      ) : (
        <ul className="rd-events">
          {report.safety.events.map((e, i) => (
            <li key={i}><span className="rd-outcome rd-outcome--blocked">{e.rule}</span> {e.reason} <div className="rd-muted mono">{e.detail}</div></li>
          ))}
        </ul>
      )}

      <h4 className="rd-h">Tái hiện</h4>
      <pre className="rd-pre">{report.reproduce.command}</pre>
      <p className="rd-muted">{report.reproduce.note}</p>
      <p className="rd-muted mono">
        {report.schemaVersion} · commit {report.header.commitHash?.slice(0, 7) ?? '–'} · {report.header.browserVersion ?? ''}
      </p>
    </section>
  )
}
