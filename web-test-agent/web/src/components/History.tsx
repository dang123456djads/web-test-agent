import { type LabStats, type RunRecord, type RunReport, num, pct, reportHref, when } from '../api'
import { SourceBadge, StatusChip } from './Badges'
import './History.css'

// "Lịch sử": every recorded run, and figures read from the detailed reports of
// the most recent ones. Nothing is invented: missing data is shown as missing.

const HEAL_THRESHOLD = 0.75

function PassChart({ reports }: { reports: RunReport[] }) {
  const pts = [...reports].reverse() // oldest -> newest
  return (
    <figure className="pass-chart">
      <div className="pass-chart__plot">
        {pts.map((p) => {
          const { passed, total } = p.summary
          return (
            <div key={p.runId} className="pass-chart__col" tabIndex={0} role="img" aria-label={`${p.objective}, ${when(p.startedAt)}: ${passed}/${total} đạt`}>
              <span className="pass-chart__track">
                <span className="pass-chart__fill" style={{ height: `${total ? (passed / total) * 100 : 0}%` }} />
              </span>
              <span className="pass-chart__value">{passed}/{total}</span>
              <span className="pass-chart__tip">{p.objective}<br />{when(p.startedAt)}</span>
            </div>
          )
        })}
      </div>
      <figcaption>Mỗi cột là một lượt chạy, cũ nhất bên trái. Phần tô đậm là tỉ lệ kịch bản đạt.</figcaption>
    </figure>
  )
}

function HealingLog({ reports }: { reports: RunReport[] }) {
  const events = reports.flatMap((r) => r.healing.map((h, i) => ({ ...h, key: `${r.runId}-${i}`, startedAt: r.startedAt }))).slice(0, 8)
  if (!events.length) return <p className="empty">Các lượt chạy gần đây không có phần tử nào phải tìm lại.</p>
  return (
    <ul className="heal-log">
      {events.map((e) => (
        <li key={e.key}>
          <p className="heal-log__change mono">{e.oldLocator} → {e.newLocator ?? 'không tìm được'}</p>
          <p className="heal-log__meta">
            <strong className={e.accepted ? 'ok-text' : 'error-text'}>{e.accepted ? '✓ Chấp nhận' : '✕ Từ chối'}</strong>
            {e.confidence !== null && <span>độ tin cậy {e.confidence.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}</span>}
            <span>{when(e.startedAt)}</span>
          </p>
        </li>
      ))}
    </ul>
  )
}

export default function History({ runs, stats, onOpen }: { runs: RunRecord[]; stats: LabStats; onOpen: (run: RunRecord) => void }) {
  const t = stats.totals
  const basis = `${stats.reports.length} lượt chạy gần nhất có báo cáo chi tiết`
  return (
    <div className="page history">
      <h1 className="page__title">Lịch sử chạy</h1>
      {runs.length === 0 ? (
        <p className="empty">Chưa có lượt chạy nào. Mở trang Kiểm thử để chạy lượt đầu tiên.</p>
      ) : (
        <>
          <dl className="figures">
            <div><dt>Lượt chạy đã ghi</dt><dd>{num(runs.length)}</dd></div>
            <div><dt>Kịch bản đạt</dt><dd>{t && t.tests ? pct(t.passed, t.tests) : '–'}</dd></div>
            <div><dt>Kịch bản có lỗi</dt><dd>{t ? num(t.failed) : '–'}</dd></div>
            <div><dt>Phần tử tìm lại được</dt><dd>{t ? (t.healing ? `${t.healed}/${t.healing}` : '0') : '–'}</dd></div>
          </dl>
          <p className="basis" role="status">{stats.loading ? 'Đang đọc báo cáo…' : stats.reports.length ? `Trừ số lượt chạy, các số trên tính từ ${basis}.` : 'Chưa có lượt chạy nào có báo cáo chi tiết.'}</p>

          <div className="table-responsive table-responsive--full past-runs-panel">
            <table className="data-table past-runs-table">
              <thead>
                <tr><th scope="col">Thời gian</th><th scope="col">Lệnh</th><th scope="col">Kết quả</th><th scope="col">Báo cáo</th><th scope="col"><span className="visually-hidden">Thao tác</span></th></tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.id}>
                    <td className="nowrap">{when(run.startedAt)}</td>
                    <td>
                      {run.objective} <SourceBadge source={run.source} />
                      {run.partial && <span className="source-badge source-badge--partial">một phần</span>}
                    </td>
                    <td><StatusChip status={run.status} /></td>
                    <td>{run.reportPath ? <a href={reportHref(run.reportPath)} target="_blank" rel="noreferrer" className="report-link">Mở HTML</a> : 'không có'}</td>
                    <td className="cell-action"><button type="button" className="btn btn--secondary btn--sm" onClick={() => onOpen(run)}>Xem chi tiết</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="history__more">
            {stats.reports.length > 0 && (
              <section aria-labelledby="h-chart">
                <h2 id="h-chart" className="section-title">Tỉ lệ đạt qua các lượt chạy</h2>
                <PassChart reports={stats.reports} />
              </section>
            )}
            <section aria-labelledby="h-heal">
              <h2 id="h-heal" className="section-title">Phần tử phải tìm lại</h2>
              <p className="basis">Agent chỉ chấp nhận khi độ tin cậy từ {HEAL_THRESHOLD.toLocaleString('vi-VN')} trở lên.</p>
              <HealingLog reports={stats.reports} />
            </section>
          </div>
        </>
      )}
    </div>
  )
}
