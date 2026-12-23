# Thử nghiệm bổ sung phần tử hiển thị vào quan sát trang (F6, 23/12/2026)

Theo phụ lục v1.8, đăng ký trước khi gọi AI. **Thử nghiệm được thiết kế sau khi đã biết kết quả RQ3** và không thay thế kết quả chính (17/25 và 15/25). Dữ liệu: `reports/defects-v1.8-observation/`, phân tích nhãn: `reports/rq3-analysis-v1.8-observation/`. Cấu hình `baseline`, không LLM khi chạy, 3 lần lặp, 19 266 lượt chạy (thử nghiệm 7 254 + 6 786, đối chứng 2 808 + 2 418), 0 ô chập chờn.

**Trạng thái:** còn các nhãn M5? chưa quyết định (xem cuối file).

## Kết quả theo quy tắc đã đăng ký

| | Chi tiết | Mơ hồ |
| --- | --- | --- |
| Lỗi mục tiêu bắt được, lần sinh 1 · 2 · 3 | 4 · 4 · 4 (trên 4) | 2 · 2 · 2 (trên 4) |
| Kết luận | **Ủng hộ** | **Ủng hộ** |

- **H1 được ủng hộ.**
- **H2 không được xác nhận.** Quy tắc đòi kết luận của bộ mơ hồ phải thấp hơn bộ chi tiết, nhưng cả hai cùng ở mức "Ủng hộ". Bộ mơ hồ có cải thiện ít hơn (thêm 2 lỗi so với 6); đây là quan sát mô tả, không đổi kết luận trên.

## Chỉ số phụ

| | Chi tiết: v1.5 → thử nghiệm | Mơ hồ: v1.5 → thử nghiệm |
| --- | --- | --- |
| Lỗi phát hiện trên 25 | 17 → 23 | 15 → 17 |
| Từng lần sinh | 17 · 17 · 17 → 23 · 23 · 23 | 15 · 15 · 15 → 17 · 17 · 16 |
| Lỗi bị mất (hợp ba lần sinh) | 0 | 0 |
| Kịch bản hợp lệ | 65/93 → 78/93 | 82/85 → 82/87 |
| Báo động giả | 28/93 → 15/93 | 3/85 → 5/87 |
| Kịch bản kiểm tra phần tử mới | 0 → 51 | 0 → 15 |
| Cờ `outcome_unobservable` | 51 → 39 | 52 → 54 |

- **Bắt thêm, chi tiết:** `counter_decrement_noop`, `counter_increment_by_two`, `counter_not_reset_on_logout`, `page_indicator_stale` (mục tiêu); `settings_back_noop`, `profile_link_dead` (ngoài mục tiêu).
- **Bắt thêm, mơ hồ:** `counter_decrement_noop`, `counter_increment_by_two`.
- **Đối chứng đồng thời** (`counter`, `navigation`) không bắt được lỗi mục tiêu nào và không ghi nhận trôi so với v1.5; số kịch bản hợp lệ ở bộ chi tiết giống v1.5 (18/36).

## Lỗi vẫn bỏ sót

| | Chi tiết (2) | Mơ hồ (8) |
| --- | --- | --- |
| M2 kiểm tra yếu | 0 | 6 |
| M5b thiếu trường hợp con | 1 (`enter_key_ignored`) | 0 |
| M5? chờ quyết định | 1 (`password_prefix_match`) | 2 (`wrong_error_text`, `enter_key_ignored`) |

`password_prefix_match` ở lần sinh 3 của bộ mơ hồ cũng mang nhãn M5? (chỉ ở mức từng lần sinh).

## Giới hạn

- Một ứng dụng nhỏ, chỉ thêm 3 phần tử, 4 lỗi mục tiêu chọn sau khi biết kết quả. Không dùng mức cải thiện này để ước lượng cho ứng dụng khác.
- Ba spec `login`, `logout`, `role-selection` chỉ có đối chứng lịch sử, nên so sánh yếu hơn.
- DDR bộ chi tiết vẫn bị thổi phồng vì yêu cầu nêu sẵn kết quả mong đợi (kế hoạch, mục 6.1).
- Chỉ mô tả, không kiểm định thống kê.
