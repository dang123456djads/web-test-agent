import { useEffect, useMemo, useRef, useState } from 'react'
import StageFlow, { type Stage } from './StageFlow'
import './ExploreTab.css'

// "Khám phá" tab: start a site-map crawl with budgets (POST /api/explore),
// follow it live (SSE), then read pages / forms / skipped items and the
// planned targets; selected targets run through the normal test-command
// path (library only unless AI is allowed).

interface Budgets { maxPages: number; maxDepth: number; maxActions: number; maxSeconds: number; delayMs: number }
interface Field { selector: string; type: string; label: string | null; name: string | null; required: boolean; pattern: string | null; minLength: number | null; maxLength: number | null; min: string | null; max: string | null; options: { value: string; text: string }[] }
interface Form { formId: string; stateId: string; url: string; selector: string; heading: string | null; fields: Field[]; submit: { label: string } | null; classification: { kind: string; evidence: string[] } }
interface State { stateId: string; url: string; title: string; depth: number; via: { kind: string; fromStateId: string | null; label: string | null }; headings: { level: number; text: string }[]; formIds: string[]; links: unknown[]; buttons: unknown[] }
interface Skipped { kind: string; target: string; reason: string; detail: string }
interface Target { id: string; kind: string; requirement: string; refersTo: { url: string; label: string | null }; risks: string[]; priority: 'high' | 'medium' | 'low'; rationale: string; suggested: boolean }
interface SiteMap {
  version: string
  startUrl: string
  ownSite: boolean
  readOnlyNetwork: boolean
  budgets: Budgets
  used: { pages: number; states: number; actions: number; maxDepthReached: number; seconds: number }
  stopReason: string
  requests: { total: number; byMethod: Record<string, number>; blocked: number; robotsTxt: string }
  states: State[]
  forms: Form[]
  skipped: Skipped[]
  duplicateStates: number
  safety: { violations: { kind: string; detail: string }[] }
  coverage: { elementsDiscovered: number; elementsExercised: number; ratio: number }
}
interface Exploration { id: string; url: string; status: 'running' | 'completed' | 'failed'; error: string | null; siteMap: SiteMap | null; targets: Target[]; budgets: Budgets }
interface Progress { msg?: string; level?: string; time?: string; used?: { pages: number; states: number; actions: number; seconds: number }; event?: string; status?: string }
interface RunStart { runs: { runId: string; objective: string; mode: string }[]; refused: { targetId: string; reason: string }[]; mode: string }

const KIND_VI: Record<string, string> = { login: 'Đăng nhập', register: 'Đăng ký', search: 'Tìm kiếm', contact: 'Liên hệ', other: 'Khác' }
const RISK_VI: Record<string, string> = { dangerous: 'nguy hiểm', 'needs-test-data': 'cần dữ liệu thử', 'needs-credentials': 'cần tài khoản' }
const PRIORITY_VI: Record<string, string> = { high: 'cao', medium: 'vừa', low: 'thấp' }
const REASON_VI: Record<string, string> = {
  off_origin: 'khác origin',
  not_allowed_origin: 'ngoài danh sách cho phép',
  robots_disallow: 'robots.txt cấm',
  non_http_scheme: 'không phải http',
  dangerous_control: 'thao tác nguy hiểm',
  form_submit_not_own_site: 'không gửi form',
  download: 'tải xuống',
  budget: 'hết ngân sách',
  depth: 'quá độ sâu',
  navigation_error: 'lỗi tải trang',
  blocked_by_guard: 'lớp an toàn chặn',
}
const STOP_VI: Record<string, string> = { frontier_exhausted: 'đã khám phá hết', max_pages: 'đủ số trang', max_actions: 'hết số thao tác', max_seconds: 'hết thời gian', guard_halted: 'lớp an toàn dừng' }

const EXPLORE_STAGES: Stage[] = [
  { key: 'open', name: 'Mở trang', text: 'Chỉ những trang trong danh sách cho phép' },
  { key: 'walk', name: 'Đi theo liên kết', text: 'Trong giới hạn số trang, độ sâu, thời gian' },
  { key: 'forms', name: 'Tìm form', text: 'Ghi các ô nhập và ràng buộc của chúng' },
  { key: 'suggest', name: 'Gợi ý kiểm thử', text: 'Bạn chọn mục nào sẽ được sinh test' },
]

const VIA_VI: Record<string, string> = { start: 'bắt đầu', link: 'liên kết', click: 'bấm' }

const BUDGET_FIELDS: { key: keyof Budgets; label: string; min: number; max: number }[] = [
  { key: 'maxPages', label: 'Số trang tối đa', min: 1, max: 50 },
  { key: 'maxDepth', label: 'Độ sâu', min: 0, max: 5 },
  { key: 'maxActions', label: 'Số thao tác', min: 0, max: 200 },
  { key: 'maxSeconds', label: 'Thời gian (giây)', min: 5, max: 300 },
  { key: 'delayMs', label: 'Nghỉ giữa thao tác (ms)', min: 0, max: 5000 },
]

