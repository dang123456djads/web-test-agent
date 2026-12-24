# 🤖 web-test-agent

> **Nghiên cứu khoa học**: "Nghiên cứu và xây dựng AI Agent hỗ trợ kiểm thử ứng dụng Web"

Hệ thống AI Agent khám phá, sinh kịch bản kiểm thử và thực thi kiểm thử ứng dụng Web.
Nhập một yêu cầu bằng tiếng Việt: agent viết kịch bản, chạy trên trình duyệt thật, tìm lại phần tử khi giao diện thay đổi và báo kết quả từng bước.

![Trang giới thiệu của Web Test Agent](docs/ui/readme-home.png)

Hiện trạng từng phần: [`docs/IMPLEMENTATION-STATUS.md`](docs/IMPLEMENTATION-STATUS.md).

## ▶️ Chạy nhanh

Cần Node.js ≥ 20. Cài một lần, trong thư mục `web-test-agent`:

```bash
npm ci
npm ci --prefix web
npx playwright install chromium
```

Mỗi lần dùng, chạy một lệnh:

```bash
npm start
```

Trên Windows có thể bấm đúp vào `start.cmd` ở thư mục gốc. Lệnh này build giao diện, mở máy chủ và mở trình duyệt tại http://localhost:3001. Chỉ máy đang chạy truy cập được. Nhấn Ctrl+C để dừng.

- Không cần AI: chế độ "Chỉ thư viện" và "Sinh bằng luật".
- Đổi cổng: đặt biến môi trường `PORT`. Không tự mở trình duyệt: `npm start -- --no-open`.

---

## 📐 Tech Stack

