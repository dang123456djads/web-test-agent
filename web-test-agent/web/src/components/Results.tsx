import { useState } from 'react'
import type { ReactNode } from 'react'
import research from '../data/research.json'
import { num, pct } from '../api'
import './Results.css'

// "Kết quả": one view per research question. Each square is one real unit
// (a scenario, a UI change, a seeded defect), so a sample of 23 or 25 is seen
// as what it is. Figures come from data/research.json, which
// scripts/build-research-summary.js builds from the raw result files.

const { rq1, rq2, rq3, sources } = research
export type Rq = 1 | 2 | 3

const FEATURE_VI: Record<string, string> = { counter: 'Bộ đếm', login: 'Đăng nhập', logout: 'Đăng xuất', navigation: 'Điều hướng', 'role-selection': 'Chọn vai trò' }
const CATEGORY_VI: Record<string, string> = { validation: 'Kiểm tra dữ liệu nhập', feedback: 'Thông báo', action: 'Thao tác', state: 'Trạng thái', navigation: 'Điều hướng' }
const SET_VI: Record<string, string> = { detailed: 'Yêu cầu chi tiết', vague: 'Yêu cầu mơ hồ' }
const MISS_VI: Record<string, string> = {
  M2: 'đi tới chức năng nhưng kiểm tra kết quả quá yếu',
  M5a: 'có kiểm tra nhưng lệch chỗ',
  M5b: 'thiếu trường hợp thử',
}

function Finding({ title, value, of, children }: { title: string; value: string; of: string; children: ReactNode }) {
  return (
    <div className="finding">
      <h2 className="finding__title">{title}</h2>
      <p className="finding__figure">
        <span className="finding__value">{value}</span>
        <span className="finding__of">{of}</span>
      </p>
      <div className="finding__text">{children}</div>
    </div>
  )
}

function Legend({ items }: { items: { tone: string; label: string }[] }) {
  return (
    <ul className="units-legend">
      {items.map((i) => (
        <li key={i.tone}>
          <span className={`unit unit--${i.tone}`} aria-hidden="true" />
          {i.label}
        </li>
      ))}
    </ul>
  )
}

function Notes({ items, files }: { items: ReactNode[]; files: string }) {
  return (
    <div className="notes">
      <h3 className="notes__title">Đọc kết quả này thế nào</h3>
      <ul>
        {items.map((n, i) => (
          <li key={i}>{n}</li>
        ))}
      </ul>
      <details className="fold">
        <summary>Nguồn số liệu</summary>
        <ul className="notes__files mono">
          {sources.filter((s) => new RegExp(files).test(s.path)).map((s) => (
            <li key={s.path}>{s.path}</li>
          ))}
        </ul>
      </details>
    </div>
  )
}

// ---------------------------------------------------------------- RQ1
const RQ1_STATES = [
  { tone: 'full', key: 'observable', label: 'Hợp lệ và kiểm tra được kết quả' },
  { tone: 'soft', key: 'weak', label: 'Hợp lệ nhưng kiểm tra yếu' },
  { tone: 'empty', key: 'invalid', label: 'Không hợp lệ' },
] as const

