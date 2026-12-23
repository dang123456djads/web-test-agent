import { useCallback, useEffect, useRef, useState } from 'react'
import './App.css'
import { type RunRecord, useLabStats } from './api'
import ExploreTab from './components/ExploreTab'
import History from './components/History'
import Home from './components/Home'
import Results, { type Rq } from './components/Results'
import RunPage from './components/RunPage'
import { usePresentation, useTheme } from './theme'

const TABS = [
  { key: 'home', label: 'Giới thiệu' },
  { key: 'results', label: 'Kết quả' },
  { key: 'run', label: 'Kiểm thử' },
  { key: 'explore', label: 'Khám phá' },
  { key: 'history', label: 'Lịch sử' },
] as const
type Tab = (typeof TABS)[number]['key']

/** #results/2 opens the results of RQ2; no hash opens the introduction */
function readHash(): { tab: Tab; rq: Rq } {
  const [name, sub] = window.location.hash.replace('#', '').split('/')
  const tab = TABS.find((t) => t.key === name)?.key ?? 'home'
  return { tab, rq: sub === '2' ? 2 : sub === '3' ? 3 : 1 }
}

export default function App() {
  const { theme, toggle: toggleTheme } = useTheme()
  const { presenting, toggle: togglePresent } = usePresentation()
  const [{ tab, rq }, setView] = useState(readHash)
  const [apiOnline, setApiOnline] = useState<boolean | null>(null)
  const [demoSiteUrl, setDemoSiteUrl] = useState('')
  const [pastRuns, setPastRuns] = useState<RunRecord[]>([])
  const [opened, setOpened] = useState<{ run: RunRecord; n: number } | null>(null)
  const tabsRef = useRef<HTMLDivElement>(null)

  const go = useCallback((next: Tab, nextRq: Rq = 1) => {
    setView({ tab: next, rq: nextRq })
    const hash = next === 'home' ? '' : next === 'results' ? `#results/${nextRq}` : `#${next}`
    window.history.pushState(null, '', window.location.pathname + window.location.search + hash)
    window.scrollTo({ top: 0 })
  }, [])

  useEffect(() => {
    const onHash = () => setView(readHash())
    window.addEventListener('popstate', onHash)
    window.addEventListener('hashchange', onHash)
    return () => {
      window.removeEventListener('popstate', onHash)
      window.removeEventListener('hashchange', onHash)
    }
  }, [])

  const fetchRuns = useCallback(() => {
    fetch('/api/runs')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data) => {
        setApiOnline(true)
        setPastRuns(data.runs ?? [])
      })
      .catch(() => setApiOnline(false))
  }, [])

  // The API may start after the page: keep trying until it answers once
  useEffect(() => {
    if (demoSiteUrl) return
    const load = () =>
      fetch('/api/scenarios')
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
        .then((data) => {
          setDemoSiteUrl(data.demoSiteUrl)
          fetchRuns()
        })
        .catch(() => setApiOnline(false))
    load()
    const timer = setInterval(load, 4000)
    return () => clearInterval(timer)
  }, [demoSiteUrl, fetchRuns])

  // Presenting: 1–5 switch pages
  useEffect(() => {
    if (!presenting) return
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || (e.target as HTMLElement).closest('input, textarea, select')) return
      const next = TABS[Number(e.key) - 1]
      if (next) go(next.key)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [presenting, go])

  const stats = useLabStats(pastRuns, tab === 'history')
  const signal = apiOnline === null ? 'checking' : apiOnline ? 'online' : 'offline'
  const signalText = apiOnline === null ? 'Đang kết nối' : apiOnline ? 'Sẵn sàng chạy' : 'Máy chủ chưa chạy'

  const onTabKey = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    const i = (TABS.findIndex((t) => t.key === tab) + step + TABS.length) % TABS.length
    go(TABS[i].key)
    ;(tabsRef.current?.children[i] as HTMLElement | undefined)?.focus()
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar__inner">
          <p className="brand">
            <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><rect width="32" height="32" rx="7" /><path d="M8 16.5l5.5 5.5L24.5 10.5" /></svg>
            Web Test Agent
          </p>
          <div className="tabs" role="tablist" aria-label="Các trang" ref={tabsRef} onKeyDown={onTabKey}>
            {TABS.map((t) => (
              <button key={t.key} type="button" role="tab" id={`tab-${t.key}`} className="tabs__tab" aria-selected={tab === t.key} aria-controls={`panel-${t.key}`} tabIndex={tab === t.key ? 0 : -1} onClick={() => go(t.key)}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="topbar__tools">
            <span className="api-state" role="status">
              <span className={`signal signal--${signal}`} aria-hidden="true" />
              {signalText}
            </span>
            <button type="button" className="btn btn--quiet" onClick={toggleTheme}>{theme === 'dark' ? 'Nền sáng' : 'Nền tối'}</button>
            <button type="button" className="btn btn--secondary btn--sm" aria-pressed={presenting} onClick={togglePresent}>{presenting ? 'Thoát trình chiếu' : 'Trình chiếu'}</button>
          </div>
        </div>
      </header>

      <main>
        {tab === 'home' && (
          <div role="tabpanel" id="panel-home" aria-labelledby="tab-home">
            <Home onRun={() => go('run')} onResults={(n) => go('results', n)} />
          </div>
        )}
        {tab === 'results' && (
          <div role="tabpanel" id="panel-results" aria-labelledby="tab-results">
            <Results rq={rq} onRq={(n) => go('results', n)} />
          </div>
        )}
        {/* Kept mounted: a run goes on while another page is open */}
        <RunPage hidden={tab !== 'run'} demoSiteUrl={demoSiteUrl} opened={opened} onRunsChanged={fetchRuns} />
        {tab === 'explore' && (
          <div className="page" role="tabpanel" id="panel-explore" aria-labelledby="tab-explore">
            <ExploreTab defaultUrl={demoSiteUrl} onRunsStarted={fetchRuns} />
          </div>
        )}
        {tab === 'history' && (
          <div role="tabpanel" id="panel-history" aria-labelledby="tab-history">
            <History
              runs={pastRuns}
              stats={stats}
              onOpen={(run) => {
                setOpened((prev) => ({ run, n: (prev?.n ?? 0) + 1 }))
                go('run')
              }}
            />
          </div>
        )}
      </main>
    </div>
  )
}
