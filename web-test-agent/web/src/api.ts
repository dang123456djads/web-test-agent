// Types shared by the pages, and the figures computed from the detailed reports of recent runs.
import { useEffect, useMemo, useState } from 'react'

export type PlanMode = 'auto' | 'library' | 'generate'
export type RunSource = 'library' | 'generate' | 'heuristic'

export interface RunRecord {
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

interface ReportSummary {
  total: number
  passed: number
  failed: number
  passRate: number
  healingCount: number
  healedAccepted: number
}

export interface HealingEvent {
  oldLocator: string
  newLocator: string | null
  confidence: number | null
  accepted: boolean
  reason: string
}

export interface RunReport {
  runId: string
  startedAt: number
  objective: string
  summary: ReportSummary
  healing: HealingEvent[]
}

export interface LabStats {
  loading: boolean
  /** reports actually loaded (newest first) */
  reports: RunReport[]
  totals: { tests: number; passed: number; failed: number; healing: number; healed: number } | null
}

/** How many recent finished runs are read for the figures, the chart and the healing log */
const REPORT_WINDOW = 12

/** Load the detailed report of the most recent finished runs (newest first). */
export function useLabStats(runs: RunRecord[], enabled: boolean): LabStats {
  const candidates = useMemo(
    () => runs.filter((r) => r.status !== 'running' && r.reportPath).sort((a, b) => b.startedAt - a.startedAt).slice(0, REPORT_WINDOW),
    [runs],
  )
  const key = enabled ? candidates.map((r) => r.id).join(',') : ''
  const [state, setState] = useState<{ key: string; reports: RunReport[] }>({ key: '', reports: [] })

  useEffect(() => {
    if (!key) return
    let cancelled = false
    Promise.all(
      candidates.map(async (run) => {
        try {
          const res = await fetch(`/api/runs/${run.id}/report`)
          if (!res.ok) return null
          const rep = (await res.json()).report
          if (!rep?.summary) return null
          const healing: HealingEvent[] = (rep.tests ?? []).flatMap((t: { healing?: HealingEvent[] }) => t.healing ?? [])
          return { runId: run.id, startedAt: run.startedAt, objective: run.objective, summary: rep.summary as ReportSummary, healing } satisfies RunReport
        } catch {
          return null
        }
      }),
    ).then((list) => {
      if (!cancelled) setState({ key, reports: list.filter((r): r is RunReport => r !== null) })
    })
    return () => {
      cancelled = true
    }
    // candidates is derived from key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const reports = key && state.key === key ? state.reports : []
  const totals = reports.length
    ? reports.reduce(
        (t, r) => ({
          tests: t.tests + r.summary.total,
          passed: t.passed + r.summary.passed,
          failed: t.failed + r.summary.failed,
          healing: t.healing + r.summary.healingCount,
          healed: t.healed + r.summary.healedAccepted,
        }),
        { tests: 0, passed: 0, failed: 0, healing: 0, healed: 0 },
      )
    : null
  return { loading: !!key && state.key !== key, reports, totals }
}

export const pct = (part: number, whole: number) => `${((part / whole) * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`
export const num = (n: number) => n.toLocaleString('vi-VN')
export const when = (ms: number) => new Date(ms).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
export const reportHref = (reportPath: string) => `/reports/${reportPath.split(/[\\/]/).pop()}`
