// Turns the log stream of one run into what the page shows: the state of each
// pipeline stage and the list of tests. Only messages the server really sent count.
import type { Stage, StageState } from './StageFlow'

export interface LogMessage {
  time?: string
  level?: string
  module?: string
  event?: string
  msg?: string
  status?: string
  reportPath?: string | null
}

export interface LiveTest {
  index: number
  name: string
  steps: number
  step: number
  action: string
  state: 'running' | 'passed' | 'failed' | 'unknown'
}

export interface Progress {
  stages: Stage[]
  tests: LiveTest[]
  total: number
}

export function readProgress(logs: LogMessage[], finished: boolean): Progress {
  const tests = new Map<number, LiveTest>()
  let total = 0
  let planned = false
  let matched = false
  let generation: 'none' | 'active' | 'done' = 'none'
  let healTried = 0
  let healOk = 0
  let healing = false
  let reporting = false
  let reported = false
  let broke = false
  let current: LiveTest | undefined

  for (const l of logs) {
    const msg = l.msg ?? ''
    switch (l.event) {
      case 'command_parsed':
        planned = true
        break
      case 'generation_start':
        generation = 'active'
        break
      case 'generation_done':
        generation = 'done'
        break
      case 'scenario_matched':
        planned = matched = true
        break
      case 'test_start': {
        const m = msg.match(/^Test (\d+)\/(\d+): "(.*)" \((\d+) steps\)$/)
        if (!m) break
        total = Number(m[2])
        current = { index: Number(m[1]), name: m[3], steps: Number(m[4]), step: 0, action: '', state: 'running' }
        tests.set(current.index, current)
        break
      }
      case 'action_start': {
        const m = msg.match(/^Step (\d+): Executing (\S+) on "(.*)"$/)
        if (!m || !current) break
        healing = false
        current.step = Number(m[1])
        current.action = `${m[2]} ${m[3]}`
        break
      }
      case 'grounding_fallback':
        healTried++
        healing = true
        break
      case 'grounding_success':
        healOk++
        healing = false
        break
      case 'action_fail':
        healing = false
        break
      case 'test_done':
      case 'test_error': {
        const m = msg.match(/^Test (\d+)\/\d+ (\w+)/)
        const t = m && tests.get(Number(m[1]))
        if (t) t.state = l.event === 'test_error' ? 'unknown' : m[2] === 'PASSED' ? 'passed' : 'failed'
        healing = false
        break
      }
      case 'report_generating':
        reporting = true
        break
      case 'report_ready':
        reported = true
        break
      case 'run_error':
        broke = true
        break
    }
  }

  const list = [...tests.values()]
  const done = list.filter((t) => t.state !== 'running')
  const allDone = total > 0 && done.length === total
  const count = (s: LiveTest['state']) => list.filter((t) => t.state === s).length

  const generate: StageState = generation === 'active' ? 'active' : generation === 'done' ? 'done' : matched ? 'skipped' : 'idle'
  const execute: StageState = allDone ? 'done' : list.length ? (healing ? 'done' : 'active') : 'idle'
  const heal: StageState = healing ? 'active' : healTried ? 'done' : allDone ? 'skipped' : 'idle'
  const stages: Stage[] = [
    { key: 'plan', name: 'Đọc lệnh', state: planned ? 'done' : 'active', text: 'Tách yêu cầu, chọn nguồn kịch bản' },
    { key: 'generate', name: 'Sinh kịch bản', state: generate, text: generate === 'skipped' ? 'Kịch bản đã có sẵn' : 'AI viết kịch bản, bộ luật kiểm định' },
    { key: 'execute', name: 'Thực thi', state: execute, text: total ? `${done.length}/${total} kịch bản đã chạy` : 'Chạy trên trình duyệt thật' },
    { key: 'heal', name: 'Tự phục hồi', state: heal, text: healTried ? `Tìm lại được ${healOk}/${healTried} phần tử` : heal === 'skipped' ? 'Không có phần tử nào bị mất' : 'Chỉ chạy khi mất phần tử' },
    { key: 'evaluate', name: 'Đánh giá', state: allDone ? 'done' : done.length ? 'active' : 'idle', text: done.length ? `${count('passed')} đạt, ${count('failed')} lỗi${count('unknown') ? `, ${count('unknown')} không rõ` : ''}` : 'So với kết quả mong đợi' },
    { key: 'report', name: 'Báo cáo', state: reported ? 'done' : reporting ? 'active' : 'idle', text: 'Bằng chứng cho từng bước' },
  ]
  if (broke || (finished && !reported)) {
    const at = stages.find((s) => s.state === 'active') ?? stages.find((s) => s.state === 'idle')
    if (at) at.state = 'failed'
  }
  return { stages, tests: list, total }
}
