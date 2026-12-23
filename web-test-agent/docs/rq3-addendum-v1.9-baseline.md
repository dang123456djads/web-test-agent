# Phụ lục kế hoạch v1.9: bộ đối chứng do tác giả viết, AI sửa

23/12/2026 · Quyết định của tác giả. Đăng ký trước khi bộ đối chứng được chạy trên bất kỳ lỗi hay thay đổi giao diện nào.

## 1. Lý do và thay đổi

Tác giả không tìm được người viết ngoài nhóm. Phụ lục v1.4 yêu cầu bộ đối chứng do người viết, "không dùng LLM", và đề xuất người viết là một bạn cùng khoá. Phụ lục này thay hai điểm đó:

| | v1.4 | v1.9 |
| --- | --- | --- |
| Người viết | Nên là người không biết danh sách lỗi | Tác giả đề tài, đã biết danh sách lỗi và thay đổi giao diện |
| Dùng AI | Không | Có: tác giả cho biết đã viết tay rồi nhờ AI sửa |
| Tên gọi trong báo cáo | Bộ đối chứng viết tay | **"Bộ test do tác giả viết, AI sửa"** |

Không gọi bộ này là "độc lập", "viết tay" hay "đối chứng của con người". Đường dẫn `experiments/baseline-independent/`, tên tag và tiêu đề file đóng băng giữ theo công cụ đã có, không phải mô tả về bộ test.

Bộ đối chứng độc lập nêu ở mục 5 của kế hoạch v1.3 **vẫn chưa có**.

## 2. Điều đã biết trước khi đăng ký

- 10 file trong `baseline-kit/specs/` được ghi trong cùng một giây, 14:22:44 ngày 23/12/2026. Không còn dấu vết để tách phần tác giả viết với phần AI sửa.
- `time-log.csv` không có dòng nào và `ATTESTATION.md` chưa điền. Vì vậy không báo cáo công sức viết test.
- Chưa ghi nhận AI nào đã sửa và AI đó đã đọc những file nào. Thư mục làm việc nằm trong kho mã có danh sách lỗi, nên không loại trừ được việc AI đã thấy danh sách đó.
- Tác giả đã biết kết quả của agent: RQ3 phát hiện 17/25 (yêu cầu chi tiết) và 15/25 (yêu cầu mơ hồ), cùng danh sách lỗi bỏ sót; RQ2 còn 9/23 thay đổi cần người sửa với luật, 3/23 khi có AI.
- Claude, bên soạn phụ lục và chạy bộ test, cũng biết danh sách lỗi và đã đọc 10 file trước khi đăng ký. Claude không sửa và không góp ý về độ phủ của 10 file.
- Tìm trong thư mục dự án và thư mục tạm không thấy kết quả chạy nào của bộ này trên lỗi hay thay đổi giao diện.

## 3. Quy trình

1. Chạy 10 file trên trang sạch, lặp 3 lần (`--clean-only`). File không đạt thì trả lại tác giả sửa trước khi đóng băng, và ghi lại.
2. Đóng băng bằng `freeze.js`, commit, gắn tag `rq3-baseline-freeze-v1`. Từ đó không sửa.
3. Chạy **một lần**: toàn bộ 25 lỗi và 25 thay đổi giao diện, lặp 3. Thời gian chờ, cách tính file hợp lệ, phát hiện lỗi và chập chờn giữ nguyên v1.4. Lượt bị ngắt vì máy thì chạy lại và ghi lý do.

## 4. Báo cáo

- **RQ3:** số lỗi phát hiện trên 25, báo cáo cả ba cách tính: 5 file từ yêu cầu chi tiết (đặt cạnh bộ chi tiết của agent), 5 file từ yêu cầu mơ hồ (đặt cạnh bộ mơ hồ), và cả 10 file (chỉ số gốc của v1.4). Kèm danh sách lỗi mà hai bên khác nhau.
- **RQ4:** số thay đổi giao diện cần người sửa trên 23, theo phụ lục v1.6.
- Kết quả được báo cáo dù có lợi hay bất lợi cho agent.

## 5. Giới hạn kết luận

