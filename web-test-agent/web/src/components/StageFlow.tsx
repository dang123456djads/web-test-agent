import './StageFlow.css'

// The agent's pipeline as one row of stages. The same drawing explains the
// method on "Giới thiệu" and shows the real progress of a run on "Kiểm thử".

export type StageState = 'idle' | 'active' | 'done' | 'skipped' | 'failed'

export interface Stage {
  key: string
  name: string
  text: string
  /** research question this stage answers */
  rq?: string
  state?: StageState
}

const STATE_VI: Record<StageState, string> = { idle: 'chờ', active: 'đang làm', done: 'xong', skipped: 'không dùng', failed: 'dừng tại đây' }

export default function StageFlow({ stages, label }: { stages: Stage[]; label: string }) {
  return (
    <ol className="flow" aria-label={label}>
      {stages.map((s, i) => (
        <li key={s.key} className={`flow__stage${s.state ? ` flow__stage--${s.state}` : ''}`}>
          <span className="flow__node" aria-hidden="true">{s.state === 'done' ? '✓' : s.state === 'failed' ? '✕' : s.state === 'skipped' ? '–' : i + 1}</span>
          <p className="flow__name">
            {s.name}
            {s.rq && <span className="flow__rq">{s.rq}</span>}
            {s.state && <span className="visually-hidden"> ({STATE_VI[s.state]})</span>}
          </p>
          <p className="flow__text">{s.text}</p>
        </li>
      ))}
    </ol>
  )
}
