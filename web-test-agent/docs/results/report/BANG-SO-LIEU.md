# Bảng và biểu đồ cho báo cáo

File này do `node tools/analysis/report-tables.js` tạo ra; không sửa tay. Mọi số được tính lại từ từng lượt chạy trong dữ liệu gốc. Nguồn từng số: [TRUY-VET.md](TRUY-VET.md). Mỗi bảng có một file CSV trong `bang/`, mỗi hình có bản SVG và PNG trong `hinh/`.

Một ứng dụng thử nghiệm tự xây dựng, một mô hình (`claude-opus-5-6`), 3 lần sinh, 25 lỗi cài sẵn, 23 thay đổi giao diện. Kết quả của Gemini không được gộp vào đây.

## RQ1. Sinh kịch bản từ yêu cầu

**Bảng 1. Kết quả sinh kịch bản**

| Chỉ số | Yêu cầu chi tiết | Yêu cầu mơ hồ |
| --- | --- | --- |
| Kịch bản sinh ra (5 chức năng × 3 lần sinh) | 93 | 85 |
| Bộ luật kiểm định chấp nhận | 93/93 (100,0%) | 85/85 (100,0%) |
| Hợp lệ: đạt cả 3 lần trên trang sạch | 65/93 (69,9%) | 82/85 (96,5%) |
| – từng lần sinh: trung bình (nhỏ nhất – lớn nhất) | 69,9% (67,7 – 71,0) | 96,5% (96,3 – 96,7) |
| Hợp lệ và kiểm tra được kết quả | 36/93 (38,7%) | 33/85 (38,8%) |
| Lượt gọi mô hình | 15 | 15 |
| Thời gian mỗi lượt gọi, giây: trung bình (nhỏ nhất – lớn nhất) | 32,1 (22,8 – 42,4) | 21,4 (14,1 – 27,3) |

*Đọc cho đúng:* Tỉ lệ hợp lệ cao hơn ở yêu cầu mơ hồ không có nghĩa là kịch bản tốt hơn: kiểm tra ít thì ít sai. Chỉ số "kiểm tra được kết quả" là mức thấp nhất. Ba lần sinh rất giống nhau nên khoảng nhỏ nhất – lớn nhất không phải khoảng tin cậy.

*Nguồn:* `rq1.detailed`, `rq1.vague`

**Bảng 2. Kịch bản hợp lệ theo chức năng**

| Chức năng | Yêu cầu chi tiết | Yêu cầu mơ hồ |
| --- | --- | --- |
| Bộ đếm | 18/18 (0) | 11/11 (0) |
| Đăng nhập | 15/21 (15) | 27/27 (21) |
| Đăng xuất | 14/18 (9) | 15/15 (6) |
| Điều hướng | 0/18 (0) | 21/21 (6) |
| Chọn vai trò | 18/18 (12) | 8/11 (0) |

*Đọc cho đúng:* Số trong ngoặc là số kịch bản hợp lệ và kiểm tra được kết quả.

*Nguồn:* `rq1.detailed`, `rq1.vague`

![Kịch bản do AI sinh ra theo chức năng và loại yêu cầu (RQ1). Mỗi con số là hợp lệ trên tổng số.](hinh/hinh-1-rq1-kich-ban.svg)

**Hình 1.** Kịch bản do AI sinh ra theo chức năng và loại yêu cầu (RQ1). Mỗi con số là hợp lệ trên tổng số.

## RQ2. Tự phục hồi khi giao diện thay đổi

**Bảng 3. Số thay đổi được phục hồi**

| Điều kiện | Phục hồi | Lặp | Ca chập chờn | Đối chứng đạt |
| --- | --- | --- | --- | --- |
| Không có cơ chế | 0/23 (0,0%) | 3 | 0 | 2/2 |
| Luật, không dùng AI | 14/23 (60,9%) | 3 | 0 | 2/2 |
| Luật và Claude | 20/23 (87,0%) | 3 | 0 | 2/2 |

*Đọc cho đúng:* Các thay đổi do tác giả thiết kế, trên một ứng dụng. Claude được gọi ở 6 thay đổi, quá ít để suy rộng.

*Nguồn:* `rq2`

**Bảng 4. Phục hồi theo kiểu hỏng**