- **Không kết luận agent hơn, kém hay ngang con người**, và không kết luận agent vượt bộ đối chứng hay ngược lại. Chỉ mô tả hai bộ khác nhau ở những lỗi nào.
- Người viết biết trước lỗi, thay đổi giao diện và các điểm agent bỏ sót, nên kết quả của bộ này nhiều khả năng **cao hơn** mức một người viết độc lập đạt được. Mức chênh không đo được.
- Vì có AI tham gia, đây không phải phép so sánh giữa AI và cách làm thủ công.
- Các giới hạn khác của v1.4 (một ứng dụng, một người viết, số lần thử lại khác nhau) vẫn áp dụng.
- Nếu sau này có bộ do người ngoài viết đúng quy trình v1.4, bộ đó được báo cáo riêng, không thay thế hay gộp với bộ này.

## 6. Bổ sung 23/12/2026: vai trò của AI

Ghi trước khi bộ test được chạy trên lỗi hay thay đổi giao diện. Các mục 1–5 giữ nguyên như lúc đăng ký.

- **Theo lời tác giả:** tác giả tự viết test; AI chỉ giúp sửa lỗi code, không viết test. Đây là lời khai của tác giả, không có bản trước khi sửa để đối chiếu.
- **Tên gọi mới trong báo cáo:** "Bộ test do tác giả viết", thay cho tên ở mục 1.
- **Phần phương pháp phải ghi một lần:** "Tác giả biết trước danh sách lỗi và có dùng AI để sửa lỗi code", vì v1.4 quy định không dùng LLM.
- Quy trình, cách báo cáo và giới hạn kết luận ở mục 3–5 không đổi.

## 7. Bổ sung 23/12/2026: lỗi đo ở lượt chạy đầu và lượt chạy lại

Ghi **sau khi đã thấy kết quả** lượt chạy đầu và **trước** lượt chạy lại. Các mục 1–6 giữ nguyên.

**Lỗi đo.** Công cụ `run-baseline.js` chỉ cài lỗi hoặc thay đổi giao diện một lần, sau lần mở trang đầu tiên. `demo-site-counter` và `demo-site-login` mở lại trang giữa chừng, nên phần sau của chúng chạy trên trang sạch. Bằng chứng và phạm vi: `experiments/baseline-results-v1.9/LUU-Y.md`. Cách mở lại trang này do file mẫu của bộ hướng dẫn viết test chỉ dẫn, không phải lỗi của người viết.

**Kết quả đã thấy ở lượt đầu:** 18/25 (5 file mơ hồ, không bị ảnh hưởng), 14/25 (5 file chi tiết), 19/25 (cả 10 file), 7/23 thay đổi giao diện làm hỏng test.

**Thay đổi duy nhất:** công cụ cài lại lỗi hoặc thay đổi giao diện sau mỗi lần test tải lại trang. Nếu có lần tải trang nào không được cài, lượt chạy dừng và báo lỗi, không ghi là "không phát hiện". 10 file test, danh sách lỗi, thời gian chờ và cách tính không đổi.

**Lượt chạy lại:**

- Đúng một lần, cả 10 file, 25 lỗi và 25 thay đổi giao diện, lặp 3. Phần lỗi và phần giao diện chạy thành hai tiến trình song song. Kết quả ở `experiments/baseline-results-v1.9-rerun/`.
- Lượt hoàn chỉnh đầu tiên sau khi sửa là kết quả chính thức cho mục 4. Bị ngắt vì máy thì chạy lại và ghi lý do.
- Kết quả lượt đầu được giữ và báo cáo kèm, ghi rõ là có lỗi đo.
- 8 file không mở lại trang phải cho kết quả giống hệt lượt đầu. Nếu khác thì báo cáo và tìm nguyên nhân trước khi dùng số liệu.

**Hướng thay đổi đã biết trước:** kết quả mới chỉ có thể bằng hoặc cao hơn về số lỗi phát hiện và số thay đổi giao diện làm hỏng test. Đọc code thì `demo-site-login` có kiểm tra phím Enter, sai email, sai mật khẩu và để trống từng ô, nên số lỗi phát hiện nhiều khả năng tăng. Đây là thay đổi có lợi cho bộ của tác giả về RQ3. Kịch bản của agent không mở lại trang, nên RQ3 và phụ lục v1.8 không bị lỗi này.
