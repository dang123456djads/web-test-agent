import { useEffect, useMemo, useRef, useState } from 'react'
import { type PlanMode, type RunRecord, type RunSource, reportHref, when } from '../api'
import { PartialWarning, SourceBadge, StatusChip } from './Badges'
import GeneratePanel from './GeneratePanel'
import RunDetails from './RunDetails'
import StageFlow from './StageFlow'
import { type LogMessage, readProgress } from './run-progress'
import './RunPage.css'

// "Kiểm thử": the command form on the left; on the right the run as it happens
// (pipeline stages, tests), then its detailed report.

/** Test sources that generate tests for review first (src/product-gen), not test commands */
type GenMode = 'heuristic' | 'ai-advanced'
type SourceMode = PlanMode | GenMode
const isGenMode = (m: SourceMode): m is GenMode => m === 'heuristic' || m === 'ai-advanced'

const MODE_OPTIONS: { value: SourceMode; label: string; hint: string }[] = [
  { value: 'auto', label: 'Tự động', hint: 'Dùng kịch bản có sẵn nếu khớp lệnh, không có thì nhờ AI viết.' },
  { value: 'library', label: 'Chỉ thư viện', hint: 'Chỉ chạy kịch bản có sẵn, không gọi AI.' },
  { value: 'generate', label: 'AI sinh test', hint: 'AI viết kịch bản mới từ lệnh của bạn. Nên ghi cả kết quả mong đợi, ví dụ: bấm + một lần thì bộ đếm hiện 1. Kịch bản dùng kết quả do AI tự đoán sẽ bị loại.' },
  { value: 'heuristic', label: 'Sinh bằng luật', hint: 'Sinh kịch bản từ các form trên trang bằng luật, không cần AI. Bạn duyệt trước khi chạy.' },
  { value: 'ai-advanced', label: 'AI sinh nâng cao', hint: 'AI bổ sung ca kiểm thử cho phần tự sinh. Bạn duyệt trước khi chạy.' },
]

/** AIs that can answer (GET /api/llm); in demo mode one Claude session answers for both */
type LlmId = 'gemini' | 'claude'
interface LlmInfo {
  demo: boolean
  options: { id: LlmId; name: string; model: string | null; available: boolean }[]
}
const LLM_KEY = 'llm-choice'
const LLM_NOTE: Record<LlmId, { ready: string; missing: string }> = {
  gemini: { ready: 'Dùng khoá GEMINI_API_KEY trên máy chủ.', missing: 'Gemini: chưa có khoá GEMINI_API_KEY.' },
  claude: { ready: 'Dùng tài khoản Claude Code đã đăng nhập trên máy này. Mỗi lần gọi mất khoảng nửa phút và trừ vào hạn mức gói của bạn.', missing: 'Claude: máy này chưa cài Claude Code.' },
}

/** One-click example commands (VI); the server also understands English */
const COMMAND_EXAMPLES = ['Kiểm thử trang Login', 'Đăng nhập sai', 'Đăng xuất', 'Counter', 'Vai trò', 'Điều hướng', 'Toàn bộ']

/** Versions of the project's demo site, chosen by its URL switches (demo-site/index.html) */
const DEMO_VERSIONS = [
  { query: '', label: 'Bản gốc', hint: 'Trang mẫu chạy đúng.' },
  { query: '?defect=password_not_checked', label: 'Có lỗi: không kiểm tra mật khẩu', hint: 'Lỗi cài sẵn: sai mật khẩu vẫn đăng nhập được.' },
  { query: '?defect=counter_increment_by_two', label: 'Có lỗi: bộ đếm cộng 2', hint: 'Lỗi cài sẵn: bấm + một lần thì bộ đếm tăng 2.' },
  { query: '?mutation=btn_id_renamed', label: 'Giao diện đổi: nút Đăng nhập', hint: 'Trang vẫn đúng, nhưng mã (id) của nút Đăng nhập đã đổi. Agent chờ nút cũ khoảng 15 giây rồi tìm lại.' },
]

