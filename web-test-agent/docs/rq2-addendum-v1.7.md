# Phụ lục kế hoạch v1.7: RQ2 dùng Claude cho phần LLM

22/12/2026 · Quyết định của tác giả, không qua ý kiến giảng viên. Đăng ký trước mọi lượt RQ2 có Claude.

## 1. Thay đổi

Phần LLM dự phòng của RQ2 (định vị và tự phục hồi) đổi từ Gemini sang `claude-opus-5-6`, để cả nghiên cứu dùng một model. Giữ nguyên: 25 thay đổi giao diện (23 làm hỏng, 2 đối chứng), prompt, ngưỡng 0,75, các hằng số, trình chạy và cách tính.

**Lý do:** dịch vụ và hạn mức của Gemini (20 lượt/ngày không đủ cho 2 lần lặp), và tính nhất quán với RQ1. Không dựa trên kết quả.

## 2. Điều đã biết trước khi đăng ký

| Điều kiện | Phục hồi | Số lần lặp |
| --- | --- | --- |
| Không có cơ chế | 0/23 | 3 |
| Heuristic, không LLM | 14/23 | 3, giống nhau hoàn toàn |
| Có Gemini | 20/23 (6 thay đổi nhờ LLM) | 1 |

3 thay đổi chưa phục hồi (`inputs_reordered`, `nav_links_reordered`, `decoy_takes_old_id`) đều thuộc loại locator cũ khớp nhầm phần tử khác. Khi đó không có bước nào báo hỏng nên phần tự phục hồi, gồm cả LLM, có thể không được gọi. Vì vậy **mức cao nhất dự kiến là 20/23 với bất kỳ LLM nào**, và RQ2 không dùng để so Claude với Gemini.

## 3. Cách chạy

| Yếu tố | Quy định |
| --- | --- |
| Cấu hình | `grounding-only` và `full-agent`, mỗi cấu hình 25 thay đổi × 3 lần = 150 lượt |
| Model | `claude-opus-5-6`, effort `high`, gọi qua CLI cách ly như phụ lục v1.5 (mỗi câu hỏi một phiên trống) |
| Lệnh | `npx ts-node scripts/rq2-claude-official.ts run` |
| Lưu tại | `reports/mutations-v1.7-claude/`, kèm nguyên văn mọi câu hỏi và trả lời (`_llm-calls.jsonl`) |
| Điều kiện máy | Chạy sau khi ma trận RQ3 xong, không chạy cùng phép đo khác |

Hết hạn mức giữa chừng: chương trình dừng và không ghi báo cáo; chạy lại **toàn bộ** 3 lần khi có hạn mức, và báo cáo rằng đã có lượt dở dang. Lỗi dịch vụ ở một câu hỏi được chương trình ghi là `llm_error`. Kết quả hoàn chỉnh đầu tiên là kết quả chính thức, kể cả khi xấu.

## 4. Chỉ số

1. Số thay đổi phục hồi được trên 23, từng lần lặp và số ca chập chờn.
2. Số lần sửa nhầm phần tử (`unsafe heals`).
3. Số thay đổi phục hồi nhờ LLM, so với heuristic.
4. Hai đối chứng phải đạt cả 3 lần.

Kết quả Gemini 20/23 (1 lần) được báo cáo riêng, không gộp. Số "agent có LLM" của RQ4 (phụ lục v1.6) lấy từ lượt chạy này.

## 5. Hạn chế

- Không đặt được temperature (bản cũ đặt 0).
- Các thay đổi giao diện do tác giả thiết kế, trên một ứng dụng.
- Số ca cần đến LLM ít (6 theo lượt Gemini), nên kết luận về phần LLM chỉ mang tính mô tả.
