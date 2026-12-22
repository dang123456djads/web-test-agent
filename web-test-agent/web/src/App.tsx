import { useState, useEffect, useRef } from 'react'
import './App.css'
import LampSwitch from './components/LampSwitch'
import RunDetails from './components/RunDetails'
import ExploreTab from './components/ExploreTab'
import GeneratePanel from './components/GeneratePanel'
import Overview, { CatCard, useLabStats } from './components/Overview'
import { useTheme } from './theme'

interface Scenario {
  id: string
  name: string
  description: string
}

type PlanMode = 'auto' | 'library' | 'generate'
type RunSource = 'library' | 'generate' | 'heuristic'
/** Test sources that generate tests for review first (src/product-gen), not test commands */
type GenMode = 'heuristic' | 'ai-advanced'
type SourceMode = PlanMode | GenMode

const isGenMode = (m: SourceMode): m is GenMode => m === 'heuristic' || m === 'ai-advanced'

/** Where the tests come from: library first, library only, always AI, or generated for review */
const MODE_OPTIONS: { value: SourceMode; label: string }[] = [
  { value: 'auto', label: 'Tự động' },
  { value: 'library', label: 'Chỉ thư viện' },
  { value: 'generate', label: 'AI sinh test' },
  { value: 'heuristic', label: 'Tự sinh (heuristic, không cần AI)' },
  { value: 'ai-advanced', label: 'AI sinh nâng cao' },
]

interface TestPlanPreview {
  source: RunSource
  mode: PlanMode
  reason: string
  partial: boolean
  uncoveredTerms: string[]
  topics: string[]
  variants: string[]
  llmAvailable: boolean
  /** Who answers LLM calls: Gemini, or a Claude session in demo mode */
  llmName?: string
  originAllowed: boolean
  originMessage: string | null
  tests: { id: string; name: string }[]
}

/** One-click example commands (VI); the server also understands English */
const COMMAND_EXAMPLES = [
  'Kiểm thử trang Login',
  'Đăng nhập sai',
  'Đăng xuất',
  'Counter',
  'Vai trò',
  'Điều hướng',
  'Toàn bộ',
]

interface RunRecord {
  id: string
  url: string
  objective: string
  status: 'running' | 'completed' | 'failed'
  startedAt: number
  finishedAt: number | null
  reportPath: string | null
  matchedScenario: string | null
  error?: string | null
  mode?: PlanMode
  source?: RunSource | null
  partial?: boolean
  uncoveredTerms?: string[]
}

interface LogMessage {
  time?: string
  level?: string
  module?: string
  event?: string
  msg?: string
  status?: string
  reportPath?: string | null
}

type StatusTone = 'pass' | 'fail' | 'running' | 'unknown'

function toneOf(status: string): StatusTone {
  if (status === 'completed') return 'pass'
  if (status === 'failed') return 'fail'
  if (status === 'running') return 'running'
  return 'unknown'
}

function StatusChip({ status }: { status: string }) {
  return (
    <span className={`status-chip status-chip--${toneOf(status)}`}>
      <span className="status-chip__dot" aria-hidden="true" />
      {status.toUpperCase()}
    </span>
  )
}

function SourceBadge({ source }: { source?: RunSource | null }) {
  if (!source) return null
  return (
    <span className={`source-badge source-badge--${source}`}>
      {source === 'library' ? 'Library' : source === 'heuristic' ? 'Tự sinh (không AI)' : 'AI-generated'}
    </span>
  )
}

function PartialWarning({ terms }: { terms?: string[] }) {
  if (!terms || terms.length === 0) return null
  return (
    <p className="partial-warning" role="note">
      Chạy một phần: chưa có test cho <strong>{terms.join(', ')}</strong>, phần này không được kiểm thử.
    </p>
  )
}

