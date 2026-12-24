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

/** Vietnamese names of the feature and case-type codes the command planner reports */
const TERM_LABELS: Record<string, string> = {
  login: 'đăng nhập', logout: 'đăng xuất', counter: 'bộ đếm', role: 'vai trò', navigation: 'điều hướng',
  register: 'đăng ký', 'forgot password': 'quên mật khẩu', cart: 'giỏ hàng', checkout: 'đặt hàng',
  payment: 'thanh toán', search: 'tìm kiếm', 'contact form': 'liên hệ', upload: 'tải lên',
  positive: 'ca đúng', negative: 'ca sai', empty: 'ca bỏ trống',
}

/** "logout (negative)" -> "đăng xuất (ca sai)"; an unknown code is shown as it is */
function termLabel(term: string): string {
  const [, feature, variant] = /^(.*?)(?: \((\w+)\))?$/.exec(term) ?? [null, term]
  const name = TERM_LABELS[feature] ?? feature
  return variant ? `${name} (${TERM_LABELS[variant] ?? variant})` : name
}

export function PartialWarning({ terms }: { terms?: string[] }) {
  if (!terms || terms.length === 0) return null
  return (
    <p className="partial-warning" role="note">
      Chạy một phần: chưa có kịch bản cho <strong>{terms.map(termLabel).join(', ')}</strong>, phần này không được kiểm thử.
    </p>
  )
}
