import { useState, useEffect, useRef } from 'react'
import './App.css'
import LampSwitch from './components/LampSwitch'
import { useTheme } from './theme'

interface Scenario {
  id: string
  name: string
  description: string
}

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

function App() {
  const { theme, toggle: toggleTheme } = useTheme()
  const [scenarios, setScenarios] = useState<Scenario[]>([])
  const [url, setUrl] = useState('file:///d:/NCKH_TestWeb/web-test-agent/demo-site/index.html')
  const [selectedScenarioId, setSelectedScenarioId] = useState('')
  const [status, setStatus] = useState<'idle' | 'running' | 'error'>('idle')
  const [errorMsg, setErrorMsg] = useState('')
  // Derived from the existing /api fetches only (no extra requests)
  const [apiOnline, setApiOnline] = useState<boolean | null>(null)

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
        if (data.scenarios && data.scenarios.length > 0) {
          setScenarios(data.scenarios)
          setSelectedScenarioId(data.scenarios[0].id)
        }
      })
      .catch(err => {
        setApiOnline(false)
        console.error('Failed to load scenarios', err)
      })

    fetchPastRuns()
  }, [])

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

        if (data.event === 'run_complete') {
          // Terminal event, update status and close stream
          setCurrentRun(prev => prev ? { ...prev, status: data.status as any, reportPath: data.reportPath || null } : null)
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
    if (!url || !selectedScenarioId) return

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
        body: JSON.stringify({ url: normalizedUrl, objective: selectedScenarioId })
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
        objective: selectedScenarioId,
        status: 'running',
        startedAt: Date.now(),
        finishedAt: null,
        reportPath: null,
        matchedScenario: selectedScenarioId,
        error: null
      }

      setCurrentRun(newRun)

      // We rely on the SSE stream to populate logs and update status to completed/failed
    } catch (err: any) {
      setStatus('error')
      setErrorMsg(err.message || 'Unknown error occurred')
    }
  }

  const viewRunDetail = (run: RunRecord) => {
    setCurrentRun(run)
    setLogs([])
    // Also fetch the logs from the stream for historical viewing, it will replay buffer and close if complete
  }

  const apiLabel = apiOnline === null ? 'checking' : apiOnline ? 'online' : 'offline'

  return (
    <div className="lab-app">
      <header className="lab-header">
        <div className="lab-header__inner">
          <div className="brand">
            <svg className="brand__mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
              <rect x="1.5" y="1.5" width="29" height="29" rx="6" />
              <path d="M8 21 L13 13 L18 18 L24 9" />
              <circle cx="24" cy="9" r="2.2" />
            </svg>
            <div>
              <h1 className="brand__title">Web Test Agent</h1>
              <p className="brand__subtitle">Smart Lab / AI Testing Dashboard</p>
            </div>
          </div>

          <dl className="status-strip" aria-label="System status">
            <div className="status-strip__item">
              <dt>Dashboard API</dt>
              <dd>
                <span className={`signal signal--${apiLabel}`} aria-hidden="true" />
                {apiLabel}
              </dd>
            </div>
            <div className="status-strip__item">
              <dt>Scenarios</dt>
              <dd className="mono">{scenarios.length}</dd>
            </div>
            <div className="status-strip__item">
              <dt>Runs</dt>
              <dd className="mono">{pastRuns.length}</dd>
            </div>
            <div className="status-strip__item">
              <dt>Active</dt>
              <dd className="mono">{currentRun ? currentRun.status : 'none'}</dd>
            </div>
          </dl>

          <LampSwitch on={theme === 'light'} onToggle={toggleTheme} />
        </div>
      </header>

      <main className="dashboard-container">
        <div className="main-layout">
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

              <div className="form-group">
                <label htmlFor="scenario-select">Scenario</label>
                <select
                  id="scenario-select"
                  value={selectedScenarioId}
                  onChange={(e) => setSelectedScenarioId(e.target.value)}
                  disabled={status === 'running' || scenarios.length === 0}
                >
                  {scenarios.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                className="btn btn--primary btn--block run-btn"
                disabled={status === 'running' || scenarios.length === 0}
              >
                {status === 'running' ? 'Starting...' : 'RUN TEST'}
              </button>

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
                  <dt className="label">Scenario</dt>
                  <dd className="value mono">{currentRun.matchedScenario}</dd>
                </div>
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
                    <th scope="col">Scenario</th>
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
                      <td className="mono">{run.matchedScenario || run.objective}</td>
                      <td><StatusChip status={run.status} /></td>
                      <td>
                        {run.reportPath ? (
                          <a href={`/reports/${run.reportPath.split(/[\\/]/).pop()}`} target="_blank" rel="noreferrer" className="report-link">Report</a>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td>
                        <button className="btn btn--secondary btn--sm" onClick={() => viewRunDetail(run)}>View Logs</button>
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
  )
}

export default App
