import { useEffect, useMemo, useState } from 'react'
import './Overview.css'

// ============================================================
// "Tổng quan" (Research Lab overview). Every number comes from the API:
//   - GET /api/runs                  run list (status, start time, objective, source)
//   - GET /api/runs/:id/report       report v2 per run (summary, tests[].healing[])
// No sample data: anything missing is shown as an empty state.
// ============================================================

export interface OverviewRun {
  id: string
  objective: string
  status: 'running' | 'completed' | 'failed'
  startedAt: number
  reportPath: string | null
  source?: string | null
}

interface ReportSummary {
  total: number
  passed: number
  failed: number
  passRate: number
  healingCount: number
  healedAccepted: number
}

interface HealingEvent {
  oldLocator: string
  newLocator: string | null
  confidence: number | null
  accepted: boolean
  reason: string
}

interface RunReport {
  runId: string
  startedAt: number
  objective: string
  summary: ReportSummary
  healing: HealingEvent[]
}

export interface LabStats {
  loading: boolean
  /** reports actually loaded (newest first) */
  reports: RunReport[]
  totals: { tests: number; passed: number; failed: number; healing: number; healed: number } | null
  /** failed tests / all tests over the loaded reports, 0..100; null when there is no report */
  failureRate: number | null
}

/** How many recent finished runs are read for the KPIs, chart and healing log */
export const REPORT_WINDOW = 12
/** Default confidence threshold of grounding / healing (src/grounding, see reports/sensitivity) */
export const HEAL_THRESHOLD = 0.75

