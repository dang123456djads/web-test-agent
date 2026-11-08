# 🤖 web-test-agent

> **Nghiên cứu khoa học**: "Nghiên cứu và xây dựng AI Agent hỗ trợ kiểm thử ứng dụng Web"

Hệ thống AI Agent khám phá, sinh kịch bản kiểm thử và thực thi kiểm thử ứng dụng Web.
LLM: Gemini ([`src/llm/gemini-client.ts`](src/llm/gemini-client.ts), model mặc định `gemini-3.6-flash`, đổi bằng biến môi trường `GEMINI_MODEL`). Trình duyệt: Playwright.

Status: see [docs/](docs/) (đặc biệt [`docs/IMPLEMENTATION-STATUS.md`](docs/IMPLEMENTATION-STATUS.md)) and [CLAUDE.md](../CLAUDE.md).

---

## 📐 Tech Stack

- **Ngôn ngữ & Runtime**: TypeScript 5.x, Node.js ≥ 20 (`engines` trong `package.json`)
- **Browser Automation**: Playwright
- **LLM**: Gemini qua package npm @google/generative-ai
- **Thư viện**: Zod, better-sqlite3, pino; test bằng Jest + ts-jest
- **Dashboard**: Express 5 ([`src/server/`](src/server/)) + React / Vite ([`web/`](web/))

---

## 🔄 Pipeline và hiện trạng

`Planner` > `Explorer` > `Test Generator` > `Grounding` > `Executor` > `Observer` > `Evaluator` > `Self-Healing` > `Reporter`

- **Planner**: [`src/planner/planner.ts`](src/planner/planner.ts) mới là khung (TODO). Lập kế hoạch thực tế nằm ở [`src/agent/planner.ts`](src/agent/planner.ts) (agent dùng LLM) và [`src/server/command-planner.ts`](src/server/command-planner.ts) (dashboard: ghép lệnh với thư viện kịch bản theo từ khoá, chỉ gọi LLM khi cần sinh test).
- **Explorer** ([`src/explorer/`](src/explorer/)): khám phá trạng thái bằng BFS và crawler site map ([`src/explorer/sitemap/`](src/explorer/sitemap/)) ghi lại trang, form, ô nhập và nút (`npm run explore -- --url <url>`).
- **Test Generator** ([`src/generator/`](src/generator/)): sinh kịch bản từ đặc tả yêu cầu bằng LLM, có validator; chuyển kết quả chạy của agent thành test case; bộ sinh test từ site map nằm ở [`src/product-gen/`](src/product-gen/).
- **Grounding** ([`src/grounding/`](src/grounding/)): ánh xạ mô tả tự nhiên thành Playwright locator, có LLM fallback.
- **Executor** ([`src/executor/`](src/executor/)): thực thi hành động qua Playwright.
- **Observer** ([`src/observer/`](src/observer/)): thu thập DOM, console và network (dựa trên DOM, không phân tích ảnh).
- **Evaluator** ([`src/evaluator/`](src/evaluator/)): đánh giá theo luật (rule-based). Phần đánh giá ngữ nghĩa bằng LLM ([`src/evaluator/semantic-evaluator.ts`](src/evaluator/semantic-evaluator.ts)) còn là TODO.
- **Self-Healing** ([`src/healing/`](src/healing/)): tự sửa locator khi giao diện thay đổi.
- **Reporter** ([`src/report-v2/`](src/report-v2/), báo cáo cũ ở [`src/reporter/`](src/reporter/)): báo cáo HTML, JSON và JUnit.

---

## 🚀 Cài đặt & Chạy

### 1. Cài dependencies và trình duyệt
```bash
npm ci
npx playwright install chromium
```

### 2. Cấu hình môi trường
Tạo file môi trường từ template [`.env.example`](.env.example) (chỉ cần cho các chế độ gọi LLM):
```bash
cp .env.example .env
```

### 3. Build & kiểm tra kiểu
```bash
npm run build
npm run typecheck
```

### 4. Chạy kiểm thử
```bash
npm test
npm run test:unit
npm run test:e2e
npm run test:safety
```

### 5. Dòng lệnh (CLI)
```bash
npm run run:command -- --url <url> --command "Kiểm thử trang Login" --mode library
npm run explore -- --url <url>
```
`--mode library` không gọi LLM. Thêm `--db <file>` và `--reports <dir>` để không ghi vào `data/agent.db` và `reports/`.

---

## 🖥️ Web Dashboard

- **API** ([`src/server/`](src/server/), cổng 3001): `npm run dashboard`
- **Giao diện** ([`web/`](web/), cổng 5173 mặc định của Vite): `npm run web`
- **Build giao diện**: `npm run web:build`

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
- Ghi chú nguồn gốc dữ liệu: [`docs/PROVENANCE-ADDENDA.md`](docs/PROVENANCE-ADDENDA.md).

---

## 📄 License

MIT – Đề tài nghiên cứu khoa học, không dùng cho mục đích thương mại.
