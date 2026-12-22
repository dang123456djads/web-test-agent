# Phụ lục kế hoạch v1.5: đổi model sinh kịch bản sang Claude

22/12/2026 · Quyết định của tác giả. **Ý kiến của giảng viên hướng dẫn: chưa ghi nhận** (khi có sẽ ghi vào `docs/PROVENANCE-ADDENDA.md`, không sửa tệp này).

## 1. Thay đổi

Model sinh kịch bản cho RQ1 (và phần sinh của RQ3) đổi từ `gemini-3.6-flash` sang `claude-opus-5-6`. Mọi phần khác của kế hoạch v1.3 và phụ lục v1.4 giữ nguyên: 10 spec, prompt `rq1-slice1-v1.4`, cách quan sát trang, validator, 3 lần sinh, định nghĩa kịch bản hợp lệ, chỉ số và quy tắc loại trừ. Phần LLM của RQ2 không thuộc phụ lục này.

**Lý do:** dịch vụ, không phải kết quả. `logout/r1` hỏng 5 lần liên tiếp (503 hoặc quá thời gian) và gói miễn phí chỉ có 20 lượt gọi/ngày.

## 2. Điều đã biết trước khi đăng ký

- Gemini (v1.3), 2/30 lượt xong: `counter/r1` có 6/6 kịch bản được chấp nhận; `login/r1` có 0/1.
- Thử nghiệm thăm dò cùng ngày, Claude trả lời trong một phiên chat đã biết dự án (`experiments/exploratory-rq1-claude/`): chi tiết 29 kịch bản, 27 hợp lệ; mơ hồ 20 kịch bản, 20 hợp lệ.
- Thử nghiệm đó cho thấy hai giới hạn của phần quan sát trang: ô hiển thị giá trị bộ đếm không có trong dữ liệu gửi cho model; selector `h2`, `h3` trùng nhiều phần tử. Cả hai **không được sửa** trước lượt chạy này.

Tác giả không đổi prompt, spec hay validator sau khi thấy các kết quả trên.

## 3. Cách chạy

| Yếu tố | Quy định |
| --- | --- |
| Đơn vị | 5 spec × 2 bộ (`detailed`, `vague`) × 3 lần = **30 lượt, chạy mới toàn bộ**; thứ tự `repeat-first` |
| Model | `claude-opus-5-6`, effort `high`; câu trả lời từ model khác bị từ chối |
| Cách gọi | Claude Code CLI (`src/llm/claude-cli-client.ts`), mỗi lượt một tiến trình mới |
| Cách ly | Prompt hệ thống của bộ sinh thay cho prompt mặc định; không công cụ, không CLAUDE.md, bộ nhớ, MCP hay thiết lập; thư mục làm việc trống; không lưu phiên |
| Đầu ra | Ép theo cùng schema như Gemini (bỏ nhãn `format: "enum"` không chuẩn); giới hạn 32 768 token |
| Lệnh | `npx ts-node scripts/rq1-claude-official.ts generate`, rồi `clean` |
| Lưu tại | `experiments/generated-rq3-v1.5-claude/` |

Khi hết hạn mức hoặc lỗi dịch vụ: ghi `invalid_quota` / `invalid_api`, chạy tiếp bằng cùng lệnh. Lượt đã xong không chạy lại, kể cả khi kết quả xấu. Mọi lần thử đều nằm trong `_runs.jsonl`.

2 lượt Gemini được giữ nguyên, báo cáo là lượt chạy dở và **không gộp** với số liệu Claude. Kịch bản của phần thăm dò không được dùng cho bất kỳ chỉ số nào.

## 4. Chỉ số RQ1

Tính riêng cho từng bộ, kèm từng lần sinh (trung bình, nhỏ nhất, lớn nhất):

1. Được chấp nhận / sinh ra.
2. Hợp lệ / được chấp nhận (PASS cả 3 lần trên trang sạch, `clean`).
3. **Thêm mới:** hợp lệ và không có cờ `outcome_unobservable` hay `weak_oracle` / được chấp nhận. Chỉ số này được thêm vì phần thăm dò cho thấy kịch bản chỉ kiểm tra `no_error` rất dễ đạt. Luôn báo cáo cạnh chỉ số 2.

Lượt chạy sạch này dùng cho RQ1. Ma trận lỗi của RQ3 chạy sau sẽ chạy lại trang sạch; nếu hai lần khác nhau thì báo cáo cả hai.

## 5. Hạn chế

- CLI không cho đặt temperature (kế hoạch cũ đặt 0) và có thể thêm một phần ngữ cảnh kỹ thuật của riêng nó ngoài prompt hệ thống.
- Kết luận chỉ áp dụng cho Claude Opus 5.6, không so sánh Claude với Gemini.
- Claude Code cũng là công cụ hỗ trợ viết mã của dự án. Các phiên sinh kịch bản được cách ly, nhưng điều này cần nêu trong báo cáo.
