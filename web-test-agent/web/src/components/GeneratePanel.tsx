import { useEffect, useState } from 'react'
import './GeneratePanel.css'

// Review panel of the "Tự sinh (heuristic, không cần AI)" and "AI sinh nâng
// cao" test sources: generate (POST /api/product-gen), review every case
// (steps, oracle confidence, validator verdict), then save or save & run.

interface Step { order: number; action: { type: string; target_description: string; value?: string }; targetDescription?: string }
interface Assertion { type: string; target?: string; expected?: string; description: string }
interface Case {
  caseId: string
  origin: string
  technique: string
  name: string
  rationale: string
  raw: { steps: Step[]; assertions: Assertion[]; category: string }
  verdict: { accepted: boolean; runnable: boolean; rejectionReason?: string; validationFlags: string[]; oracleConfidence: 'high' | 'medium' | 'low' }
  mergedFrom: string[]
}
interface Job {
  id: string
  status: 'running' | 'completed' | 'failed'
  error: string | null
  siteMap: { forms: { formId: string; heading: string | null; classification: { kind: string } }[]; used: { pages: number; actions: number; seconds: number } } | null
  result: { generatorVersion: string; mode: string; cases: Case[]; skipped: { reason: string }[]; merged: number; outDir: string | null; llm: { calls: number; proposed: number; accepted: number; repaired: number; error: string | null } | null } | null
}

const CONF_VI = { high: 'cao', medium: 'vừa', low: 'thấp' }
const ACTION_VI: Record<string, string> = { fill: 'nhập', click: 'bấm', select: 'chọn', press: 'nhấn' }

