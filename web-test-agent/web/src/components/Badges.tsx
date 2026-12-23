import type { RunSource } from '../api'

const STATUS = {
  completed: { tone: 'pass', label: 'Đạt' },
  failed: { tone: 'fail', label: 'Có lỗi' },
  running: { tone: 'running', label: 'Đang chạy' },
} as const

export function StatusChip({ status }: { status: keyof typeof STATUS }) {
  const { tone, label } = STATUS[status]
  return (
    <span className={`status-chip status-chip--${tone}`}>
      <span className="status-chip__dot" aria-hidden="true" />
      {label}
    </span>
  )
}

export function SourceBadge({ source }: { source?: RunSource | null }) {
  if (!source) return null
  return (
    <span className={`source-badge source-badge--${source}`}>
      {source === 'library' ? 'Thư viện' : source === 'heuristic' ? 'Tự sinh (không AI)' : 'AI sinh'}
    </span>
  )
}

export function PartialWarning({ terms }: { terms?: string[] }) {
  if (!terms || terms.length === 0) return null
  return (
    <p className="partial-warning" role="note">
      Chạy một phần: chưa có kịch bản cho <strong>{terms.join(', ')}</strong>, phần này không được kiểm thử.
    </p>
  )
}
