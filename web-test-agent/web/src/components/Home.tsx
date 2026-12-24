import research from '../data/research.json'
import { num, pct } from '../api'
import StageFlow, { type Stage } from './StageFlow'
import './Home.css'

// "Giới thiệu": what the project is, how the agent works, the three questions
// with their headline figures (all from data/research.json), and the limits.

const STAGES: Stage[] = [
  { key: 'observe', name: 'Quan sát', text: 'Mở trang, ghi lại các ô nhập, nút, liên kết và chữ đang hiển thị.' },
  { key: 'generate', name: 'Sinh kịch bản', rq: 'RQ1', text: 'AI đọc yêu cầu, viết từng bước kèm kết quả mong đợi.' },
  { key: 'validate', name: 'Kiểm định', text: 'Bộ luật soát lại kịch bản trước khi cho phép chạy.' },
  { key: 'execute', name: 'Thực thi', text: 'Chạy trên trình duyệt thật, trong giới hạn an toàn.' },
  { key: 'heal', name: 'Tự phục hồi', rq: 'RQ2', text: 'Phần tử bị đổi thì tìm lại: dùng luật trước, hỏi AI sau.' },
  { key: 'evaluate', name: 'Đánh giá', rq: 'RQ3', text: 'So kết quả thực tế với mong đợi để kết luận đạt hay lỗi.' },
  { key: 'report', name: 'Báo cáo', text: 'Lưu từng bước, ảnh chụp và lý do của kết luận.' },
]

const { rq1, rq2, rq3 } = research
const [detailed, vague] = rq1.sets

function Bar({ value, total, label }: { value: number; total: number; label: string }) {
  return (
    <div className="q-bar">
      <p className="q-bar__top">
        <span>{label}</span>
        <span className="q-bar__value">{value}/{total}</span>
      </p>
      <span className="q-bar__track" aria-hidden="true">
        <span className="q-bar__fill" style={{ width: `${(value / total) * 100}%` }} />
      </span>
    </div>
  )
}

export default function Home({ onRun, onResults }: { onRun: () => void; onResults: (rq: 1 | 2 | 3) => void }) {
  return (
    <div className="home">
      <section className="stage home__hero" aria-labelledby="home-title">
        <div className="stage__inner">
          <h1 id="home-title" className="home__title">Nghiên cứu và xây dựng AI Agent hỗ trợ kiểm thử ứng dụng Web</h1>
          <p className="home__lead">
            Nhập một yêu cầu bằng tiếng Việt. Agent tự viết kịch bản kiểm thử, chạy trên trình duyệt, tự sửa khi giao diện thay đổi và báo lại lỗi tìm được.
          </p>
          <div className="home__actions">
            <button type="button" className="btn btn--stage" onClick={onRun}>Chạy thử trực tiếp</button>
            <button type="button" className="btn btn--stage-ghost" onClick={() => onResults(1)}>Xem kết quả nghiên cứu</button>
          </div>
          <StageFlow stages={STAGES} label="Quy trình của agent" />
        </div>
      </section>

      <section className="page" aria-labelledby="home-q">
        <h2 id="home-q" className="page__title">Ba câu hỏi nghiên cứu</h2>
        <div className="questions">
          <article className="question">
            <h3 className="question__title">RQ1. AI viết kịch bản có dùng được không?</h3>
            <div className="question__bars">
              <Bar value={detailed.valid} total={detailed.total} label="Hợp lệ, yêu cầu chi tiết" />
              <Bar value={vague.valid} total={vague.total} label="Hợp lệ, yêu cầu mơ hồ" />
            </div>
            <p className="question__text">Phần lớn chạy được ngay. Nhưng chỉ {pct(detailed.observable + vague.observable, detailed.total + vague.total)} vừa chạy được vừa kiểm tra đúng kết quả cần kiểm tra.</p>
            <button type="button" className="link-btn" onClick={() => onResults(1)}>Xem kết quả RQ1</button>
          </article>
          <article className="question">
            <h3 className="question__title">RQ2. Giao diện đổi thì kịch bản còn chạy không?</h3>
            <div className="question__bars">
              <Bar value={rq2.totals.none} total={rq2.cases.length} label="Không có cơ chế phục hồi" />
              <Bar value={rq2.totals.llm} total={rq2.cases.length} label="Luật kết hợp AI" />
            </div>
            <p className="question__text">Phần luật cứu được {rq2.totals.heuristic} thay đổi, AI cứu thêm {rq2.totals.llm - rq2.totals.heuristic}. Còn {rq2.cases.length - rq2.totals.llm} ca agent thao tác nhầm phần tử mà không biết.</p>
            <button type="button" className="link-btn" onClick={() => onResults(2)}>Xem kết quả RQ2</button>
          </article>
          <article className="question">
            <h3 className="question__title">RQ3. Agent bắt được bao nhiêu lỗi?</h3>
            <div className="question__bars">
              <Bar value={rq3.sets.detailed.detected} total={rq3.sets.detailed.total} label="Yêu cầu chi tiết" />
              <Bar value={rq3.sets.vague.detected} total={rq3.sets.vague.total} label="Yêu cầu mơ hồ" />
            </div>
            <p className="question__text">Đo trên {rq3.defects.length} lỗi cài sẵn với {num(rq3.runs)} lượt chạy. Lỗi bị bỏ sót chủ yếu do kịch bản đi đúng chỗ nhưng kiểm tra chưa đúng kết quả.</p>
            <button type="button" className="link-btn" onClick={() => onResults(3)}>Xem kết quả RQ3</button>
          </article>
        </div>

        <h2 className="page__title page__title--next">Phạm vi của kết luận</h2>
        <ul className="limits">
          <li><strong>Một ứng dụng thử nghiệm.</strong> Các lỗi và các thay đổi giao diện do tác giả thiết kế, nên chưa suy rộng cho mọi trang web.</li>
          <li><strong>Một mô hình AI, {rq1.generations} lần sinh.</strong> Kết quả mô tả dữ liệu đã đo, không phải kiểm định thống kê.</li>
          <li><strong>Bộ kiểm thử đối chiếu do chính tác giả viết.</strong> Chưa có bộ của người ngoài đề tài, nên chưa kết luận agent tốt hơn hay kém hơn người.</li>
        </ul>
      </section>
    </div>
  )
}
