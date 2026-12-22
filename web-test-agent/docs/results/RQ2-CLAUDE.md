# RQ2: phục hồi khi giao diện thay đổi, phần LLM dùng Claude (22/12/2026)

Đăng ký trước ở `docs/rq2-addendum-v1.7.md` (commit `b8ea121`). Model `claude-opus-5-6`, effort `high`. Đủ 150/150 lượt trong một lần chạy, 36 lượt gọi model, không lượt nào lỗi. Dữ liệu gốc: `reports/mutations-v1.7-claude/`.

## Kết quả

| Điều kiện | Phục hồi | Số lần lặp | Ca chập chờn | Nguồn |
| --- | --- | --- | --- | --- |
| Không có cơ chế | 0/23 (0%) | 3 | 0 | `reports/mutations/` |
| Heuristic, không LLM | 14/23 (60,9%) | 3 | 0 | `reports/mutations/` |
| **Heuristic + Claude** | **20/23 (87,0%)** | 3 | 0 | `reports/mutations-v1.7-claude/` |
| Heuristic + Gemini (báo cáo riêng, không gộp) | 20/23 (87,0%) | 1 | không đo được | `reports/mutations/` |

`grounding-only` và `full-agent` cho kết quả như nhau. Hai đối chứng đạt cả 3 lần ở cả hai cấu hình.

| Loại hỏng | Heuristic + Claude |
| --- | --- |
| Locator cũ không còn khớp phần tử nào | 19/19 |
| Locator cũ khớp nhiều phần tử | 1/1 |
| Locator cũ khớp nhầm phần tử khác | **0/3** |

## Phần đóng góp của LLM

LLM được gọi ở đúng 6 thay đổi, mỗi thay đổi 1 lần gọi trong mỗi lượt, và cả 6 đều phục hồi: `select_id_renamed`, `btn_text_and_aria_changed`, `logout_text_changed`, `decoy_duplicate_login_btn`, `login_btn_rewritten`, `email_rewritten`. Với cùng một thay đổi, Claude luôn chọn cùng một phần tử.

Độ tin cậy thấp nhất là 0,80 (`email_rewritten`), sát ngưỡng 0,75. Ca này có thể đổi kết quả nếu ngưỡng cao hơn.

## Ba ca không phục hồi

`inputs_reordered`, `nav_links_reordered`, `decoy_takes_old_id`: locator cũ vẫn tìm thấy một phần tử, nhưng là phần tử sai. Không bước nào báo hỏng nên heuristic và LLM đều không được gọi (0 lượt gọi). Kịch bản chỉ thất bại ở assertion cuối. Đây là giới hạn của cách phát hiện hỏng, không phải của model; phụ lục đã dự đoán trước.

## Cách đọc và giới hạn

- Số lần sửa nhầm (`unsafe heals`) là 0. Chỉ số này chỉ đếm ca tự phục hồi báo thành công mà kịch bản vẫn thất bại, nên **không** bao gồm 3 ca khớp nhầm phần tử ở trên. Với `grounding-only`, nó luôn bằng 0 vì cấu hình này không có bước tự phục hồi.
- Claude và Gemini cùng đạt 20/23, tức mức cao nhất mà thiết kế này cho phép. Không dùng kết quả để so hai model.
- Không có ca chập chờn qua 3 lần lặp không có nghĩa là model tất định; mỗi thay đổi chỉ có 6 câu trả lời.
- 23 thay đổi do tác giả thiết kế, trên một ứng dụng; 6 ca cần LLM là quá ít để suy rộng.
