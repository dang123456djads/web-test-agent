# Phase 3b – Giới hạn an toàn khi agent tự hành động

Điều kiện tiên quyết cho Autonomous Mode (Phase 3): agent tự crawl và tự bấm trên **site thật**, nên phải có
giới hạn rõ ràng và có thể kiểm chứng được. Code nằm ở [`src/safety/`](../src/safety/).

## Ba lớp bảo vệ

| Lớp | Cơ chế | Mặc định |
|---|---|---|
| **Ngân sách** | số hành động, số lần gọi LLM, thời gian chạy. Hết ngân sách thì guard *halt* và Agent/Explorer dừng với lý do `budget_exhausted` | 200 hành động · 50 lần gọi LLM · 10 phút |
| **Hành động** | trước mỗi `click` / `Enter` / `navigate`, đọc **phần tử thật trên trang** (text, aria-label, title, value, id, name, href, nhãn nút submit của form cha) rồi phân loại rủi ro | chặn cả 5 nhóm |
| **Mạng** | `context.route` (bao cả popup): chặn điều hướng main-frame ra ngoài origin cho phép, và chặn request ghi (không phải GET) sang origin khác | bật; chế độ `readOnlyNetwork` chặn cả POST cùng origin |

Năm nhóm rủi ro, nhận diện cả tiếng Anh và tiếng Việt. Dấu được bỏ trước khi so khớp, nên "Xóa", "Xoá" và
"xoa" đều khớp:

| Nhóm | Ví dụ |
|---|---|
| destructive | Delete, Remove, Xóa, Gỡ bỏ, Hủy đơn hàng, Cancel subscription |
| payment | Pay, Checkout, Place order, Thanh toán, Đặt hàng, Nạp tiền |
| account | Sign up, Register, Delete account, Change password, Đăng ký, Đổi mật khẩu |
| publish | Send, Post, Publish, Comment, Gửi, Đăng bài, Bình luận. Chỉ áp dụng cho nút submit, **không** áp dụng cho link điều hướng |
| download | thuộc tính `download`, Download, Tải xuống |

Nguyên tắc **fail-closed**: nút vô hại như "Remove filter" cũng bị chặn. Muốn cho phép thì whitelist bằng
`allowLabels: [/^remove filter$/]`. Pattern so trên nhãn đã chuẩn hoá: chữ thường, không dấu.

Hành động bị chặn **không chạm vào trang**. Executor trả về `status: "skipped"` kèm lý do, nên Agent ghi bước
đó là thất bại và Planner thấy được lý do ở bước sau.

## Cách dùng

```ts
const guard = new SafetyGuard({ startUrl, maxActions: 100, maxLlmCalls: 20, maxDurationMs: 5 * 60_000 });
const executor = new GuardedExecutor(guard, { timeoutMs: 10_000 });
const planner = new Planner(new BudgetedLlmClient(geminiClient, guard));

// Explorer tự gắn network guard khi bắt đầu và gỡ ra khi kết thúc
const exploration = await new BfsExplorer(observer, grounding, executor, { safetyGuard: guard }).explore(page, startUrl);
// Agent không tự gắn network guard: người gọi phải gọi attach trước khi chạy
await guard.attach(page);
const run = await new Agent(observer, planner, grounding, executor, { safetyGuard: guard }).run(goal, page);

run.terminationReason;      // 'budget_exhausted' khi hết ngân sách
run.safety?.violations;     // mọi hành động, điều hướng và request đã bị chặn
exploration.stopReason;     // 'frontier_exhausted' | 'max_states' | 'budget_exhausted'
```

## Dashboard: origin được phép và lớp an toàn

API dashboard (`POST /api/runs`) chỉ khởi chạy với URL mà
[`src/safety/origin-policy.ts`](../src/safety/origin-policy.ts) cho phép. Danh sách nằm ở
[`docs/origin-allowlist.json`](origin-allowlist.json):

- trang `file://` nằm trong `demo-site/` của dự án,
- `http(s)://localhost` và `http(s)://127.0.0.1` với mọi cổng,
- `https://practicetestautomation.com`.

Có thể thêm origin vào file trên hoặc vào biến môi trường `DASHBOARD_EXTRA_ORIGINS` (các origin cách nhau
bằng dấu phẩy). Origin khác bị trả về HTTP 403 kèm thông báo lý do. Riêng trường hợp request gửi
`allowExternal: true` **và** file đặt `allowExternalOverride: true` (mặc định là `false`) thì được chạy.
Giao diện không có cách nào gửi `allowExternal`.

Mọi lượt chạy, dù test lấy từ thư viện hay do LLM sinh, đều đi qua lớp an toàn:

- Một `SafetyGuard` cho cả lượt, áp ngân sách cho số hành động, số lời gọi LLM và thời gian.
- Mọi bước đều chạy qua `GuardedExecutor`.
- Lời gọi LLM khi sinh test và khi grounding đều đi qua `BudgetedLlmClient`.
- Network guard được gắn trước khi tải trang.
- `readOnlyNetwork` bật cho mọi đích không phải site của chính dự án. Site của dự án gồm file trong
  `demo-site/` và các origin liệt kê trong `ownOrigins` của `docs/origin-allowlist.json` (mặc định rỗng,
  ví dụ `"http://localhost:4000"`). `ownOrigins` không mở rộng danh sách cho phép: origin đó vẫn phải có
  trong `allowedOrigins`.

## Kiểm chứng

`npm run test:safety` chạy unit test của bộ phân loại, ngân sách và origin, cùng e2e trên Chromium với
[`tests/fixtures/safety-site.html`](../tests/fixtures/safety-site.html). Mỗi handler nguy hiểm trên trang
fixture đều báo về `window.__risky`. Các test chứng minh rằng Explorer và Agent có guard **không bao giờ**
kích hoạt handler nào trong số đó, và không request nào bị chặn rời khỏi trình duyệt.

## Giới hạn đã biết

- Phân loại dựa trên nhãn, nên một nút nguy hiểm mà nhãn trung tính (ví dụ "OK" trong hộp thoại xác nhận xoá)
  vẫn lọt qua. Lớp mạng giảm thiểu được rủi ro này khi request ghi đi sang origin khác, hoặc khi bật
  `readOnlyNetwork`.
- Chặn điều hướng chỉ áp dụng cho main frame. Iframe vẫn tải được nội dung từ origin khác bằng request GET.
- Trang `file://` được coi là một origin duy nhất.