interface TestPlanPreview {
  source: RunSource
  mode: PlanMode
  partial: boolean
  uncoveredTerms: string[]
  llmAvailable: boolean
  /** Who answers LLM calls: the chosen AI, or a Claude session in demo mode */
  llmName?: string
  originAllowed: boolean
  originMessage: string | null
  tests: { id: string; name: string }[]
}

const TEST_VI = { running: 'đang chạy', passed: 'đạt', failed: 'lỗi', unknown: 'không rõ' }

function PlanPreview({ plan }: { plan: TestPlanPreview | null }) {
  if (!plan) return <span className="plan-preview__muted">Nhập lệnh để xem các kịch bản sẽ chạy.</span>
  if (!plan.originAllowed) return <p className="plan-preview__title plan-preview__title--warn" role="alert">{plan.originMessage}</p>
  if (plan.source === 'library' && plan.tests.length > 0)
    return (
      <>
        <p className="plan-preview__title">Sẽ chạy <strong>{plan.tests.length}</strong> kịch bản có sẵn</p>
        <ul className="plan-preview__list">
          {plan.tests.map((t) => <li key={t.id}>{t.name}</li>)}
        </ul>
        {plan.partial && <PartialWarning terms={plan.uncoveredTerms} />}
      </>
    )
  if (plan.source === 'library') return <p className="plan-preview__title plan-preview__title--warn">Không có kịch bản sẵn nào khớp lệnh. Đổi lệnh, hoặc chọn nguồn “Tự động” để nhờ AI viết.</p>
  return (
    <p className={`plan-preview__title${plan.llmAvailable ? '' : ' plan-preview__title--warn'}`}>
      {!plan.llmAvailable
        ? 'Lệnh này cần AI nhưng chưa cấu hình AI. Thử: đăng nhập, đăng xuất, counter, vai trò, điều hướng, toàn bộ.'
        : `${plan.mode === 'generate' ? 'AI' : 'Không có kịch bản sẵn khớp lệnh: AI'} (${plan.llmName ?? 'chưa rõ'}) sẽ viết kịch bản cho trang này.`}
    </p>
  )
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [])
  return <span className="mono">{Math.max(0, Math.round((now - since) / 1000))} giây</span>
}

interface Props {
  hidden: boolean
  demoSiteUrl: string
  /** a past run chosen on another page; `n` changes on every request, so the same run can be reopened */
  opened: { run: RunRecord; n: number } | null
  onRunsChanged: () => void
}