| Kiểu hỏng | Không có cơ chế | Luật | Luật và Claude |
| --- | --- | --- | --- |
| Locator cũ không còn khớp phần tử nào | 0/19 | 13/19 | 19/19 |
| Locator cũ khớp nhầm phần tử khác | 0/3 | 0/3 | 0/3 |
| Locator cũ khớp nhiều phần tử | 0/1 | 1/1 | 1/1 |

*Đọc cho đúng:* Khi locator cũ khớp nhầm phần tử khác, không bước nào báo hỏng nên cả luật lẫn Claude đều không được gọi. Đây là giới hạn của cách phát hiện hỏng.

*Nguồn:* `rq2`

![Số thay đổi giao diện được phục hồi, trên 23 thay đổi làm hỏng locator (RQ2).](hinh/hinh-2-rq2-phuc-hoi.svg)

**Hình 2.** Số thay đổi giao diện được phục hồi, trên 23 thay đổi làm hỏng locator (RQ2).

## RQ3. Phát hiện lỗi cài sẵn

**Bảng 5. Kết quả phát hiện lỗi**

| Chỉ số | Yêu cầu chi tiết | Yêu cầu mơ hồ |
| --- | --- | --- |
| Lỗi phát hiện trên 25 | 17/25 (68,0%) | 15/25 (60,0%) |
| – từng lần sinh 1 · 2 · 3 | 17 · 17 · 17 | 15 · 15 · 15 |
| Báo động giả: kịch bản thất bại trên trang sạch | 28/93 (30,1%) | 3/85 (3,5%) |
| Ô chập chờn | 0 | 0 |
| Lượt chạy | 7.254 | 6.630 |

*Đọc cho đúng:* Không kết luận yêu cầu chi tiết tốt hơn: chênh lệch chỉ là 2 lỗi, và yêu cầu chi tiết đã nêu sẵn kết quả mong đợi của phần lớn lỗi (kế hoạch, mục 6.1).

*Nguồn:* `rq3.detailed`, `rq3.vague`

**Bảng 6. Lỗi phát hiện theo nhóm**

| Nhóm lỗi | Yêu cầu chi tiết | Yêu cầu mơ hồ |
| --- | --- | --- |
| Kiểm tra dữ liệu nhập | 4/5 | 5/5 |
| Thông báo | 6/6 | 4/6 |
| Thao tác | 4/6 | 4/6 |
| Trạng thái | 1/4 | 0/4 |
| Điều hướng | 2/4 | 2/4 |

*Nguồn:* `rq3.detailed`, `rq3.vague`

![Từng lỗi cài sẵn được bắt hay bỏ sót (RQ3). Tác giả biết trước danh sách lỗi khi viết bộ test của mình.](hinh/hinh-3-rq3-tung-loi.svg)

**Hình 3.** Từng lỗi cài sẵn được bắt hay bỏ sót (RQ3). Tác giả biết trước danh sách lỗi khi viết bộ test của mình.

**Bảng 7. Vì sao bỏ sót**

| Lý do | Yêu cầu chi tiết (8 lỗi) | Yêu cầu mơ hồ (10 lỗi) |
| --- | --- | --- |
| M1: không chạm chức năng | 0 | 0 |
| M2: kiểm tra kết quả yếu | 6 | 8 |
| M3: kịch bản không hợp lệ | 0 | 0 |
| M4: lỗi thực thi | 0 | 0 |
| M5a: kiểm tra lệch chỗ | 0 | 2 |
| M5b: thiếu trường hợp con | 2 | 0 |

*Đọc cho đúng:* Nhãn theo quy tắc của kế hoạch, mục 4. Ba nhãn M5 cần xem bằng tay do tác giả quyết định sau khi đã biết kết quả của cả hai bộ, khác quy trình đã đăng ký.

*Nguồn:* `rq3.detailed.labels`, `rq3.vague.labels`

**Bảng 8. Phân tích phụ: bật tự phục hồi bằng luật có che lỗi không**

| Chỉ số | Yêu cầu chi tiết | Yêu cầu mơ hồ |
| --- | --- | --- |
| Lỗi phát hiện: tắt → bật | 17 → 17 | 15 → 15 |
| Cặp (lỗi, kịch bản) bắt được ở cả hai | 346 | 371 |
| Cặp bị che | 0 | 0 |
| Lượt có gọi tự phục hồi | 630/4.836 | 492/4.420 |
| – trong đó thành "đạt" | 0 | 0 |

*Đọc cho đúng:* Chỉ đúng với 25 lỗi này. Bộ lỗi không được thiết kế để thử việc che lỗi, và phần AI bị tắt.

