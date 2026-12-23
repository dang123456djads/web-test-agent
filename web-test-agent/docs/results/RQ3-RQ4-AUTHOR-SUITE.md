# RQ3 và RQ4: đặt agent cạnh bộ test do tác giả viết (23/12/2026)

Theo phụ lục v1.4, v1.6 và v1.9 (gồm mục 7). 10 file test đã đóng băng, 25 lỗi, 25 thay đổi giao diện (2 thay đổi vô hại), lặp 3 lần, không LLM. Dữ liệu: `experiments/baseline-results-v1.9-rerun/`. Kết quả của agent lấy từ `RQ3-CLAUDE.md` và `RQ2-CLAUDE.md`.

**Tác giả biết trước danh sách lỗi và có dùng AI để sửa lỗi code.** Chỉ mô tả hai bên khác nhau ở đâu. **Không kết luận agent hơn, kém hay ngang bộ này hoặc con người.**

## RQ3: lỗi phát hiện trên 25

| | Bộ test do tác giả viết | Agent (RQ3 chính) |
| --- | --- | --- |
| Từ yêu cầu chi tiết | 23/25 (5 file) | 17/25 |
| Từ yêu cầu mơ hồ | 18/25 (5 file) | 15/25 |
| Cả 10 file (chỉ số gốc của v1.4) | 23/25 | – |
| Hợp lệ trên trang sạch | 10/10 file | 65/93 và 82/85 kịch bản |
| Ô chập chờn | 0 | 0 |

**Lỗi hai bên khác nhau:**

| | Chỉ bộ của tác giả bắt được | Chỉ agent bắt được |
| --- | --- | --- |
| Chi tiết | `enter_key_ignored`, `counter_decrement_noop`, `counter_increment_by_two`, `counter_not_reset_on_logout`, `page_indicator_stale`, `settings_back_noop`, `profile_link_dead` | `success_with_error_toast` |
| Mơ hồ | `wrong_error_text`, `role_message_hidden`, `counter_decrement_noop`, `counter_increment_by_two`, `counter_not_reset_on_logout`, `role_message_wrong_value`, `no_hash_after_login`, `settings_back_noop` | `empty_password_accepted`, `email_not_checked`, `password_not_checked`, `password_prefix_match`, `success_with_error_toast` |

- Ở yêu cầu chi tiết, 6 trong 7 lỗi chỉ bộ của tác giả bắt được cần kiểm tra bộ đếm hoặc điều hướng. Đó cũng đúng là 6 lỗi agent bắt thêm khi được thấy phần tử hiển thị (`RQ3-OBSERVATION.md`).
- Ở yêu cầu mơ hồ, agent thử nhiều cách nhập sai hơn; bộ của tác giả kiểm tra nội dung hiển thị nhiều hơn.
- Cả 10 file của tác giả bỏ sót `password_prefix_match` và `success_with_error_toast`.

## RQ4: thay đổi giao diện cần người sửa, trên 23

| | Cần người sửa |
| --- | --- |
| Bộ test do tác giả viết | 7/23 |
| Agent, tự phục hồi bằng luật | 9/23 |
| Agent, có thêm Claude | 3/23 |

| So với bộ của tác giả | Chỉ bộ của tác giả cần sửa | Chỉ agent cần sửa |
| --- | --- | --- |
| Agent dùng luật | `about_link_text_changed`, `aria_label_changed` | `select_id_renamed`, `inputs_reordered`, `nav_links_reordered`, `decoy_takes_old_id` |
| Agent có Claude | cả 7: `btn_text_and_aria_changed`, `about_link_text_changed`, `logout_text_changed`, `aria_label_changed`, `decoy_duplicate_login_btn`, `login_btn_rewritten`, `email_rewritten` | `inputs_reordered`, `nav_links_reordered`, `decoy_takes_old_id` |

**Hai bên tìm phần tử khác nhau, nên đây không phải phép đo riêng tác dụng của tự phục hồi.** Bộ của tác giả tìm theo tên hiển thị (`getByRole`, `getByLabel`), nên không hỏng khi đổi `id` hay thứ tự nhưng hỏng khi đổi chữ. Kịch bản RQ2 của agent tìm theo mã phần tử và hỏng ở cả 23/23 thay đổi khi tắt tự phục hồi. Hai thay đổi vô hại không làm hỏng file nào.

## Lượt chạy đầu có lỗi đo

Lượt đầu cho 14/25 (chi tiết), 18/25 (mơ hồ), 19/25 (cả 10 file) và 7/23. Công cụ làm mất lỗi khi test mở lại trang (`experiments/baseline-results-v1.9/LUU-Y.md`). Công cụ được sửa và lượt chạy lại được đăng ký sau khi đã thấy các số này. Ở lượt chạy lại, 8 file không mở lại trang cho kết quả giống hệt lượt đầu; mọi khác biệt nằm ở `demo-site-login` và `demo-site-counter`.

## Giới hạn

- Người viết biết trước lỗi, thay đổi giao diện và các điểm agent bỏ sót, nên kết quả của bộ này nhiều khả năng cao hơn một người viết độc lập. Mức chênh không đo được.
- Không có phép so sánh giữa AI và cách làm thủ công, vì AI có tham gia sửa code.
- Một ứng dụng, một người viết, 10 file so với 178 kịch bản của agent. Số file và số kịch bản không so trực tiếp được.
- Đối chứng độc lập theo kế hoạch v1.3 vẫn chưa có.