export default function RunPage({ hidden, demoSiteUrl, opened, onRunsChanged }: Props) {
  // Filled with this checkout's demo site once the API answers (no machine-specific path here)
  const [url, setUrl] = useState('')
  const [command, setCommand] = useState('Kiểm thử trang Login')
  const [mode, setMode] = useState<SourceMode>('auto')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [llmInfo, setLlmInfo] = useState<LlmInfo | null>(null)
  const [llmChoice, setLlmChoice] = useState<LlmId | null>(() => localStorage.getItem(LLM_KEY) as LlmId | null)
  const [plan, setPlan] = useState<TestPlanPreview | null>(null)
  const [status, setStatus] = useState<'idle' | 'running' | 'error'>('idle')
  const [errorMsg, setErrorMsg] = useState('')
  const [currentRun, setCurrentRun] = useState<RunRecord | null>(null)
  const [logs, setLogs] = useState<LogMessage[]>([])
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => setUrl((prev) => prev || demoSiteUrl), [demoSiteUrl])

  useEffect(() => {
    if (hidden) return
    fetch('/api/llm')
      .then((res) => (res.ok ? res.json() : null))
      .then((info: LlmInfo | null) => info && setLlmInfo(info))
      .catch(() => {})
  }, [hidden, demoSiteUrl]) // demoSiteUrl arrives when the API first answers
  // The last choice when it still works, else the first AI that is set up
  const ready = llmInfo?.options.filter((o) => o.available).map((o) => o.id) ?? []
  const llm = (llmChoice && ready.includes(llmChoice) ? llmChoice : ready[0]) as LlmId | undefined

  useEffect(() => {
    if (!opened) return
    setCurrentRun(opened.run)
    setLogs([])
  }, [opened])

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
        body: JSON.stringify({ url: url.trim(), command, mode, llm }),
        signal: controller.signal,
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => setPlan(data))
        .catch(() => {})
    }, 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [command, url, mode, llm])

  // Follow the log inside its own box, without moving the page
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight })
  }, [logs])

  const refreshRun = (id: string) =>
    fetch(`/api/runs/${id}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: RunRecord | null) => {
        if (data) setCurrentRun((prev) => (prev && prev.id === id ? { ...prev, ...data } : prev))
        return data
      })
      .catch(() => null)

  // Live log stream of the current run
  const runId = currentRun?.id
  useEffect(() => {
    if (!runId || currentRun?.status !== 'running') return
    const stream = new EventSource(`/api/runs/${runId}/stream`)
    stream.onmessage = (event) => {
      let data: LogMessage
      try {
        data = JSON.parse(event.data) as LogMessage
      } catch {
        return
      }
      if (data.event === 'connected') return
      if (data.event === 'scenario_matched') refreshRun(runId) // source / partial are known now
      if (data.event === 'run_complete') {
        stream.close()
        setCurrentRun((prev) => (prev && prev.id === runId ? { ...prev, status: data.status as RunRecord['status'], reportPath: data.reportPath || null } : prev))
        refreshRun(runId)
        setStatus('idle')
        onRunsChanged()
        return
      }
      setLogs((prev) => [...prev, data])
    }
    stream.onerror = () => {
      stream.close()
      refreshRun(runId).then((run) => {
        if (run && run.status !== 'running') setStatus('idle')
        else {
          setStatus('error')
          setErrorMsg('Mất kết nối với máy chủ khi đang chạy. Kiểm tra máy chủ rồi mở lại lượt chạy này ở trang Lịch sử.')
        }
      })
    }
    return () => stream.close()
    // one stream per run; the status changes while it is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId])

  const follow = (run: Pick<RunRecord, 'id' | 'url' | 'objective' | 'mode' | 'source'>) => {
    setStatus('running')
    setLogs([])
    setCurrentRun({ ...run, status: 'running', startedAt: Date.now(), finishedAt: null, reportPath: null, matchedScenario: null, error: null, partial: false, uncoveredTerms: [] })
    onRunsChanged()
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const objective = command.trim()
    if (!url.trim() || !objective || isGenMode(mode)) return
    const login = usesAi && (username.trim() || password) ? { username: username.trim(), password } : undefined
    if (login && !(login.username && login.password)) {
      setStatus('error')
      setErrorMsg('Nhập đủ tên đăng nhập và mật khẩu thử, hoặc để trống cả hai.')
      return
    }
    let target = url.trim()
    if (!/^(https?|file):\/\//.test(target)) {
      target = `https://${target}`
      setUrl(target)
    }
    setStatus('running')
    setErrorMsg('')
    try {
      const res = await fetch('/api/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target, objective, mode, login, llm: mode === 'library' ? undefined : llm }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || `Máy chủ trả lời ${res.status}`)
      follow({ id: data.runId, url: target, objective, mode, source: null })
    } catch (err) {
      setStatus('error')
      setErrorMsg(err instanceof Error ? err.message : String(err))
    }
  }

  const running = status === 'running'
  const demoQuery = demoSiteUrl && url.startsWith(demoSiteUrl) ? url.slice(demoSiteUrl.length) : null
  /** The account is only used when AI writes the tests */
  const usesAi = mode === 'generate' || (mode === 'auto' && plan?.source === 'generate')
  const finished = !!currentRun && currentRun.status !== 'running'
  const progress = useMemo(() => readProgress(logs, finished), [logs, finished])
  const idleStages = useMemo(() => readProgress([], false).stages.map((s) => ({ ...s, state: undefined })), [])
  const live = logs.length > 0 || currentRun?.status === 'running'

  return (
    <div className="page run-page" role="tabpanel" id="panel-run" aria-labelledby="tab-run" hidden={hidden}>
      <section className="panel new-run-panel" aria-labelledby="new-run-title">
        <h2 id="new-run-title" className="panel__label">Lượt kiểm thử mới</h2>
        <form onSubmit={submit} className="new-run-form">
          <div className="form-group">
            <label htmlFor="url-input">Địa chỉ trang web</label>
            <input id="url-input" className="mono" type="text" value={url} onChange={(e) => setUrl(e.target.value)} disabled={running} required />
          </div>

          {demoQuery !== null && !isGenMode(mode) && (
            <div className="form-group">
              <span className="form-label" id="demo-version-label">Bản của trang mẫu</span>
              <div className="command-examples" role="group" aria-labelledby="demo-version-label">
                {DEMO_VERSIONS.map((v) => (
                  <button key={v.query} type="button" className="chip-btn" aria-pressed={demoQuery === v.query} onClick={() => setUrl(demoSiteUrl + v.query)} disabled={running}>{v.label}</button>
                ))}
              </div>
              <p className="form-note">{DEMO_VERSIONS.find((v) => v.query === demoQuery)?.hint}</p>
            </div>
          )}

          {/* The generation modes explore the page and design cases from its forms: they never read the command */}
          {isGenMode(mode) ? (
            <p className="form-note" id="command-hidden-note">Chế độ này tự khám phá trang và sinh test từ các form tìm thấy, nên không cần lệnh kiểm thử.</p>
          ) : (
              <div className="form-group">
                <label htmlFor="command-input">Lệnh kiểm thử</label>
                <textarea
                  id="command-input"
                  className="command-input"
                  rows={2}
                  value={command}
                  placeholder="Ví dụ: đăng nhập sai mật khẩu, đăng xuất"
                  onChange={(e) => setCommand(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      e.currentTarget.form?.requestSubmit()
                    }
                  }}
                  disabled={running}
                  aria-describedby="command-plan"
                  required
                />
                <div className="command-examples" role="group" aria-label="Lệnh mẫu">
                  {COMMAND_EXAMPLES.map((x) => (
                    <button key={x} type="button" className="chip-btn" aria-pressed={command === x} onClick={() => setCommand(x)} disabled={running}>{x}</button>
                  ))}
                </div>
              </div>
          )}

          <div className="form-group">
            <span className="form-label" id="mode-label">Nguồn kịch bản</span>
            <div className="command-examples" role="group" aria-labelledby="mode-label">
              {MODE_OPTIONS.map((o) => (
                <button key={o.value} type="button" className="chip-btn" aria-pressed={mode === o.value} onClick={() => setMode(o.value)} disabled={running}>{o.label}</button>
              ))}
            </div>
            <p className="form-note">{MODE_OPTIONS.find((o) => o.value === mode)?.hint}</p>
          </div>

          {llmInfo && !llmInfo.demo && mode !== 'library' && mode !== 'heuristic' && (
            <div className="form-group">
              <span className="form-label" id="llm-label">AI sử dụng</span>
              <div className="command-examples" role="group" aria-labelledby="llm-label">
                {llmInfo.options.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className="chip-btn"
                    aria-pressed={llm === o.id}
                    onClick={() => {
                      setLlmChoice(o.id)
                      localStorage.setItem(LLM_KEY, o.id)
                    }}
                    disabled={running || !o.available}
                  >
                    {o.name}
                  </button>
                ))}
              </div>
              <p className="form-note">
                {[...(llm ? [LLM_NOTE[llm].ready, `Mô hình: ${llmInfo.options.find((o) => o.id === llm)?.model ?? 'chưa rõ'}.`] : []), ...llmInfo.options.filter((o) => !o.available).map((o) => LLM_NOTE[o.id].missing)].join(' ')}
              </p>
            </div>
          )}

          {isGenMode(mode) ? (
              <GeneratePanel
                llm={mode === 'ai-advanced' ? llm : undefined}
                url={url}
                mode={mode === 'heuristic' ? 'heuristic' : 'ai'}
                onRunStarted={(id, objective) =>
                  follow({ id, url: url.trim(), objective, mode: mode === 'heuristic' ? 'library' : 'generate', source: mode === 'heuristic' ? 'heuristic' : 'generate' })
                }
              />
          ) : (
            <>
              {usesAi && (
                <details className="fold">
                  <summary>Tài khoản thử (không bắt buộc)</summary>
                  <div className="login-fields">
                    <div className="form-group">
                      <label htmlFor="login-username">Tên đăng nhập hoặc email</label>
                      <input id="login-username" type="text" autoComplete="off" maxLength={200} value={username} onChange={(e) => setUsername(e.target.value)} disabled={running} aria-describedby="login-note" />
                    </div>
                    <div className="form-group">
                      <label htmlFor="login-password">Mật khẩu</label>
                      <input id="login-password" type="password" autoComplete="new-password" maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} disabled={running} aria-describedby="login-note" />
                    </div>
                    <p className="form-note" id="login-note">Có tài khoản thì AI xem được cả trang sau đăng nhập. Chỉ dùng tài khoản thử: thông tin này được gửi cho AI và lưu trong kết quả chạy.</p>
                  </div>
                </details>
              )}
              <button type="submit" className="btn btn--primary btn--block" disabled={running || !command.trim()}>{running ? 'Đang chạy…' : 'Chạy kiểm thử'}</button>
              <div id="command-plan" className="plan-preview" aria-live="polite">
                <PlanPreview plan={plan} />
              </div>
            </>
          )}

          {status === 'error' && <div className="error-message" role="alert">{errorMsg}</div>}
        </form>
      </section>

      <div className="run-main">
        <section className="stage stage--card" aria-labelledby="current-run-title">
          <div className="run-head">
            <h2 id="current-run-title" className="run-head__title">{currentRun ? currentRun.objective : 'Chưa có lượt chạy nào đang mở'}</h2>
            {currentRun && (
              <p className="run-head__meta">
                <StatusChip status={currentRun.status} />
                {currentRun.source && <SourceBadge source={currentRun.source} />}
                {currentRun.status === 'running' ? <Elapsed since={currentRun.startedAt} /> : <span>{when(currentRun.startedAt)}</span>}
              </p>
            )}
            {!currentRun && <p className="run-head__hint">Bấm “Chạy kiểm thử” để xem agent làm từng bước.</p>}
          </div>
          {(!currentRun || live) && <StageFlow stages={currentRun ? progress.stages : idleStages} label="Các bước của lượt chạy" />}
          {live && progress.tests.length > 0 && (
            <ul className="live-tests" aria-label="Kịch bản">
              {progress.tests.map((t) => (
                <li key={t.index} className={`live-test live-test--${t.state}`}>
                  <span className="live-test__mark" aria-hidden="true">{t.state === 'passed' ? '✓' : t.state === 'failed' ? '✕' : t.state === 'unknown' ? '?' : '…'}</span>
                  <span className="live-test__name">{t.name}</span>
                  <span className="live-test__info">{t.state === 'running' ? `bước ${t.step}/${t.steps}` : TEST_VI[t.state]}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {currentRun?.partial && <PartialWarning terms={currentRun.uncoveredTerms} />}
        {currentRun?.error && <div className="error-message" role="alert">{currentRun.error}</div>}

        {currentRun && finished && (
          <section className="panel current-run-panel" aria-label="Kết quả lượt chạy">
            <RunDetails runId={currentRun.id} finished legacyHref={currentRun.reportPath ? reportHref(currentRun.reportPath) : null} />
          </section>
        )}

        {live && (
          <details className="fold panel">
            <summary>Nhật ký kỹ thuật ({logs.length} dòng)</summary>
            <div className="logs-container" role="log" ref={logRef}>
              {logs.length === 0 && <div className="log-empty">Đang chờ nhật ký…</div>}
              {logs.map((l, i) => (
                <div key={i} className="log-line">
                  <span className="log-time">{l.time ? new Date(l.time).toLocaleTimeString('vi-VN') : ''}</span>
                  {l.module && <span className="log-module">{l.module}</span>}
                  <span className={`log-msg level-${l.level || 'info'}`}>{l.msg}</span>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  )
}