*Nguồn:* `secondary.detailed`, `secondary.vague`

## Thử nghiệm bổ sung: cho AI thấy phần tử hiển thị giá trị

**Bảng 9. Trước và sau khi bổ sung 3 phần tử**

| Chỉ số | Yêu cầu chi tiết | Yêu cầu mơ hồ |
| --- | --- | --- |
| Lỗi phát hiện trên 25 | 17 → 23 | 15 → 17 |
| – từng lần sinh, sau khi bổ sung | 23 · 23 · 23 | 17 · 17 · 16 |
| Lỗi bắt thêm · lỗi bị mất | 6 · 0 | 2 · 0 |
| Kịch bản hợp lệ | 65/93 → 78/93 | 82/85 → 82/87 |
| Báo động giả | 28/93 → 15/93 | 3/85 → 5/87 |

*Đọc cho đúng:* Thiết kế và đăng ký sau khi đã biết kết quả RQ3, nên không thay kết quả chính. Giả thuyết H1 được ủng hộ, H2 không được xác nhận. Các nhãn M5? của thử nghiệm này còn chờ tác giả quyết định.

*Nguồn:* `observation.detailed`, `observation.vague`

![Số lỗi phát hiện khi AI được thấy thêm các phần tử hiển thị giá trị (thử nghiệm thiết kế sau khi biết kết quả RQ3).](hinh/hinh-4-bo-sung-quan-sat.svg)

**Hình 4.** Số lỗi phát hiện khi AI được thấy thêm các phần tử hiển thị giá trị (thử nghiệm thiết kế sau khi biết kết quả RQ3).

## Đặt cạnh bộ test do tác giả viết

**Bảng 10. Lỗi phát hiện của hai bên**

|  | Bộ tác giả | Agent | Chỉ bộ tác giả bắt được | Chỉ agent bắt được |
| --- | --- | --- | --- | --- |
| Yêu cầu chi tiết | 23/25 | 17/25 | 7 | 1 |
| Yêu cầu mơ hồ | 18/25 | 15/25 | 8 | 5 |
| Cả 10 file | 23/25 | – | – | – |

*Đọc cho đúng:* Tác giả biết trước danh sách lỗi và có dùng AI để sửa lỗi code. Chỉ mô tả, không kết luận bên nào hơn, kém hay ngang.

*Nguồn:* `rq3.detailed`, `rq3.vague`, `author.defects`

**Bảng 11. RQ4: số thay đổi giao diện cần người sửa**

|  | Cần sửa trên 23 | Chỉ bộ tác giả cần sửa | Chỉ agent cần sửa |
| --- | --- | --- | --- |
| Bộ test do tác giả viết | 7/23 | – | – |
| Agent, phục hồi bằng luật | 9/23 | 2 | 4 |
| Agent, luật và Claude | 3/23 | 7 | 3 |

*Đọc cho đúng:* Bộ tác giả tìm phần tử theo tên hiển thị, kịch bản của agent tìm theo mã phần tử, nên đây không phải phép đo riêng tác dụng của tự phục hồi.

*Nguồn:* `rq2`, `author.mutations`

![Số thay đổi giao diện cần người sửa kịch bản, trên 23 (RQ4). Hai bên tìm phần tử theo cách khác nhau.](hinh/hinh-5-rq4-can-sua.svg)

**Hình 5.** Số thay đổi giao diện cần người sửa kịch bản, trên 23 (RQ4). Hai bên tìm phần tử theo cách khác nhau.

## Phụ lục

**Bảng 12. Từng lỗi cài sẵn ("x" là bắt được)**