function Rq1View() {
  const [detailed, vague] = rq1.sets
  const all = detailed.total + vague.total
  const invalid = all - detailed.valid - vague.valid
  return (
    <>
      <div className="result">
        <Finding title="Kịch bản do AI viết có dùng được không?" value={pct(detailed.valid + vague.valid, all)} of={`${detailed.valid + vague.valid}/${all} kịch bản chạy đạt trên trang không có lỗi`}>
          <p>
            Yêu cầu chi tiết đạt {pct(detailed.valid, detailed.total)}, yêu cầu mơ hồ đạt {pct(vague.valid, vague.total)}. Kịch bản mơ hồ ít sai hơn vì kiểm tra ít hơn.
          </p>
          <p>
            Nếu đòi hỏi thêm rằng kịch bản phải kiểm tra được kết quả, hai bộ gần như bằng nhau: {pct(detailed.observable, detailed.total)} và {pct(vague.observable, vague.total)}.
          </p>
        </Finding>
        <div className="chart">
          <Legend items={[...RQ1_STATES]} />
          {rq1.sets.map((s) => (
            <section key={s.key} className="unit-block" aria-label={`${SET_VI[s.key]}: ${s.valid}/${s.total} hợp lệ, ${s.observable} kiểm tra được kết quả`}>
              <h3 className="unit-block__title">
                {SET_VI[s.key]} <span>{s.valid}/{s.total} hợp lệ</span>
              </h3>
              {s.features.map((f) => (
                <div key={f.feature} className="unit-row">
                  <span className="unit-row__label">{FEATURE_VI[f.feature] ?? f.feature}</span>
                  <span className="unit-row__cells" aria-hidden="true">
                    {RQ1_STATES.flatMap((st) => Array.from({ length: f[st.key] }, (_, i) => <span key={`${st.key}${i}`} className={`unit unit--${st.tone}`} title={st.label} />))}
                  </span>
                  <span className="unit-row__value">{f.total - f.invalid}/{f.total}</span>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
      <Notes
        files="_clean-run"
        items={[
          <>Cả {invalid} kịch bản không hợp lệ đều đi hết các bước rồi mới thất bại ở khâu kiểm tra. Ở bộ chi tiết, nguyên nhân là câu chữ cần kiểm tra nằm ở phần tử mà agent không quan sát được.</>,
          <>Bộ kiểm định chấp nhận toàn bộ {all} kịch bản, nên việc chạy thử trên trang sạch vẫn cần thiết.</>,
          <>Mức “kiểm tra được kết quả” là mức thấp nhất: chỉ một phép kiểm tra phụ yếu cũng đủ để cả kịch bản bị xếp vào nhóm yếu.</>,
        ]}
      />
    </>
  )
}

// ---------------------------------------------------------------- RQ2
const CONDITIONS = [
  { key: 'none', label: 'Không có cơ chế' },
  { key: 'heuristic', label: 'Chỉ dùng luật' },
  { key: 'llm', label: 'Luật kết hợp AI' },
] as const

function Rq2View() {
  const [picked, setPicked] = useState(rq2.cases.findIndex((c) => !c.heuristic && c.llm))
  const n = rq2.cases.length
  const c = rq2.cases[picked]
  const how = c.heuristic ? 'Luật tự tìm lại được phần tử.' : c.llm ? 'Luật không đủ chắc chắn, AI chọn đúng phần tử.' : 'Không phục hồi: vị trí cũ vẫn khớp một phần tử, nhưng là phần tử sai, nên không bước nào báo hỏng.'
  return (
    <>
      <div className="result">
        <Finding title="Giao diện thay đổi, kịch bản có tự chạy tiếp được không?" value={`${rq2.totals.llm}/${n}`} of="thay đổi được phục hồi khi kết hợp luật và AI">
          <p>Không có cơ chế phục hồi, cả {n} thay đổi đều làm kịch bản hỏng.</p>
          <p>Phần luật cứu {rq2.totals.heuristic} ca mà không cần gọi AI. AI chỉ được hỏi ở {rq2.cases.filter((x) => x.llmCalled).length} ca khó hơn và cứu được cả {rq2.totals.llm - rq2.totals.heuristic} ca.</p>
          <p>{n - rq2.totals.llm} ca còn lại là điểm yếu thật sự: agent thao tác nhầm phần tử mà không biết mình nhầm.</p>
        </Finding>
        <div className="chart">
          <Legend items={[{ tone: 'full', label: 'Phục hồi được' }, { tone: 'empty', label: 'Không phục hồi' }]} />
          <div className="matrix" role="group" aria-label="Mỗi cột là một thay đổi giao diện; chọn một cột để xem chi tiết">
            {CONDITIONS.map((cond) => (
              <div key={cond.key} className="matrix__row">
                <p className="matrix__label">
                  {cond.label} <span>{rq2.totals[cond.key]}/{n}</span>
                </p>
                <div className="matrix__cells">
                  {rq2.cases.map((x, i) => (
                    <button
                      key={x.id}
                      type="button"
                      className={`unit unit--btn unit--${x[cond.key] ? 'full' : 'empty'}${i === picked ? ' unit--picked' : ''}`}
                      aria-label={`${x.title}, ${cond.label.toLowerCase()}: ${x[cond.key] ? 'phục hồi được' : 'không phục hồi'}`}
                      aria-pressed={i === picked}
                      tabIndex={i === picked ? 0 : -1}
                      onClick={() => setPicked(i)}
                      onMouseEnter={() => setPicked(i)}
                      onKeyDown={(e) => {
                        const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -1
                        if (next < 0 || next >= n) return
                        e.preventDefault()
                        setPicked(next)
                        ;(e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus()
                      }}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="picked" aria-live="polite">
            <p className="picked__title">{c.title}</p>
            <p className="picked__sub">{c.change}</p>
            <p className="picked__text">{how}</p>
          </div>
        </div>
      </div>
      <Notes
        files="mutations"
        items={[
          <>Mỗi điều kiện chạy {rq2.repeats} lần, kết quả không đổi giữa các lần. {rq2.controls} thay đổi đối chứng (không làm hỏng gì) đều chạy đạt.</>,
          <>Agent chỉ chấp nhận phần tử mới khi độ tin cậy từ {rq2.threshold.toLocaleString('vi-VN')} trở lên.</>,
          <>Tự phục hồi không che lỗi nào trong thí nghiệm RQ3: {rq3.masking.masked}/{rq3.masking.pairs} cặp lỗi và kịch bản bị che. Bộ lỗi này không được thiết kế riêng để thử việc che lỗi.</>,
        ]}
      />
    </>
  )
}

// ---------------------------------------------------------------- RQ3
type Defect = (typeof rq3.defects)[number]
const SETS = ['detailed', 'vague'] as const

/** End with exactly one full stop (the catalog mixes both, also inside a closing quote) */
const sentence = (t: string) => (/[.!?]["”]?$/.test(t) ? t : `${t}.`)

function outcomeText(d: Defect, set: (typeof SETS)[number]) {
  const o = d[set]
  return o.detected ? 'bắt được' : `bỏ sót${o.miss ? `, ${MISS_VI[o.miss] ?? o.miss}` : ''}`
}

function Rq3View() {
  const [picked, setPicked] = useState<string>(rq3.defects.find((d) => !d.detailed.detected && !d.vague.detected)?.id ?? rq3.defects[0].id)
  const total = rq3.defects.length
  const misses = SETS.flatMap((s) => rq3.defects.filter((d) => !d[s].detected).map((d) => d[s].miss))
  const oracle = misses.filter((m) => m === 'M2' || m === 'M5a').length
  const p = rq3.defects.find((d) => d.id === picked)!
  const { detailed, vague } = rq3.sets
  return (
    <>
      <div className="result">
        <Finding title="Agent bắt được bao nhiêu lỗi cài sẵn?" value={`${detailed.detected}/${total}`} of={`lỗi với yêu cầu chi tiết, ${vague.detected}/${total} với yêu cầu mơ hồ`}>
          <p>Cả ba lần sinh kịch bản đều bắt được đúng cùng một tập lỗi.</p>
          <p>Không lỗi nào bị bỏ sót vì agent không đi tới chức năng. {oracle}/{misses.length} trường hợp bỏ sót là do khâu kiểm tra kết quả: đi đúng chỗ nhưng không nhìn đúng thứ cần nhìn.</p>
          <p>Báo động giả: {pct(detailed.falseAlarms, detailed.scenarios)} ở bộ chi tiết, {pct(vague.falseAlarms, vague.scenarios)} ở bộ mơ hồ.</p>
        </Finding>
        <div className="chart">
          <Legend items={[{ tone: 'full', label: 'Bắt được' }, { tone: 'empty', label: 'Bỏ sót' }]} />
          <div className="defects">
            <div className="defects__head" aria-hidden="true">
              <span />
              {SETS.map((s) => (
                <span key={s}>{SET_VI[s]}</span>
              ))}
            </div>
            {Object.keys(CATEGORY_VI).map((cat) => {
              const rows = rq3.defects.filter((d) => d.category === cat)
              return (
                <div key={cat} className="defects__row">
                  <span className="defects__cat">{CATEGORY_VI[cat]}</span>
                  {SETS.map((s) => (
                    <span key={s} className="defects__cells" data-set={SET_VI[s]}>
                      {rows.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className={`unit unit--btn unit--lg unit--${d[s].detected ? 'full' : 'empty'}${d.id === picked ? ' unit--picked' : ''}`}
                          aria-label={`${d.title}: ${outcomeText(d, s)}`}
                          aria-pressed={d.id === picked}
                          onClick={() => setPicked(d.id)}
                          onMouseEnter={() => setPicked(d.id)}
                        />
                      ))}
                      <span className="defects__count">{rows.filter((d) => d[s].detected).length}/{rows.length}</span>
                    </span>
                  ))}
                </div>
              )
            })}
          </div>
          <div className="picked" aria-live="polite">
            <p className="picked__title">{p.title}</p>
            <p className="picked__sub">Đúng ra: {sentence(p.expected)} Khi có lỗi: {sentence(p.actual)}</p>
            {SETS.map((s) => (
              <p key={s} className="picked__text">{SET_VI[s]}: {outcomeText(p, s)}.</p>
            ))}
          </div>
        </div>
      </div>
      <Notes
        files="defects|rq3"
        items={[
          <>Số liệu từ {num(rq3.runs)} lượt chạy, mỗi kịch bản lặp 3 lần với từng lỗi.</>,
          <>Không kết luận yêu cầu chi tiết tốt hơn: kết quả mong đợi của hầu hết lỗi đã nằm sẵn trong yêu cầu chi tiết, và chênh lệch chỉ là {detailed.detected - vague.detected} lỗi.</>,
          <>Bộ kiểm thử dùng để đối chiếu do chính tác giả viết, chưa có bộ của người ngoài đề tài.</>,
        ]}
      />
      <details className="fold">
        <summary>Danh sách {total} lỗi và kết quả từng lỗi</summary>
        <div className="table-responsive table-responsive--full">
          <table className="data-table">
            <thead>
              <tr><th scope="col">Lỗi</th><th scope="col">Nhóm</th><th scope="col">Yêu cầu chi tiết</th><th scope="col">Yêu cầu mơ hồ</th></tr>
            </thead>
            <tbody>
              {rq3.defects.map((d) => (
                <tr key={d.id}><td>{d.title}</td><td>{CATEGORY_VI[d.category]}</td><td>{outcomeText(d, 'detailed')}</td><td>{outcomeText(d, 'vague')}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  )
}

const TABS: { rq: Rq; label: string }[] = [
  { rq: 1, label: 'RQ1. Sinh kịch bản' },
  { rq: 2, label: 'RQ2. Tự phục hồi' },
  { rq: 3, label: 'RQ3. Phát hiện lỗi' },
]

export default function Results({ rq, onRq }: { rq: Rq; onRq: (rq: Rq) => void }) {
  return (
    <div className="page results">
      <div className="segmented" role="group" aria-label="Chọn câu hỏi nghiên cứu">
        {TABS.map((t) => (
          <button key={t.rq} type="button" aria-pressed={rq === t.rq} onClick={() => onRq(t.rq)}>{t.label}</button>
        ))}
      </div>
      {rq === 1 && <Rq1View />}
      {rq === 2 && <Rq2View />}
      {rq === 3 && <Rq3View />}
      <p className="results__model">Mô hình AI: <span className="mono">{rq1.models.join(', ')}</span>. Cách đo của các lượt chạy với AI được đăng ký trước khi chạy.</p>
    </div>
  )
}