export default function GeneratePanel({ url, mode, onRunStarted }: { url: string; mode: 'heuristic' | 'ai'; onRunStarted: (runId: string, objective: string) => void }) {
  const [jobId, setJobId] = useState<string | null>(null)
  const [job, setJob] = useState<Job | null>(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [message, setMessage] = useState('')

  useEffect(() => {
    setJobId(null)
    setJob(null)
    setMessage('')
    setError('')
  }, [mode, url])

  useEffect(() => {
    if (!jobId) return
    let stop = false
    const tick = () =>
      fetch(`/api/product-gen/${jobId}`)
        .then(r => r.json())
        .then((j: Job) => {
          if (stop) return
          setJob(j)
          if (j.status === 'running') setTimeout(tick, 700)
          else if (j.result) setSelected(new Set(j.result.cases.filter(c => c.verdict.accepted && c.verdict.runnable).map(c => c.caseId)))
        })
        .catch(() => {})
    tick()
    return () => {
      stop = true
    }
  }, [jobId])

  const generate = async () => {
    setError('')
    setMessage('')
    setJob(null)
    const res = await fetch('/api/product-gen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: url.trim(), mode }) })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setError(data.error || `HTTP ${res.status}`)
      return
    }
    setJobId(data.jobId)
  }

  const act = async (what: 'save' | 'run') => {
    if (!jobId) return
    setError('')
    const res = await fetch(`/api/product-gen/${jobId}/${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caseIds: [...selected] }) })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setError(data.error || `HTTP ${res.status}`)
      return
    }
    if (what === 'save') setMessage(`Đã lưu ${data.saved.length} ca vào ${data.folder ?? 'thư mục kết quả'}.`)
    else {
      setMessage(`Đã bắt đầu lượt chạy ${data.cases} ca (chế độ ${data.mode === 'library' ? 'không gọi AI' : 'cho phép AI'}).`)
      onRunStarted(data.runId, data.objective)
    }
  }

  const running = jobId !== null && (!job || job.status === 'running')
  const cases = job?.result?.cases ?? []
  const usable = cases.filter(c => c.verdict.accepted && c.verdict.runnable).length

  return (
    <div className="gen-panel" aria-live="polite">
      <p className="plan-preview__title">
        {mode === 'heuristic'
          ? 'Tự sinh test từ cấu trúc form của trang (giá trị biên, lớp tương đương), không gọi AI. Bạn xem lại từng ca trước khi lưu hoặc chạy.'
          : 'AI (Gemini) đề xuất thêm ca kiểm thử dựa trên các ca tự sinh; mọi ca đều qua validator, ca bị từ chối được sửa lại một lần.'}
      </p>
      <button type="button" className="btn btn--primary btn--block" onClick={generate} disabled={running || !url.trim()}>
        {running ? 'ĐANG SINH TEST…' : 'SINH TEST'}
      </button>
      {error && <div className="error-message" role="alert"><strong>Lỗi:</strong> {error}</div>}
      {job?.status === 'failed' && <div className="error-message" role="alert">{job.error}</div>}

      {job?.result && (
        <>
          <p className="gen-muted">
            {job.result.generatorVersion} · {job.siteMap?.forms.length ?? 0} form · {cases.length} ca ({usable} chạy được{job.result.merged ? `, ${job.result.merged} ca trùng đã gộp` : ''})
            {job.result.llm && ` · LLM: ${job.result.llm.calls} lần gọi, đề xuất ${job.result.llm.proposed}, nhận ${job.result.llm.accepted}, sửa ${job.result.llm.repaired}${job.result.llm.error ? ` · lỗi: ${job.result.llm.error}` : ''}`}
          </p>
          {job.result.skipped.map((s, i) => <p key={i} className="gen-note">{s.reason}</p>)}
          <ul className="gen-cases">
            {cases.map(c => {
              const ok = c.verdict.accepted && c.verdict.runnable
              return (
                <li key={c.caseId} className={ok ? 'gen-case' : 'gen-case gen-case--off'}>
                  <label>
                    <input type="checkbox" checked={selected.has(c.caseId)} disabled={!ok}
                      onChange={e => setSelected(prev => { const n = new Set(prev); if (e.target.checked) n.add(c.caseId); else n.delete(c.caseId); return n })} />
                    <span className="gen-case__name">{c.name}</span>
                  </label>
                  <div className="gen-badges">
                    <span className={`gen-conf gen-conf--${c.verdict.oracleConfidence}`}>oracle {CONF_VI[c.verdict.oracleConfidence]}</span>
                    <span className="gen-tag">{c.technique}</span>
                    {c.origin !== 'deterministic' && <span className="gen-tag gen-tag--ai">{c.origin === 'llm' ? 'AI' : 'AI (đã sửa)'}</span>}
                    {!c.verdict.accepted && <span className="gen-tag gen-tag--bad">validator từ chối</span>}
                    {c.verdict.accepted && !c.verdict.runnable && <span className="gen-tag gen-tag--bad">cần dữ liệu thử</span>}
                  </div>
                  <details>
                    <summary>Các bước và oracle</summary>
                    <ol className="gen-steps">
                      {c.raw.steps.map(s => (
                        <li key={s.order}>{ACTION_VI[s.action.type] ?? s.action.type} <code>{s.action.target_description}</code>{s.action.value !== undefined && <> = <code>"{s.action.value}"</code></>}</li>
                      ))}
                    </ol>
                    <ul className="gen-asserts">
                      {c.raw.assertions.map((a, i) => <li key={i}><code>{a.type}</code> {a.target && <code>{a.target}</code>} {a.expected && <>"{a.expected}"</>} <span className="gen-muted">{a.description}</span></li>)}
                    </ul>
                    <p className="gen-muted">{c.rationale}</p>
                    {c.verdict.rejectionReason && <p className="error-text">{c.verdict.rejectionReason}</p>}
                    {c.verdict.validationFlags.length > 0 && <p className="gen-muted mono">{c.verdict.validationFlags.join(', ')}</p>}
                  </details>
                </li>
              )
            })}
          </ul>
          <div className="gen-actions">
            <button type="button" className="btn btn--secondary" disabled={selected.size === 0} onClick={() => act('save')}>Lưu ({selected.size})</button>
            <button type="button" className="btn btn--primary" disabled={selected.size === 0} onClick={() => act('run')}>Lưu &amp; chạy ({selected.size})</button>
          </div>
          {message && <p className="gen-ok" role="status">{message}</p>}
        </>
      )}
    </div>
  )
}