| Lỗi | Mã | Agent, chi tiết | Agent, mơ hồ | Bổ sung quan sát, chi tiết | Bổ sung quan sát, mơ hồ | Bộ tác giả, chi tiết | Bộ tác giả, mơ hồ |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Chấp nhận đăng nhập khi bỏ trống cả hai ô | empty_accepted | x | x | x | x | x | x |
| Chấp nhận email đúng với mật khẩu trống | empty_password_accepted | x | x | x | x | x |  |
| Không kiểm tra email | email_not_checked | x | x | x | x | x |  |
| Không kiểm tra mật khẩu | password_not_checked | x | x | x | x | x |  |
| So khớp mật khẩu theo tiền tố | password_prefix_match |  | x |  | x |  |  |
| Tài khoản đúng nhưng báo lỗi | valid_shows_error | x | x | x | x | x | x |
| Sai tài khoản nhưng không báo lỗi | invalid_silent | x | x | x | x | x | x |
| Sai nội dung thông báo lỗi | wrong_error_text | x |  | x |  | x | x |
| Bỏ trống ô nhưng không báo lỗi | empty_error_missing | x | x | x | x | x | x |
| Đăng nhập thành công kèm thông báo lỗi giả | success_with_error_toast | x | x | x | x |  |  |
| Chọn vai trò không có xác nhận | role_message_hidden | x |  | x |  | x | x |
| Nút Đăng nhập không phản hồi với tài khoản đúng | valid_does_nothing | x | x | x | x | x | x |
| Phải bấm Đăng nhập hai lần | double_submit_required | x | x | x | x | x | x |
| Nút Đăng nhập bị vô hiệu hoá | login_btn_disabled | x | x | x | x | x | x |
| Phím Enter không gửi form | enter_key_ignored |  |  |  |  | x |  |
| Nút giảm counter không hoạt động | counter_decrement_noop |  |  | x | x | x | x |
| Nút Đăng xuất không hoạt động | logout_noop | x | x | x | x | x | x |
| Counter tăng sai bước | counter_increment_by_two |  |  | x | x | x | x |
| Counter không reset khi đăng xuất | counter_not_reset_on_logout |  |  | x |  | x | x |
| Hiển thị sai vai trò đã chọn | role_message_wrong_value | x |  | x |  | x | x |
| Chỉ báo trang hiện tại không cập nhật | page_indicator_stale |  |  | x |  | x |  |
| URL không chuyển sang #dashboard sau đăng nhập | no_hash_after_login | x |  | x |  | x | x |
| Link About mở nhầm Settings | about_link_opens_settings | x | x | x | x | x | x |
| Nút "Quay lại Dashboard" trong Settings không hoạt động | settings_back_noop |  |  | x |  | x | x |
| Link Profile không mở được | profile_link_dead |  | x | x | x | x | x |

*Nguồn:* `rq3.detailed`, `rq3.vague`, `observation.detailed`, `observation.vague`, `author.defects`

**Bảng 13. Từng thay đổi giao diện ("x" là không cần người sửa)**

| Thay đổi | Mã | Agent, luật | Agent, luật và Claude | Bộ tác giả |
| --- | --- | --- | --- | --- |
| Đổi id nút Đăng nhập | btn_id_renamed | x | x | x |
| Đổi id ô Email | email_id_renamed | x | x | x |
| Đổi name ô Password | password_name_changed | x | x | x |
| Đổi class nút Đăng nhập | btn_class_renamed | x | x | x |
| Xoá data-testid nút Đăng xuất | logout_testid_removed | x | x | x |
| Đổi id nút tăng counter | increment_id_renamed | x | x | x |
| Đổi id dropdown vai trò | select_id_renamed |  | x | x |
| Đổi type ô Email | email_type_changed | x | x | x |
| Đổi chữ trên nút Đăng nhập | btn_text_changed | x | x | x |
| Đổi cả text và aria-label nút Đăng nhập | btn_text_and_aria_changed |  | x |  |
| Việt hoá link About | about_link_text_changed | x | x |  |
| Đổi chữ nút Đăng xuất | logout_text_changed |  | x |  |
| Đổi placeholder ô Email | email_placeholder_changed | x | x | x |
| Đổi aria-label nút Đăng nhập | aria_label_changed | x | x |  |
| Bọc nút Đăng nhập trong container | btn_wrapped | x | x | x |
| Đảo thứ tự ô Email và Password | inputs_reordered |  |  | x |
| Đổi thẻ nút Đăng nhập | btn_tag_changed | x | x | x |
| Đảo thứ tự link About / Settings | nav_links_reordered |  |  | x |
| Thêm nút "Đăng nhập" SSO giống hệt | decoy_duplicate_login_btn |  | x |  |
| Nút khác chiếm id cũ | decoy_takes_old_id |  |  | x |
| Thêm input ẩn trùng name email | hidden_duplicate_email | x | x | x |
| Viết lại toàn bộ nút Đăng nhập | login_btn_rewritten |  | x |  |
| Viết lại toàn bộ ô Email | email_rewritten |  | x |  |

*Nguồn:* `rq2`, `author.mutations`