function constraints(f: Field): string {
  const r: string[] = []
  if (f.required) r.push('bắt buộc')
  if (f.minLength !== null) r.push(`≥ ${f.minLength} ký tự`)
  if (f.maxLength !== null) r.push(`≤ ${f.maxLength} ký tự`)
  if (f.min !== null) r.push(`min ${f.min}`)
  if (f.max !== null) r.push(`max ${f.max}`)
  if (f.pattern) r.push(`mẫu ${f.pattern}`)
  if (f.options.length && f.type === 'select') r.push(`${f.options.length} lựa chọn`)
  return r.join(', ') || '–'
}

function Meter({ label, used, max }: { label: string; used: number; max: number }) {
  const pct = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0
  return (
    <div className="ex-meter">
      <div className="ex-meter__top"><span>{label}</span><span className="mono">{used}/{max}</span></div>
      <div className="ex-meter__bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={used}><span style={{ width: `${pct}%` }} /></div>
    </div>
  )
}

function StateTree({ states, parent, depth }: { states: State[]; parent: string | null; depth: number }) {
  const kids = states.filter(s => s.via.fromStateId === parent)
  if (!kids.length || depth > 6) return null
  return (
    <ul className="ex-tree">
      {kids.map(s => (
        <li key={s.stateId}>
          <span className={`ex-via ex-via--${s.via.kind}`}>{VIA_VI[s.via.kind] ?? s.via.kind}</span>{' '}
          <strong>{s.headings[0]?.text || s.title || s.url}</strong>
          {s.via.label && <span className="ex-muted"> ← "{s.via.label}"</span>}
          <div className="ex-muted mono ex-url">{s.url}</div>
          <StateTree states={states} parent={s.stateId} depth={depth + 1} />
        </li>
      ))}
    </ul>
  )
}