- **Ngôn ngữ & Runtime**: TypeScript 5.x, Node.js ≥ 20 (`engines` trong `package.json`)
- **Browser Automation**: Playwright
- **LLM**: Claude qua Claude Code CLI, hoặc Gemini qua package npm @google/generative-ai (xem [Chọn AI](#-chọn-ai))
- **Thư viện**: Zod, better-sqlite3, pino; test bằng Jest + ts-jest
- **Dashboard**: Express 5 ([`src/server/`](src/server/)) + React / Vite ([`web/`](web/))

---

## 🔄 Pipeline và hiện trạng

`Planner` > `Explorer` > `Test Generator` > `Grounding` > `Executor` > `Observer` > `Evaluator` > `Self-Healing` > `Reporter`

- **Planner**: nằm ở [`src/agent/planner.ts`](src/agent/planner.ts) (agent dùng LLM) và [`src/server/command-planner.ts`](src/server/command-planner.ts) (dashboard: ghép lệnh với thư viện kịch bản theo từ khoá, chỉ gọi LLM khi cần sinh test).
- **Explorer** ([`src/explorer/`](src/explorer/)): khám phá trạng thái bằng BFS và crawler site map ([`src/explorer/sitemap/`](src/explorer/sitemap/)) ghi lại trang, form, ô nhập và nút (`npm run explore -- --url <url>`).
- **Test Generator** ([`src/generator/`](src/generator/)): sinh kịch bản từ đặc tả yêu cầu bằng LLM, có validator; chuyển kết quả chạy của agent thành test case; bộ sinh test từ site map nằm ở [`src/product-gen/`](src/product-gen/).
- **Grounding** ([`src/grounding/`](src/grounding/)): ánh xạ mô tả tự nhiên thành Playwright locator, có LLM fallback.
- **Executor** ([`src/executor/`](src/executor/)): thực thi hành động qua Playwright.
- **Observer** ([`src/observer/`](src/observer/)): thu thập DOM, console và network (dựa trên DOM, không phân tích ảnh).
- **Evaluator** ([`src/evaluator/`](src/evaluator/)): đánh giá theo luật (rule-based). Chưa có phần đánh giá ngữ nghĩa bằng LLM: kết luận đạt hay lỗi của kịch bản kiểm thử do luật quyết định. Riêng agent tự hành ([`src/agent/`](src/agent/)) dừng khi AI cho rằng đã đạt mục tiêu.
- **Self-Healing** ([`src/healing/`](src/healing/)): tự sửa locator khi giao diện thay đổi.
- **Reporter** ([`src/report-v2/`](src/report-v2/), báo cáo cũ ở [`src/reporter/`](src/reporter/)): báo cáo HTML, JSON và JUnit.

Chưa có một bộ điều phối chung cho cả chuỗi: dashboard ([`src/server/runner.ts`](src/server/runner.ts)) và các công cụ chạy thử nghiệm tự nối các bước trên.

---

## 🤖 Chọn AI

Các chế độ "AI sinh test" và "AI sinh nâng cao" cần một trong hai AI. Trên giao diện, chọn ở mục "AI sử dụng"; hệ thống không tự đổi từ AI này sang AI kia.

| AI | Cần có | Mã nguồn |
|---|---|---|
| Claude (`claude-opus-5-6`) | [Claude Code](https://code.claude.com) đã cài và đã đăng nhập (`claude auth login`); không cần khoá API, tính vào hạn mức gói đang dùng | [`src/llm/claude-cli-client.ts`](src/llm/claude-cli-client.ts) |
| Gemini (mặc định `gemini-3.6-flash`, đổi bằng `GEMINI_MODEL`) | `GEMINI_API_KEY` trong file `.env`, tạo từ [`.env.example`](.env.example) | [`src/llm/gemini-client.ts`](src/llm/gemini-client.ts) |

Với "AI sinh test", nên ghi kết quả mong đợi ngay trong lệnh, ví dụ "bấm + một lần thì bộ đếm hiện 1". Kịch bản có kết quả mong đợi mà trang không hiển thị và người dùng cũng không nêu sẽ bị loại.

---

## 🚀 Lệnh cho người phát triển

### 1. Build & kiểm tra kiểu
```bash
npm run build
npm run typecheck
```

### 2. Chạy kiểm thử
```bash
npm test
npm run test:unit
npm run test:e2e
npm run test:safety
```

### 3. Dòng lệnh (CLI)
```bash
npm run run:command -- --url <url> --command "Kiểm thử trang Login" --mode library
npm run explore -- --url <url>
```
`--mode library` không gọi LLM; với chế độ có gọi, thêm `--llm claude` hoặc `--llm gemini` (mặc định Gemini). Thêm `--db <file>` và `--reports <dir>` để không ghi vào `data/agent.db` và `reports/`.

---

## 🖥️ Giao diện web

![Một lượt kiểm thử trên trang demo](docs/ui/readme-run.png)

![Trang kết quả nghiên cứu](docs/ui/readme-results.png)

- **Dùng bình thường**: `npm start` (một địa chỉ, cổng 3001).
- **Trình diễn khi bảo vệ**: `npm run demo` (cổng 3002, lịch sử riêng, không cần mạng hay AI). Kịch bản, cách kiểm tra trước và video dự phòng: [`docs/DEMO.md`](docs/DEMO.md).
- **Khi sửa giao diện**: chạy `npm run dashboard` (API, cổng 3001) và `npm run web` (Vite tự nạp lại, cổng 5173) trong hai cửa sổ.
- **Chụp lại ảnh trong README**: `npm run web:build`, rồi `npx ts-node scripts/ui-screenshots.ts readme` (chạy thư viện kịch bản, không gọi AI).

---

## 🛡️ Lớp an toàn (Safety Layer)

- **Tài liệu & code**: [`docs/safety.md`](docs/safety.md), [`src/safety/`](src/safety/).
- **Ngân sách**: giới hạn số thao tác, số lần gọi LLM và thời gian chạy (`SafetyGuard`).
- **Phân loại hành động**: chặn 5 nhóm rủi ro (destructive, payment, account, publish, download).
- **Mạng**: chặn điều hướng ra ngoài origin được phép, kể cả redirect. Với mọi site không phải "own site" (không có trong `allowedFileDirs` hay `ownOrigins`), mạng ở chế độ chỉ đọc (`readOnlyNetwork`): mọi request ghi (POST/PUT/DELETE…) bị chặn.
- **Origin được phép**: [`docs/origin-allowlist.json`](docs/origin-allowlist.json), gồm [`demo-site/`](demo-site/), localhost, 127.0.0.1 và practicetestautomation.com.

---

## 📚 Tài liệu nghiên cứu

- **RQ1** (sinh kịch bản từ yêu cầu): system prompt và hash tại [`docs/prompts/README.md`](docs/prompts/README.md).
- **RQ2** (độ bền locator khi giao diện thay đổi): [`docs/ui_mutations.md`](docs/ui_mutations.md). Chạy `npm run mutations`; kiểm thử `npm run test:mutations`.
- **RQ3** (phát hiện lỗi cài sẵn): [`docs/seeded_defects.md`](docs/seeded_defects.md) và kế hoạch phân tích đăng ký trước [`docs/rq3-analysis-plan.md`](docs/rq3-analysis-plan.md). Chạy `npm run defects`, `npm run rq3:analyze`, `npm run test:defects`.
  - ⚠️ `npm run rq3:generate` **gọi Gemini thật** (tốn quota) và chỉ chạy theo đúng quy trình trong kế hoạch phân tích.
- **Chạy lại nghiên cứu để kiểm tra**, không cần AI: [`docs/TAI-LAP.md`](docs/TAI-LAP.md).
- Ghi chú nguồn gốc dữ liệu: [`docs/PROVENANCE-ADDENDA.md`](docs/PROVENANCE-ADDENDA.md).

---

## 📄 License

MIT – Đề tài nghiên cứu khoa học, không dùng cho mục đích thương mại.