function App() {
  const { theme, toggle: toggleTheme } = useTheme()
  const [scenarios, setScenarios] = useState<Scenario[]>([])
  // Filled with this checkout's demo site by /api/scenarios (no machine-specific path here)
  const [url, setUrl] = useState('')
  const [command, setCommand] = useState('Kiểm thử trang Login')
  const [mode, setMode] = useState<SourceMode>('auto')
  const [plan, setPlan] = useState<TestPlanPreview | null>(null)
  const [status, setStatus] = useState<'idle' | 'running' | 'error'>('idle')
  const [errorMsg, setErrorMsg] = useState('')
  // Derived from the existing /api fetches only (no extra requests)
  const [apiOnline, setApiOnline] = useState<boolean | null>(null)
  type Tab = 'overview' | 'run' | 'explore'
  const tabFromHash = (): Tab => {
    try {
      const h = window.location.hash.replace('#', '')
      return h === 'overview' || h === 'explore' ? h : 'run'
    } catch {
      return 'run'
    }
  }
  const [tab, setTabState] = useState<Tab>(tabFromHash)
  const setTab = (t: Tab) => {
    setTabState(t)
    try {
      window.history.replaceState(null, '', t === 'run' ? window.location.pathname + window.location.search : `#${t}`)
    } catch {
      /* history unavailable: the tab still switches */
    }
  }
  const [demoSiteUrl, setDemoSiteUrl] = useState('')

  // Current Run state
  const [currentRun, setCurrentRun] = useState<RunRecord | null>(null)
  const [logs, setLogs] = useState<LogMessage[]>([])

  // Past Runs
  const [pastRuns, setPastRuns] = useState<RunRecord[]>([])

  const logsEndRef = useRef<HTMLDivElement>(null)

  // Fetch scenarios and past runs on mount
  useEffect(() => {
    fetch('/api/scenarios')
      .then(res => res.json())
      .then(data => {
        setApiOnline(true)
        if (data.scenarios) {
          setScenarios(data.scenarios)
        }
        if (typeof data.demoSiteUrl === 'string') {
          setUrl(prev => prev || data.demoSiteUrl)
          setDemoSiteUrl(data.demoSiteUrl)
        }
      })
      .catch(err => {
        setApiOnline(false)
        console.error('Failed to load scenarios', err)
      })

    fetchPastRuns()
  }, [])

  // Preview which tests the command will run (debounced; no browser, no LLM)
  useEffect(() => {
    if (!command.trim() || !url.trim() || isGenMode(mode)) {
      setPlan(null)
      return
    }
    const controller = new AbortController()
    const timer = setTimeout(() => {
      fetch('/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim(), command, mode }),
        signal: controller.signal,
      })
        .then(res => (res.ok ? res.json() : null))
        .then(data => setPlan(data))
        .catch(() => {})
    }, 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [command, url, mode])

  // Auto-scroll logs
  useEffect(() => {
    if (logsEndRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: 'smooth' })
    }
  }, [logs])

  // Manage SSE connection for the current run
  useEffect(() => {
    if (!currentRun || (currentRun.status !== 'running' && status !== 'running')) return

    const eventSource = new EventSource(`/api/runs/${currentRun.id}/stream`)

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as LogMessage

        if (data.event === 'connected') {
          return // Just connection ack
        }

        if (data.event === 'scenario_matched') {
          refreshCurrentRun(currentRun.id) // tests planned: source / partial are known now
        }

        if (data.event === 'run_complete') {
          // Terminal event, update status and close stream
          setCurrentRun(prev => prev ? { ...prev, status: data.status as any, reportPath: data.reportPath || null } : null)
          refreshCurrentRun(currentRun.id)
          setStatus('idle')
          fetchPastRuns()
          eventSource.close()

          setLogs(prev => [...prev, {
            time: data.time || new Date().toISOString(),
            msg: `Run finished with status: ${data.status}`
          }])
          return
        }

        setLogs(prev => [...prev, data])
      } catch (e) {
        console.error('Failed to parse SSE data', e)
      }
    }

    eventSource.onerror = () => {
      console.error('EventSource connection lost')
      eventSource.close()
    }

    return () => {
      eventSource.close()
    }
  }, [currentRun?.id])

  const refreshCurrentRun = (id: string) => {
    fetch(`/api/runs/${id}`)
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (data) setCurrentRun(prev => (prev && prev.id === id ? { ...prev, ...data } : prev))
      })
      .catch(() => {})
  }

  const fetchPastRuns = () => {
    fetch('/api/runs')
      .then(res => res.json())
      .then(data => {
        setApiOnline(true)
        if (data.runs) {
          setPastRuns(data.runs)
        }
      })
      .catch(err => {
        setApiOnline(false)
        console.error('Failed to load past runs', err)
      })
  }

  const handleRunTest = async (e: React.FormEvent) => {
    e.preventDefault()
    const objective = command.trim()
    if (!url || !objective || isGenMode(mode)) return

    let normalizedUrl = url.trim();
    if (!normalizedUrl.startsWith('http://') && !normalizedUrl.startsWith('https://') && !normalizedUrl.startsWith('file://')) {
      normalizedUrl = 'https://' + normalizedUrl;
      setUrl(normalizedUrl);
    }

    setStatus('running')
    setErrorMsg('')
    setLogs([])

    try {
      const res = await fetch('/api/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: normalizedUrl, objective, mode })
      })

      if (!res.ok) {
        const errData = await res.json()
        throw new Error(errData.error || `HTTP error ${res.status}`)
      }

      const data = await res.json()

      // Initialize the current run object optimistically
      const newRun: RunRecord = {
        id: data.runId,
        url: normalizedUrl,
        objective,
        status: 'running',
        startedAt: Date.now(),
        finishedAt: null,
        reportPath: null,
        matchedScenario: plan?.tests.map(t => t.id).join(', ') || null,
        error: null,
        mode: mode as PlanMode,
        source: null,
        partial: false,
        uncoveredTerms: []
      }

      setCurrentRun(newRun)

      // We rely on the SSE stream to populate logs and update status to completed/failed
    } catch (err: any) {
      setStatus('error')
      setErrorMsg(err.message || 'Unknown error occurred')
    }
  }

  /** "Lưu & chạy" of generated tests started a run: follow it like any other */
  const handleGeneratedRun = (runId: string, objective: string) => {
    setStatus('running')
    setLogs([])
    setCurrentRun({
      id: runId,
      url: url.trim(),
      objective,
      status: 'running',
      startedAt: Date.now(),
      finishedAt: null,
      reportPath: null,
      matchedScenario: null,
      error: null,
      mode: mode === 'heuristic' ? 'library' : 'generate',
      source: mode === 'heuristic' ? 'heuristic' : 'generate',
      partial: false,
      uncoveredTerms: [],
    })
    fetchPastRuns()
  }

  const labStats = useLabStats(pastRuns)
  const openRunFromOverview = (id: string) => {
    const run = pastRuns.find((r) => r.id === id)
    if (!run) return
    setTab('run')
    viewRunDetail(run)
  }

  const viewRunDetail = (run: RunRecord) => {
    setCurrentRun(run)
    setLogs([])
    // Also fetch the logs from the stream for historical viewing, it will replay buffer and close if complete
  }

  const apiLabel = apiOnline === null ? 'checking' : apiOnline ? 'online' : 'offline'
  const hour = new Date().getHours()
  const greeting = hour < 11 ? 'Chào buổi sáng' : hour < 13 ? 'Chào buổi trưa' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'
  const statusText = apiOnline === null ? 'Đang kiểm tra kết nối…' : apiOnline ? 'Hệ thống sẵn sàng' : 'Mất kết nối tới API'

  return (
    <div className="lab-app">
      <header className="lab-header">
        <div className="lab-header__glow" aria-hidden="true" />
        <div className="lab-header__inner">
          <div className="brand">
            <svg className="brand__mark" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
              <line x1="32" y1="19" x2="32" y2="10" className="robot__stroke" />
              <circle cx="32" cy="8" r="4.5" className="robot__bulb" />
              <rect x="6" y="31" width="6" height="14" rx="3" className="robot__ear" />
              <rect x="52" y="31" width="6" height="14" rx="3" className="robot__ear" />
              <rect x="11" y="19" width="42" height="35" rx="12" className="robot__head" />
              <rect x="16" y="26" width="32" height="21" rx="8" className="robot__face" />
              <circle cx="25" cy="36" r="3.4" className="robot__eye" />
              <circle cx="39" cy="36" r="3.4" className="robot__eye" />
              <path d="M27 42 q5 3.5 10 0" className="robot__mouth" />
            </svg>
            <div>
              <p className="brand__title">Web Test Agent</p>
              <p className="brand__subtitle">Phòng lab kiểm thử E2E</p>
            </div>
          </div>

          <div className="neon-sign">
            <svg className="neon-sign__icon" viewBox="0 0 28 28" aria-hidden="true" focusable="false">
              <path d="M10 3h8 M12 3v8L5 23a2 2 0 001.8 3h14.4a2 2 0 001.8-3L16 11V3 M8.5 19h11" />
            </svg>
            <span className="neon-sign__bar" aria-hidden="true" />
            <div>
              <p className="neon-sign__text">Research Lab</p>
              <p className="neon-sign__sub">Kiểm thử ứng dụng web</p>
            </div>
          </div>

          <LampSwitch on={theme === 'light'} onToggle={toggleTheme} />
        </div>
      </header>

      <div className="lab-greeting">
        <div className="lab-greeting__text">
          <h1 className="lab-greeting__title">{greeting}</h1>
          <p className="lab-greeting__sub">
            {scenarios.length} kịch bản trong thư viện · {pastRuns.length} lượt chạy đã ghi
          </p>
        </div>
        <div className="lab-greeting__actions">
          <span className={`status-pill status-pill--${apiLabel}`} role="status">
            <span className={`signal signal--${apiLabel}`} aria-hidden="true" />
            {statusText}
          </span>
          <button type="button" className="btn btn--primary" onClick={() => setTab('run')}>Chạy kiểm thử mới</button>
          <button type="button" className="btn btn--secondary" onClick={() => setTab('explore')}>Khám phá trang web</button>
        </div>
      </div>

      <div className="lab-body">
        <aside className="lab-sidebar">
          <nav aria-label="Điều hướng chính">
            <div className="side-nav" role="tablist" aria-label="Chức năng" aria-orientation="vertical">
              <button type="button" role="tab" id="tab-overview" className="side-nav__item" aria-selected={tab === 'overview'} aria-controls="panel-overview" onClick={() => setTab('overview')}>
                <svg className="side-nav__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z" /></svg>
                Tổng quan
              </button>
              <button type="button" role="tab" id="tab-run" className="side-nav__item" aria-selected={tab === 'run'} aria-controls="panel-run" onClick={() => setTab('run')}>
                <svg className="side-nav__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 5l12 7-12 7z" /></svg>
                Kiểm thử
              </button>
              <button type="button" role="tab" id="tab-explore" className="side-nav__item" aria-selected={tab === 'explore'} aria-controls="panel-explore" onClick={() => setTab('explore')}>
                <svg className="side-nav__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3a9 9 0 100 18 9 9 0 000-18z M15.5 8.5l-2 5-5 2 2-5z" /></svg>
                Khám phá
              </button>
            </div>
          </nav>
          <CatCard stats={labStats} runCount={pastRuns.length} />
        </aside>

      <main className="dashboard-container lab-content">
        {tab === 'overview' && (
          <div role="tabpanel" id="panel-overview" aria-labelledby="tab-overview">
            <Overview runs={pastRuns} stats={labStats} onOpenRun={openRunFromOverview} />
          </div>
        )}
        {tab === 'explore' && (
          <div role="tabpanel" id="panel-explore" aria-labelledby="tab-explore">
            <ExploreTab defaultUrl={demoSiteUrl} onRunsStarted={fetchPastRuns} />
          </div>
        )}
        <div className="main-layout" role="tabpanel" id="panel-run" aria-labelledby="tab-run" hidden={tab !== 'run'}>
          <section className="panel new-run-panel" aria-labelledby="new-run-title">
            <h2 id="new-run-title" className="panel__label">
              <span className="panel__index">01</span>New Test Run
            </h2>
            <form onSubmit={handleRunTest} className="new-run-form">
              <div className="form-group">
                <label htmlFor="url-input">URL</label>
                <input
                  id="url-input"
                  className="mono"
                  type="text"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  disabled={status === 'running'}
                  required
                />
              </div>

              {/* The generation modes explore the page and design cases from its forms: they never read the command */}
              {isGenMode(mode) ? (
                <p className="form-note" id="command-hidden-note">
                  Chế độ này tự khám phá trang và sinh test từ các form tìm thấy, nên không cần lệnh kiểm thử.
                </p>
              ) : (
              <div className="form-group">
                <label htmlFor="command-input">Test command</label>
                <textarea
                  id="command-input"
                  className="command-input"
                  rows={2}
                  value={command}
                  placeholder="VD: Kiểm thử trang Login, đăng nhập sai mật khẩu, đăng xuất…"
                  onChange={(e) => setCommand(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      e.currentTarget.form?.requestSubmit()
                    }
                  }}
                  disabled={status === 'running'}
                  aria-describedby="command-plan"
                  required
                />
                <div className="command-examples" role="group" aria-label="Example commands">
                  {COMMAND_EXAMPLES.map(example => (
                    <button
                      key={example}
                      type="button"
                      className="chip-btn"
                      aria-pressed={command === example}
                      onClick={() => setCommand(example)}
                      disabled={status === 'running'}
                    >
                      {example}
                    </button>
                  ))}
                </div>
              </div>
              )}

              <div className="form-group">
                <span className="form-label" id="mode-label">Test source</span>
                <div className="command-examples" role="group" aria-labelledby="mode-label">
                  {MODE_OPTIONS.map(option => (
                    <button
                      key={option.value}
                      type="button"
                      className="chip-btn"
                      aria-pressed={mode === option.value}
                      onClick={() => setMode(option.value)}
                      disabled={status === 'running'}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              {isGenMode(mode) ? (
                <GeneratePanel url={url} mode={mode === 'heuristic' ? 'heuristic' : 'ai'} onRunStarted={handleGeneratedRun} />
              ) : (
                <>
                  <div id="command-plan" className="plan-preview" aria-live="polite">
                    {!plan && <span className="plan-preview__muted">Nhập lệnh để xem các test sẽ chạy.</span>}
                    {plan && !plan.originAllowed && (
                      <p className="plan-preview__title plan-preview__title--warn" role="alert">{plan.originMessage}</p>
                    )}
                    {plan?.originAllowed && plan.source === 'library' && plan.tests.length > 0 && (
                      <>
                        <p className="plan-preview__title">
                          Sẽ chạy <strong>{plan.tests.length}</strong> test có sẵn
                        </p>
                        <ul className="plan-preview__list">
                          {plan.tests.map(t => (
                            <li key={t.id}>{t.name}</li>
                          ))}
                        </ul>
                        {plan.partial && <PartialWarning terms={plan.uncoveredTerms} />}
                      </>
                    )}
                    {plan?.originAllowed && plan.source === 'library' && plan.tests.length === 0 && (
                      <p className="plan-preview__title plan-preview__title--warn">
                        Không có test sẵn khớp lệnh. Chế độ "Chỉ thư viện" không gọi AI nên sẽ không có test nào để chạy.
                      </p>
                    )}
                    {plan?.originAllowed && plan.source === 'generate' && (
                      <p className={`plan-preview__title${plan.llmAvailable ? '' : ' plan-preview__title--warn'}`}>
                        {!plan.llmAvailable
                          ? 'Cần AI để sinh test nhưng chưa cấu hình LLM. Thử: đăng nhập, đăng xuất, counter, vai trò, điều hướng, toàn bộ.'
                          : plan.mode === 'generate'
                            ? `Chế độ AI: ${plan.llmName ?? 'Gemini'} sẽ sinh test cho trang này, không dùng thư viện test có sẵn.`
                            : `Không có test sẵn khớp lệnh: AI (${plan.llmName ?? 'Gemini'}) sẽ tự sinh test cho trang này.`}
                      </p>
                    )}
                  </div>

                  <button
                    type="submit"
                    className="btn btn--primary btn--block run-btn"
                    disabled={status === 'running' || !command.trim()}
                  >
                    {status === 'running' ? 'Starting...' : 'RUN TEST'}
                  </button>
                </>
              )}

              {status === 'error' && (
                <div className="error-message" role="alert">
                  <strong>Error:</strong> {errorMsg}
                </div>
              )}
            </form>
          </section>

          {currentRun && (
            <section className="panel current-run-panel" aria-labelledby="current-run-title">
              <h2 id="current-run-title" className="panel__label">
                <span className="panel__index">02</span>Current Run
              </h2>
              <dl className="run-status-info">
                <div className="status-row">
                  <dt className="label">Run ID</dt>
                  <dd className="value mono">{currentRun.id}</dd>
                </div>
                <div className="status-row">
                  <dt className="label">Status</dt>
                  <dd className="value"><StatusChip status={currentRun.status} /></dd>
                </div>
                <div className="status-row">
                  <dt className="label">Command</dt>
                  <dd className="value">{currentRun.objective}</dd>
                </div>
                <div className="status-row">
                  <dt className="label">Source</dt>
                  <dd className="value">
                    {currentRun.source ? <SourceBadge source={currentRun.source} /> : <span className="plan-preview__muted">đang lập kế hoạch…</span>}
                    {currentRun.mode && <span className="mode-note mono">mode: {currentRun.mode}</span>}
                  </dd>
                </div>
                <div className="status-row">
                  <dt className="label">Tests</dt>
                  <dd className="value mono">{currentRun.matchedScenario || '–'}</dd>
                </div>
                {currentRun.partial && (
                  <div className="status-row">
                    <dt className="label">Coverage</dt>
                    <dd className="value"><PartialWarning terms={currentRun.uncoveredTerms} /></dd>
                  </div>
                )}
                {currentRun.error && (
                  <div className="status-row">
                    <dt className="label">Error</dt>
                    <dd className="value error-text">{currentRun.error}</dd>
                  </div>
                )}
                {currentRun.reportPath && (
                  <div className="status-row">
                    <dt className="label">Report</dt>
                    <dd className="value">
                      <a href={`/reports/${currentRun.reportPath.split(/[\\/]/).pop()}`} target="_blank" rel="noreferrer" className="report-link">
                        View HTML Report
                      </a>
                    </dd>
                  </div>
                )}
              </dl>

              <RunDetails runId={currentRun.id} finished={currentRun.status !== 'running'} />

              <h3 className="panel__sublabel">Live Logs</h3>
              <div className="logs-container" role="log" aria-live="polite">
                {logs.length === 0 && <div className="log-empty">Waiting for logs...</div>}
                {logs.map((log, i) => (
                  <div key={i} className="log-line">
                    <span className="log-time">[{log.time ? new Date(log.time).toLocaleTimeString() : '?'}]</span>
                    {log.module && <span className="log-module">[{log.module}]</span>}
                    <span className={`log-msg level-${log.level || 'info'}`}>{log.msg}</span>
                  </div>
                ))}
                <div ref={logsEndRef} />
              </div>
            </section>
          )}

          <section className="panel past-runs-panel" aria-labelledby="past-runs-title">
            <h2 id="past-runs-title" className="panel__label">
              <span className="panel__index">{currentRun ? '03' : '02'}</span>Past Runs
            </h2>
            <div className="table-responsive">
              <table className="data-table past-runs-table">
                <thead>
                  <tr>
                    <th scope="col">Time</th>
                    <th scope="col">Command</th>
                    <th scope="col">Status</th>
                    <th scope="col">Report</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {pastRuns.length === 0 && (
                    <tr>
                      <td colSpan={5} className="text-center">No runs recorded yet.</td>
                    </tr>
                  )}
                  {pastRuns.map(run => (
                    <tr key={run.id} className={currentRun?.id === run.id ? 'active-row' : ''}>
                      <td className="mono nowrap">{new Date(run.startedAt).toLocaleString()}</td>
                      <td title={run.matchedScenario ?? undefined}>
                        {run.objective} <SourceBadge source={run.source} />
                        {run.partial && <span className="source-badge source-badge--partial">partial</span>}
                      </td>
                      <td><StatusChip status={run.status} /></td>
                      <td>
                        {run.reportPath ? (
                          <a href={`/reports/${run.reportPath.split(/[\\/]/).pop()}`} target="_blank" rel="noreferrer" className="report-link">Report</a>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td>
                        <button className="btn btn--secondary btn--sm" onClick={() => viewRunDetail(run)}>Xem chi tiết</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>
      </div>
    </div>
  )
}

export default App