export default function ExploreTab({ defaultUrl, onRunsStarted }: { defaultUrl: string; onRunsStarted: () => void }) {
  const [url, setUrl] = useState(defaultUrl)
  const [budgets, setBudgets] = useState<Budgets>({ maxPages: 10, maxDepth: 2, maxActions: 40, maxSeconds: 60, delayMs: 300 })
  const [exploreId, setExploreId] = useState<string | null>(null)
  const [ex, setEx] = useState<Exploration | null>(null)
  const [progress, setProgress] = useState<Progress[]>([])
  const [error, setError] = useState('')
  const [view, setView] = useState<'list' | 'tree'>('tree')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [allowAi, setAllowAi] = useState(false)
  const [started, setStarted] = useState<RunStart | null>(null)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => setUrl(prev => prev || defaultUrl), [defaultUrl])

  useEffect(() => {
    if (!exploreId) return
    const es = new EventSource(`/api/explore/${exploreId}/stream`)
    es.onmessage = e => {
      try {
        const d = JSON.parse(e.data) as Progress
        if (d.event === 'connected') return
        if (d.event === 'run_complete') {
          es.close()
          fetch(`/api/explore/${exploreId}`)
            .then(r => r.json())
            .then((data: Exploration) => {
              setEx(data)
              setSelected(new Set(data.targets.filter(t => t.suggested).map(t => t.id)))
            })
          return
        }
        setProgress(p => [...p, d])
      } catch {
        /* ignore malformed event */
      }
    }
    es.onerror = () => es.close()
    return () => es.close()
  }, [exploreId])

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight })
  }, [progress])

  const running = exploreId !== null && (!ex || ex.status === 'running')
  const lastUsed = [...progress].reverse().find(p => p.used)?.used
  const map = ex?.siteMap ?? null

  const start = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setEx(null)
    setProgress([])
    setStarted(null)
    const res = await fetch('/api/explore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: url.trim(), budgets }) })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setError(data.error || `HTTP ${res.status}`)
      return
    }
    setBudgets(data.budgets)
    setExploreId(data.exploreId)
  }

  const runSelected = async () => {
    if (!exploreId) return
    const res = await fetch(`/api/explore/${exploreId}/run`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ targetIds: [...selected], ai: allowAi }) })
    const data = await res.json()
    if (!res.ok) {
      setError(data.error || `HTTP ${res.status}`)
      return
    }
    setStarted(data)
    onRunsStarted()
  }

  const skippedByReason = useMemo(() => {
    const m = new Map<string, Skipped[]>()
    for (const s of map?.skipped ?? []) m.set(s.reason, [...(m.get(s.reason) ?? []), s])
    return [...m.entries()]
  }, [map])

  return (
    <div className="main-layout explore-layout">
      <section className="panel" aria-labelledby="ex-start-title">
        <h2 id="ex-start-title" className="panel__label">Khám phá trang</h2>
        <form className="new-run-form" onSubmit={start}>
          <div className="form-group">
            <label htmlFor="ex-url">URL bắt đầu</label>
            <input id="ex-url" className="mono" value={url} onChange={e => setUrl(e.target.value)} disabled={running} required />
          </div>
          <div className="ex-budgets">
            {BUDGET_FIELDS.map(b => (
              <div className="form-group" key={b.key}>
                <label htmlFor={`ex-${b.key}`}>{b.label}</label>
                <input id={`ex-${b.key}`} className="mono" type="number" min={b.min} max={b.max} value={budgets[b.key]} disabled={running}
                  onChange={e => setBudgets(prev => ({ ...prev, [b.key]: Number(e.target.value) }))} />
              </div>
            ))}
          </div>
          <p className="ex-muted">Agent bỏ qua nút nguy hiểm, không gửi form trên trang không thuộc dự án và không gọi AI.</p>
          <button type="submit" className="btn btn--primary btn--block" disabled={running || !url.trim()}>{running ? 'Đang khám phá…' : 'Bắt đầu khám phá'}</button>
          {error && <div className="error-message" role="alert"><strong>Lỗi:</strong> {error}</div>}
        </form>
      </section>

      {!exploreId && (
        <section className="stage stage--card" aria-labelledby="ex-intro-title">
          <h2 id="ex-intro-title" className="ex-intro__title">Agent tự đi qua trang web và lập bản đồ</h2>
          <StageFlow stages={EXPLORE_STAGES} label="Các bước khám phá" />
        </section>
      )}

      {exploreId && (
        <section className="panel" aria-labelledby="ex-progress-title">
          <h2 id="ex-progress-title" className="panel__label">Tiến trình</h2>
          <div className="ex-meters">
            <Meter label="Trang" used={map?.used.pages ?? lastUsed?.pages ?? 0} max={budgets.maxPages} />
            <Meter label="Thao tác" used={map?.used.actions ?? lastUsed?.actions ?? 0} max={budgets.maxActions} />
            <Meter label="Thời gian (giây)" used={Math.round(map?.used.seconds ?? lastUsed?.seconds ?? 0)} max={budgets.maxSeconds} />
          </div>
          <div className="logs-container ex-log" ref={logRef} role="log" aria-live="polite">
            {progress.length === 0 && <div className="log-empty">Đang chờ…</div>}
            {progress.map((p, i) => (
              <div key={i} className="log-line">
                <span className="log-time">[{p.time ? new Date(p.time).toLocaleTimeString('vi-VN') : '?'}]</span>
                <span className={`log-msg level-${p.level || 'info'}`}>{p.msg}</span>
              </div>
            ))}
          </div>
          {ex?.status === 'failed' && <div className="error-message" role="alert">{ex.error}</div>}
        </section>
      )}

      {map && ex && (
        <section className="panel explore-result" aria-labelledby="ex-result-title">
          <h2 id="ex-result-title" className="panel__label">Kết quả khám phá</h2>
          <div className="rd-cards">
            <div className="rd-card"><b>{map.used.pages}</b><span>Trang</span></div>
            <div className="rd-card"><b>{map.used.states}</b><span>Trạng thái ({map.duplicateStates} trùng)</span></div>
            <div className="rd-card"><b>{map.forms.length}</b><span>Form</span></div>
            <div className="rd-card"><b>{map.requests.total}</b><span>Request ({Object.entries(map.requests.byMethod).map(([k, v]) => `${k} ${v}`).join(', ')})</span></div>
            <div className="rd-card rd-card--warn"><b>{map.skipped.length}</b><span>Bỏ qua / chặn ({map.requests.blocked} request chặn)</span></div>
            <div className="rd-card"><b>{map.used.seconds}s</b><span>Thời gian · {STOP_VI[map.stopReason] ?? map.stopReason}</span></div>
            <div className="rd-card"><b>{map.coverage.elementsExercised}/{map.coverage.elementsDiscovered}</b><span>Phần tử đã có test</span></div>
          </div>
          <p className="ex-muted">
            {map.ownSite ? 'Site của dự án: cho phép gửi form.' : 'Mạng chỉ đọc: không gửi form, không request ghi.'} robots.txt: {map.requests.robotsTxt}. {map.version}.
          </p>

          <div className="ex-head">
            <h3 className="panel__sublabel">Trang và trạng thái</h3>
            <div className="command-examples" role="group" aria-label="Kiểu xem">
              <button type="button" className="chip-btn" aria-pressed={view === 'tree'} onClick={() => setView('tree')}>Cây</button>
              <button type="button" className="chip-btn" aria-pressed={view === 'list'} onClick={() => setView('list')}>Danh sách</button>
            </div>
          </div>
          {view === 'tree' ? (
            <StateTree states={map.states} parent={null} depth={0} />
          ) : (
            <div className="table-responsive">
              <table className="data-table rd-table">
                <thead><tr><th>Độ sâu</th><th>Trang / trạng thái</th><th>Đến bằng</th><th>Form</th></tr></thead>
                <tbody>
                  {map.states.map(s => (
                    <tr key={s.stateId}>
                      <td className="mono">{s.depth}</td>
                      <td><strong>{s.headings[0]?.text || s.title}</strong><div className="ex-muted mono ex-url">{s.url}</div></td>
                      <td>{VIA_VI[s.via.kind] ?? s.via.kind}{s.via.label ? ` "${s.via.label}"` : ''}</td>
                      <td className="mono">{s.formIds.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="panel__sublabel">Form tìm thấy</h3>
          {map.forms.length === 0 && <p className="ex-muted">Không có form.</p>}
          {map.forms.map(f => (
            <details key={f.formId} className="ex-form" open>
              <summary>
                <span className={`ex-kind ex-kind--${f.classification.kind}`}>{KIND_VI[f.classification.kind] ?? f.classification.kind}</span>{' '}
                <strong>{f.heading || f.selector}</strong> <span className="ex-muted mono">{f.fields.length} ô</span>
                <div className="ex-muted">{f.classification.evidence.join('; ')}</div>
              </summary>
              <div className="table-responsive">
                <table className="data-table rd-table">
                  <thead><tr><th>Ô</th><th>Kiểu</th><th>Ràng buộc</th></tr></thead>
                  <tbody>
                    {f.fields.map(x => (
                      <tr key={x.selector}><td>{x.label || x.name || x.selector}<div className="ex-muted mono">{x.selector}</div></td><td className="mono">{x.type}</td><td>{constraints(x)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ))}

          <h3 className="panel__sublabel">Bỏ qua và bị chặn</h3>
          {skippedByReason.length === 0 ? <p className="ex-muted">Không có.</p> : (
            <ul className="ex-skipped">
              {skippedByReason.map(([reason, items]) => (
                <li key={reason}>
                  <span className={`rd-outcome ${reason === 'dangerous_control' || reason === 'blocked_by_guard' ? 'rd-outcome--failed' : 'rd-outcome--blocked'}`}>{REASON_VI[reason] ?? reason} ({items.length})</span>
                  <ul>{items.slice(0, 6).map((s, i) => <li key={i}><code>{s.target}</code> <span className="ex-muted">{s.detail}</span></li>)}{items.length > 6 && <li className="ex-muted">… và {items.length - 6} mục khác</li>}</ul>
                </li>
              ))}
            </ul>
          )}

          <h3 className="panel__sublabel">Mục kiểm thử đề xuất</h3>
          <ul className="ex-targets">
            {ex.targets.map(t => {
              const dangerous = t.risks.includes('dangerous')
              return (
                <li key={t.id} className={dangerous ? 'ex-target ex-target--danger' : 'ex-target'}>
                  <label>
                    <input type="checkbox" checked={selected.has(t.id)} disabled={dangerous}
                      onChange={e => setSelected(prev => { const n = new Set(prev); if (e.target.checked) n.add(t.id); else n.delete(t.id); return n })} />
                    <span>
                      <span className={`ex-prio ex-prio--${t.priority}`}>{PRIORITY_VI[t.priority]}</span>{' '}
                      {t.requirement}
                      {t.risks.map(r => <span key={r} className={`ex-risk ex-risk--${r}`}>{RISK_VI[r] ?? r}</span>)}
                      <div className="ex-muted">{t.rationale}</div>
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
          <div className="ex-runbar">
            <label className="ex-ai"><input type="checkbox" checked={allowAi} onChange={e => setAllowAi(e.target.checked)} /> Cho phép AI sinh test khi thư viện không có (mặc định: chỉ thư viện, không gọi AI)</label>
            <button type="button" className="btn btn--primary" disabled={selected.size === 0} onClick={runSelected}>Sinh và chạy test cho mục đã chọn ({selected.size})</button>
          </div>
          {started && (
            <div className="ex-started" role="status">
              <p><strong>Đã bắt đầu {started.runs.length} lượt chạy</strong> (chế độ {started.mode === 'library' ? 'chỉ thư viện' : 'thư viện trước, AI khi cần'}). Xem kết quả ở trang “Lịch sử”.</p>
              <ul>{started.runs.map(r => <li key={r.runId}>{r.objective} <span className="ex-muted mono">{r.runId.slice(0, 8)}</span></li>)}</ul>
              {started.refused.length > 0 && <ul>{started.refused.map(r => <li key={r.targetId} className="error-text">Không chạy: {r.reason}</li>)}</ul>}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