/** Load the report v2 of the most recent finished runs (newest first). */
export function useLabStats(runs: OverviewRun[]): LabStats {
  const candidates = useMemo(
    () => runs.filter((r) => r.status !== 'running' && r.reportPath).sort((a, b) => b.startedAt - a.startedAt).slice(0, REPORT_WINDOW),
    [runs],
  )
  const key = candidates.map((r) => r.id).join(',')
  const [state, setState] = useState<{ key: string; reports: RunReport[]; loading: boolean }>({ key: '', reports: [], loading: false })

  useEffect(() => {
    if (!key) return
    let cancelled = false
    setState((s) => ({ ...s, loading: true }))
    Promise.all(
      candidates.map(async (run) => {
        try {
          const res = await fetch(`/api/runs/${run.id}/report`)
          if (!res.ok) return null
          const data = await res.json()
          const rep = data.report
          if (!rep?.summary) return null
          const healing: HealingEvent[] = (rep.tests ?? []).flatMap((t: { healing?: HealingEvent[] }) => t.healing ?? [])
          return { runId: run.id, startedAt: run.startedAt, objective: run.objective, summary: rep.summary as ReportSummary, healing } satisfies RunReport
        } catch {
          return null
        }
      }),
    ).then((list) => {
      if (!cancelled) setState({ key, reports: list.filter((r): r is RunReport => r !== null), loading: false })
    })
    return () => {
      cancelled = true
    }
    // candidates is derived from key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const reports = key && state.key === key ? state.reports : []
  const totals = reports.length
    ? reports.reduce(
        (t, r) => ({
          tests: t.tests + r.summary.total,
          passed: t.passed + r.summary.passed,
          failed: t.failed + r.summary.failed,
          healing: t.healing + r.summary.healingCount,
          healed: t.healed + r.summary.healedAccepted,
        }),
        { tests: 0, passed: 0, failed: 0, healing: 0, healed: 0 },
      )
    : null
  const failureRate = totals && totals.tests > 0 ? (totals.failed / totals.tests) * 100 : null
  return { loading: !!key && (state.loading || state.key !== key), reports, totals, failureRate }
}

const pct = (v: number) => `${v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`
const when = (ms: number) => new Date(ms).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const EMPTY = 'Chưa có dữ liệu'

function StatusText({ status }: { status: OverviewRun['status'] }) {
  const map = { completed: ['ok', 'Hoàn tất', '✓'], failed: ['bad', 'Lỗi', '✕'], running: ['run', 'Đang chạy', '…'] } as const
  const [tone, label, mark] = map[status]
  return (
    <span className={`ov-status ov-status--${tone}`}>
      <span aria-hidden="true">{mark}</span> {label}
    </span>
  )
}

function Kpi({ label, value, sub }: { label: string; value: string | null; sub: string }) {
  return (
    <div className="ov-kpi">
      <p className="ov-kpi__label">{label}</p>
      <p className={`ov-kpi__value${value === null ? ' ov-kpi__value--empty' : ''}`}>{value ?? EMPTY}</p>
      <p className="ov-kpi__sub">{sub}</p>
    </div>
  )
}

function RateChart({ reports }: { reports: RunReport[] }) {
  const pts = [...reports].reverse() // oldest -> newest
  if (!pts.length) return <p className="ov-empty">{EMPTY}: chưa có lượt chạy nào có báo cáo.</p>
  const W = 600
  const H = 200
  const top = 12
  const lineH = 120
  const barBase = H - 14
  const barMax = 44
  const maxF = Math.max(1, ...pts.map((p) => p.summary.failed))
  const x = (i: number) => (pts.length === 1 ? W / 2 : 52 + (i * (W - 76)) / (pts.length - 1)) // left margin keeps the axis labels clear of the first point
  const y = (rate: number) => top + lineH - (rate / 100) * lineH
  const line = pts.map((p, i) => `${x(i).toFixed(1)},${y(p.summary.passRate).toFixed(1)}`).join(' ')
  return (
    <figure className="ov-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby="ov-chart-title">
        <title id="ov-chart-title">Tỷ lệ đạt (đường) và số ca lỗi (cột) của {pts.length} lượt chạy gần nhất có báo cáo</title>
        {[0, 50, 100].map((g) => (
          <g key={g}>
            <line x1="0" x2={W} y1={y(g)} y2={y(g)} className="ov-chart__grid" />
            <text x="2" y={y(g) - 3} className="ov-chart__axis">{g}%</text>
          </g>
        ))}
        {pts.map((p, i) => {
          const h = p.summary.failed === 0 ? 0 : Math.max(3, (p.summary.failed / maxF) * barMax)
          return <rect key={p.runId} x={x(i) - 7} y={barBase - h} width="14" height={h} rx="3" className="ov-chart__bar" />
        })}
        <polyline points={line} className="ov-chart__line" />
        {pts.map((p, i) => (
          <circle key={p.runId} cx={x(i)} cy={y(p.summary.passRate)} r="4.5" className="ov-chart__dot" />
        ))}
      </svg>
      <figcaption className="ov-chart__caption">
        <span className="ov-legend ov-legend--line">Tỷ lệ đạt</span>
        <span className="ov-legend ov-legend--bar">Số ca lỗi</span>
        <span>Mỗi điểm là một lượt chạy, cũ nhất bên trái.</span>
      </figcaption>
      <table className="visually-hidden">
        <caption>Số liệu của biểu đồ</caption>
        <thead>
          <tr>
            <th scope="col">Thời gian</th>
            <th scope="col">Tỷ lệ đạt</th>
            <th scope="col">Ca lỗi</th>
          </tr>
        </thead>
        <tbody>
          {pts.map((p) => (
            <tr key={p.runId}>
              <td>{when(p.startedAt)}</td>
              <td>{pct(p.summary.passRate)}</td>
              <td>{p.summary.failed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}

/** Pipeline status mirrors docs/IMPLEMENTATION-STATUS.md: Planner is a skeleton (TODO), the others are implemented. */
const PIPELINE: { name: string; ready: boolean }[] = [
  { name: 'Planner', ready: false },
  { name: 'Explorer', ready: true },
  { name: 'Test Generator', ready: true },
  { name: 'Grounding', ready: true },
  { name: 'Executor', ready: true },
  { name: 'Observer', ready: true },
  { name: 'Evaluator', ready: true },
  { name: 'Self-Healing', ready: true },
  { name: 'Reporter', ready: true },
]

function Whiteboard() {
  return (
    <section className="ov-board" aria-labelledby="ov-board-title">
      <h3 id="ov-board-title" className="ov-board__title">Quy trình của agent</h3>
      <ol className="ov-board__list">
        {PIPELINE.map((s) => (
          <li key={s.name} className={`ov-board__step${s.ready ? '' : ' ov-board__step--soon'}`}>
            <span className="ov-board__mark" aria-hidden="true">{s.ready ? '✓' : '○'}</span>
            <span className="ov-board__name">{s.name}</span>
            <span className="ov-board__state">{s.ready ? 'đã có' : 'sắp có'}</span>
          </li>
        ))}
      </ol>
      <p className="ov-board__note">Theo docs/IMPLEMENTATION-STATUS.md.</p>
    </section>
  )
}

function HealingLog({ reports }: { reports: RunReport[] }) {
  const events = reports.flatMap((r) => r.healing.map((h, i) => ({ ...h, key: `${r.runId}-${i}`, startedAt: r.startedAt }))).slice(0, 8)
  if (!events.length) return <p className="ov-empty">{EMPTY}: các lượt chạy gần đây không có lần tự sửa locator nào.</p>
  return (
    <ul className="ov-heal">
      {events.map((e) => {
        const c = e.confidence
        return (
          <li key={e.key} className="ov-heal__item">
            <p className="ov-heal__loc mono">
              <span>{e.oldLocator}</span> <span aria-hidden="true">→</span>
              <span className="visually-hidden">thành</span> <span>{e.newLocator ?? 'không có'}</span>
            </p>
            <div className="ov-heal__meta">
              <span className={`ov-heal__tag ov-heal__tag--${e.accepted ? 'ok' : 'no'}`}>{e.accepted ? '✓ Chấp nhận' : '✕ Từ chối'}</span>
              <span className="mono">{c === null ? 'không có điểm' : `điểm ${c.toFixed(2)}`}</span>
              <span className="ov-heal__when">{when(e.startedAt)}</span>
            </div>
            {c !== null && (
              <div className="ov-score" role="img" aria-label={`Điểm tin cậy ${c.toFixed(2)}, ngưỡng ${HEAL_THRESHOLD}`}>
                <span className="ov-score__fill" style={{ width: `${Math.max(0, Math.min(1, c)) * 100}%` }} />
                <span className="ov-score__mark" style={{ left: `${HEAL_THRESHOLD * 100}%` }} aria-hidden="true" />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function CatCard({ stats, runCount }: { stats: LabStats; runCount: number }) {
  const rate = stats.failureRate
  const state: 'none' | 'asleep' | 'awake' = runCount === 0 || rate === null ? 'none' : rate < 10 ? 'asleep' : 'awake'
  const line =
    state === 'none'
      ? 'Chưa có lượt chạy nào có báo cáo để mèo canh.'
      : state === 'asleep'
        ? `Mèo đang ngủ: tỷ lệ lỗi ${pct(rate!)}, dưới 10%.`
        : `Mèo đã thức: tỷ lệ lỗi ${pct(rate!)}, từ 10% trở lên.`
  return (
    <section className="cat-card" aria-labelledby="cat-title">
      <h2 id="cat-title" className="cat-card__title">Góc mèo</h2>
      <svg className={`cat cat--${state}`} viewBox="0 0 160 90" aria-hidden="true" focusable="false">
        <ellipse cx="78" cy="70" rx="52" ry="16" className="cat__body" />
        <path d="M30 70 q-18 -4 -14 -20" className="cat__tail" />
        <circle cx="112" cy="56" r="20" className="cat__body" />
        <path d="M96 42 l4 -14 l10 10 z M118 38 l10 -10 l4 14 z" className="cat__body" />
        {state === 'awake' ? (
          <g className="cat__eyes">
            <circle cx="105" cy="55" r="3.2" />
            <circle cx="119" cy="55" r="3.2" />
          </g>
        ) : (
          <g className="cat__eyes-closed">
            <path d="M101 56 q4 3 8 0" />
            <path d="M115 56 q4 3 8 0" />
          </g>
        )}
        {state === 'asleep' && (
          <text x="132" y="28" className="cat__z">z</text>
        )}
      </svg>
      <p className="cat-card__line">{line}</p>
    </section>
  )
}

export default function Overview({ runs, stats, onOpenRun }: { runs: OverviewRun[]; stats: LabStats; onOpenRun: (id: string) => void }) {
  const completed = runs.filter((r) => r.status === 'completed').length
  const failed = runs.filter((r) => r.status === 'failed').length
  const running = runs.filter((r) => r.status === 'running').length
  const t = stats.totals
  const recent = [...runs].sort((a, b) => b.startedAt - a.startedAt).slice(0, 8)
  // every report-based figure states its basis: only the most recent runs that have a report v2
  const windowNote = stats.reports.length ? `trong ${stats.reports.length} run gần nhất có report v2` : 'chưa có run nào có report v2'

  return (
    <div className="overview">
      <div className="ov-head">
        <h2 className="ov-head__title">Tổng quan</h2>
        {stats.loading && <p className="ov-head__loading" role="status">Đang đọc báo cáo…</p>}
      </div>

      <div className="ov-kpis">
        <Kpi label="Lượt chạy" value={runs.length ? runs.length.toLocaleString('vi-VN') : null} sub={runs.length ? `tất cả lượt chạy đã ghi: ${completed} hoàn tất · ${failed} lỗi · ${running} đang chạy` : 'chưa có lượt chạy nào'} />
        <Kpi label="Tỷ lệ đạt" value={t && t.tests ? pct((t.passed / t.tests) * 100) : null} sub={t ? `${t.passed}/${t.tests} ca, ${windowNote} (không phải mọi lượt chạy)` : windowNote} />
        <Kpi label="Ca lỗi" value={t ? t.failed.toLocaleString('vi-VN') : null} sub={stats.failureRate !== null ? `tỷ lệ lỗi ${pct(stats.failureRate)}, ${windowNote}` : windowNote} />
        <Kpi label="Tự sửa locator" value={t && t.healing ? `${t.healed}/${t.healing}` : t ? '0' : null} sub={t ? (t.healing ? `lần được chấp nhận / lần tự sửa, ${windowNote}` : `không có lần tự sửa nào, ${windowNote}`) : windowNote} />
      </div>

      <div className="ov-grid">
        <section className="panel ov-panel" aria-labelledby="ov-chart-h">
          <h3 id="ov-chart-h" className="panel__label">Tỷ lệ đạt và ca lỗi</h3>
          <p className="ov-basis">{windowNote}</p>
          <RateChart reports={stats.reports} />
        </section>
        <Whiteboard />
      </div>

      <div className="ov-grid ov-grid--even">
        <section className="panel ov-panel" aria-labelledby="ov-runs-h">
          <h3 id="ov-runs-h" className="panel__label">Lượt chạy gần đây</h3>
          {recent.length === 0 ? (
            <p className="ov-empty">{EMPTY}: chưa có lượt chạy nào.</p>
          ) : (
            <div className="table-responsive">
              <table className="data-table ov-runs">
                <thead>
                  <tr>
                    <th scope="col">Thời gian</th>
                    <th scope="col">Lệnh</th>
                    <th scope="col">Trạng thái</th>
                    <th scope="col"><span className="visually-hidden">Thao tác</span></th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((r) => (
                    <tr key={r.id}>
                      <td className="mono nowrap">{when(r.startedAt)}</td>
                      <td>{r.objective}</td>
                      <td><StatusText status={r.status} /></td>
                      <td>
                        <button type="button" className="btn btn--secondary btn--sm" onClick={() => onOpenRun(r.id)}>Xem chi tiết</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section className="panel ov-panel" aria-labelledby="ov-heal-h">
          <h3 id="ov-heal-h" className="panel__label">Nhật ký tự sửa locator</h3>
          <p className="ov-heal__legend">Vạch dọc là ngưỡng tin cậy mặc định {HEAL_THRESHOLD.toLocaleString('vi-VN')}; {windowNote}.</p>
          <HealingLog reports={stats.reports} />
        </section>
      </div>
    </div>
  )
}
