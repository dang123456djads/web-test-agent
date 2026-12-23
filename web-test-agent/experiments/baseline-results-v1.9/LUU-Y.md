# Lưu ý: kết quả lượt chạy này có lỗi đo, chưa được dùng làm kết quả chính

Lượt chạy 23/12/2026, 1530 lượt, chạy hết, không sửa file nào sau khi chạy.

**Lỗi đo:** `tools/baseline-runner/run-baseline.js` cài lỗi hoặc thay đổi giao diện vào trang **một lần**, sau lần mở trang đầu tiên. Khi file test tự mở lại trang (`page.goto`), trang trở về bản sạch. Phần kiểm tra sau đó không còn gặp lỗi.

- `demo-site-counter`: mở lại trang trước mọi kiểm tra, nên cả file chạy trên trang sạch.
- `demo-site-login`: chỉ ca đăng nhập đúng đầu tiên gặp lỗi; 6 ca sau chạy trên trang sạch.
- 8 file còn lại, gồm cả 5 file từ yêu cầu mơ hồ, không mở lại trang nên không bị ảnh hưởng.

**Bằng chứng:** thử riêng với `enter_key_ignored`: không mở lại trang thì Enter không đăng nhập được (lỗi còn); mở lại trang thì Enter đăng nhập được (lỗi mất).

**Nguồn gốc:** cách mở lại trang này do chính bộ hướng dẫn viết test chỉ dẫn (`tools/baseline-runner/writer-pack/specs/example.js`), không phải lỗi của người viết.

| Số của lượt chạy này | Dùng được? |
| --- | --- |
| 5 file từ yêu cầu mơ hồ: 18/25 lỗi | Được |
| 5 file từ yêu cầu chi tiết: 14/25 lỗi | Không, thấp hơn thực tế hoặc bằng |
| Cả 10 file: 19/25 lỗi | Không, thấp hơn thực tế hoặc bằng |
| Thay đổi giao diện làm hỏng test: 7/23 | Không, thấp hơn thực tế hoặc bằng |

Kịch bản của agent chỉ có thao tác điền, bấm, chọn và nhấn phím, không mở lại trang, nên RQ3 và F6 không bị lỗi này.

**Đã thay bằng** lượt chạy lại ngày 23/12/2026 với công cụ đã sửa: `experiments/baseline-results-v1.9-rerun/` (phụ lục v1.9, mục 7).
