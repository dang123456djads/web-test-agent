# RQ1: kết quả sinh kịch bản bằng Claude (22/12/2026)

Đăng ký trước ở `docs/rq3-analysis-plan-v1.5-addendum.md` (commit `95fb87b`). Model `claude-opus-5-6`, effort `high`, 30/30 lượt hoàn thành, không lượt nào lỗi hay phải chạy lại. Dữ liệu gốc: `experiments/generated-rq3-v1.5-claude/`. Tính lại bảng: `node scripts/rq1-claude-summary.js`.

## Kết quả

| Chỉ số | Chi tiết | Mơ hồ |
| --- | --- | --- |
| Kịch bản sinh ra (3 lần × 5 chức năng) | 93 | 85 |
| 1. Được validator chấp nhận / sinh ra | 93/93 (100%) | 85/85 (100%) |
| 2. Hợp lệ / được chấp nhận | **65/93 (69,9%)** | **82/85 (96,5%)** |
| – từng lần sinh: trung bình (nhỏ nhất – lớn nhất) | 69,9% (67,7 – 71,0) | 96,5% (96,3 – 96,7) |
| 3. Hợp lệ và quan sát được kết quả / được chấp nhận | **36/93 (38,7%)** | **33/85 (38,8%)** |

Hợp lệ theo chức năng (chi tiết · mơ hồ):

| Chức năng | Chi tiết | Mơ hồ |
| --- | --- | --- |
| Bộ đếm | 18/18 | 11/11 |
| Đăng nhập | 15/21 | 27/27 |
| Đăng xuất | 14/18 | 15/15 |
| Điều hướng | 0/18 | 21/21 |
| Chọn vai trò | 18/18 | 8/11 |

## Vì sao 31 kịch bản không hợp lệ

Cả 31 đều đi hết các bước thao tác và thất bại ở assertion, giống nhau trong cả 3 lần chạy (không có ca chập chờn).

- **28 kịch bản chi tiết: assertion gắn vào sai phần tử.** Yêu cầu nêu câu chữ phải hiện ("Trang hiện tại: about", "Xin chào, Admin!"), nhưng phần tử chứa câu đó không có trong dữ liệu quan sát, hoặc chỉ có selector trùng (`h2`, `h3`). Model gắn câu chữ vào phần tử gần đúng nhất mà nó thấy, như `#message-dashboard` hay `#message`.
- **3 kịch bản mơ hồ:** model đoán rằng thông báo vai trò vẫn hiện sau khi bỏ chọn; ứng dụng thì ẩn thông báo.

## Đọc kết quả thế nào

- Yêu cầu mơ hồ có tỉ lệ hợp lệ cao hơn **không có nghĩa là test tốt hơn**: kịch bản kiểm tra ít thì ít sai. Ở chỉ số 3, hai bộ gần như bằng nhau.
- Validator chấp nhận 100% nhưng 17,4% (31/178) không chạy đạt trên trang sạch, nên tỉ lệ chấp nhận của validator không thay được việc chạy thử.
- Điểm nghẽn nằm ở phần quan sát trang, không chỉ ở model. Hai giới hạn này đã được ghi trong phụ lục trước khi chạy và được cố ý giữ nguyên.

## Hạn chế

- Chỉ số 3 là **mức thấp nhất**: validator gắn cờ cả kịch bản khi có một assertion phụ không nằm trong kết quả mong đợi, dù assertion chính vẫn tốt (ví dụ kịch bản điều hướng có kiểm tra URL).
- Một ứng dụng, một model, 3 lần sinh. Các lần sinh rất giống nhau, nên khoảng nhỏ nhất – lớn nhất không phải khoảng tin cậy và không dùng để kiểm định ý nghĩa thống kê.
- Không so sánh với Gemini. 2 lượt Gemini dở dang được giữ riêng.
- Kết quả này chưa nói gì về khả năng bắt lỗi; đó là RQ3.
