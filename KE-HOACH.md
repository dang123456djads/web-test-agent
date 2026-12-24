# Kế hoạch hoàn thành nghiên cứu

**Đề tài:** Nghiên cứu và xây dựng AI Agent hỗ trợ kiểm thử ứng dụng Web
**Hạn nộp:** bảo vệ tại trường, đầu năm 2027 (chưa có ngày cụ thể)

Xem tiến độ: gõ `/00` trong Claude Code, hoặc `.\00` trong PowerShell ở thư mục gốc.

**Quyết định 22/12/2026:** tác giả tự quyết các thay đổi (đổi model sang Claude, thu gọn RQ4, phạm vi), không chờ ý kiến giảng viên. Mọi thay đổi vẫn được đăng ký bằng commit trước khi chạy.

## Cách dùng file này

- `[ ]` chưa làm · `[~]` đang làm · `[x]` xong. Bước của bạn thì sửa dấu tại đây, hoặc nhắn Claude "xong A3".
- Bước có `kiểm: …` được lệnh `00` tự kiểm tra bằng dữ liệu thật, không dựa vào dấu tích.
- `sau: …` là các bước phải xong trước. `tuỳ chọn` là phần cắt đầu tiên khi gần hạn nộp.
- Giữ đúng dạng dòng `- [ ] **Mã** (Người; sau: …; kiểm: …; tuỳ chọn) Nội dung`, vì lệnh `00` đọc các dòng này.

## A. Chốt phạm vi và nền tảng

- [~] **A3** (Bạn) Đã chốt: bảo vệ tại trường, đầu năm 2027. Còn lại: ngày bảo vệ, hạn nộp báo cáo, mẫu báo cáo của trường, và có cần giảng viên ký không
- [x] **A4** (Bạn) Người viết bộ test đối chứng: không tìm được người ngoài nhóm, dùng bộ do tác giả viết (chốt 23/12/2026, phụ lục v1.9)
- [~] **A5** (Bạn + Claude) Tổng quan tài liệu: đã có bảng so sánh 17 bài và điểm mới (`web-test-agent/docs/related-work.md`); còn lại: bạn tự đọc 4 bài chính [1], [7], [11], [12]
- [x] **A6** (Bạn) Quyết định 23/12/2026: bỏ sao lưu riêng, chỉ push lên GitHub (đã push nhánh `tool/exploratory-sites` tới commit `0d7e187`; dữ liệu chưa commit không nằm trên đó)

## B. RQ1 – Sinh kịch bản

- [ ] **B1** (Claude; kiểm: addendum-v1.5) Đăng ký phụ lục v1.5 trước khi chạy
- [ ] **B2** (Claude; sau: B1; kiểm: rq1-units) Sinh kịch bản: 5 chức năng × 2 bộ yêu cầu × 3 lần = 30 lượt
- [x] **B3** (Claude; sau: B2; kiểm: rq1-clean) Chạy mỗi kịch bản 3 lần trên trang sạch
- [ ] **B4** (Claude; sau: B3; kiểm: rq1-report) Viết bảng kết quả RQ1 và commit cùng dữ liệu gốc

## C. RQ2 – Tự phục hồi

- [x] **C1** (Bạn) Quyết định model cho phần có LLM: dùng Claude, chạy mới 3 lần (chốt 22/12/2026)
- [x] **C2** (Claude; sau: C1; kiểm: addendum-v1.7) Đăng ký phụ lục cho lựa chọn ở C1, nối model vào phần tự phục hồi
- [x] **C3** (Claude; sau: C2, D1; kiểm: rq2-matrix) Chạy đủ 3 lần có LLM trên 23 thay đổi và 2 đối chứng
- [x] **C4** (Claude; sau: C3) Bảng kết quả RQ2: không cơ chế, heuristic, có LLM; số lần sửa nhầm phần tử

## D. RQ3 – Phát hiện lỗi

- [x] **D1** (Claude; sau: B4; kiểm: rq3-matrix) Chạy kịch bản của RQ1 trên 25 lỗi, 3 lần, không tự phục hồi
- [x] **D2** (Claude; sau: D1; kiểm: rq3-secondary) Phân tích phụ: chạy lại có tự phục hồi heuristic để xem lỗi có bị che không
- [x] **D3** (Bạn + Claude; sau: D1) Tính tỉ lệ phát hiện lỗi, phân loại lỗi bỏ sót; bạn quyết định các nhãn cần xem bằng tay

## E. Bộ test để đối chiếu (tác giả viết) và RQ4

- [x] **E1** (Bạn; sau: A4; kiểm: baseline-modules) Viết 10 file test từ yêu cầu (tác giả viết, có dùng AI để sửa lỗi code; không ghi giờ)
- [x] **E2** (Claude; kiểm: addendum-v1.6) Đăng ký thay đổi RQ4: chỉ đếm số lần cần người can thiệp, không bấm giờ
- [x] **E3** (Claude; sau: E1; kiểm: baseline-freeze) Kiểm tra trên trang sạch rồi đóng băng bộ này
- [x] **E4** (Claude; sau: E2, E3) Chạy bộ này một lần duy nhất (lặp 3) trên 25 lỗi và 25 thay đổi giao diện. Đã chạy 23/12/2026 nhưng công cụ có lỗi đo (`web-test-agent/experiments/baseline-results-v1.9/LUU-Y.md`); đã đăng ký bổ sung, sửa công cụ và chạy lại một lần (`web-test-agent/experiments/baseline-results-v1.9-rerun/`)
- [x] **E5** (Claude; sau: E4, D3, C4) Đặt kết quả agent cạnh bộ này cho RQ3 và RQ4 (`web-test-agent/docs/results/RQ3-RQ4-AUTHOR-SUITE.md`); chỉ mô tả, không kết luận hơn kém (phụ lục v1.9)

## F. Phần mở rộng

- [x] **F1** (Claude; sau: D2; tuỳ chọn) Thiết kế và đăng ký thử nghiệm "tự phục hồi có che lỗi không", thêm lỗi mất hoặc thay nhầm phần tử (`web-test-agent/docs/rq3-addendum-v1.11-masking.md`)
- [x] **F2** (Claude; sau: F1; tuỳ chọn) Chạy F1: có che lỗi, 19/502 cặp ở bộ chi tiết và 72/602 ở bộ mơ hồ; 1 và 3 lỗi mất hẳn khỏi cả bộ (`web-test-agent/docs/results/RQ3-MASKING.md`)
- [x] **F3** (Bạn; kiểm: todomvc-freeze; tuỳ chọn) Duyệt và đóng băng 5 yêu cầu của TodoMVC
- [~] **F4** (Claude; sau: F3, B4; tuỳ chọn) Đã thiết kế và đăng ký (`web-test-agent/docs/rq1-addendum-v1.10-todomvc.md`); đã gọi đủ 15 lượt Claude (34 kịch bản); còn lại: chạy trên bản sạch, báo kết quả
- [x] **F5** (Claude; sau: D3; tuỳ chọn) Thiết kế và đăng ký thử nghiệm "cho AI thấy phần tử hiển thị giá trị" (`web-test-agent/docs/rq3-addendum-v1.8-observation.md`)
- [~] **F6** (Claude; sau: F5; tuỳ chọn) Chạy F5: đã có kết quả (`web-test-agent/docs/results/RQ3-OBSERVATION.md`); còn lại: 3 nhãn bỏ sót cần bạn duyệt

## G. Viết và nộp

- [x] **G1** (Claude; sau: B4, C4, D3, E5) Cập nhật bảng, biểu đồ và truy vết số liệu từ dữ liệu gốc: 13 bảng, 5 hình (`web-test-agent/docs/results/report/`)
- [ ] **G2** (Bạn + Claude; sau: A3, A5, G1) Viết báo cáo toàn văn theo mẫu của đơn vị tổ chức, nêu rõ hạn chế
- [x] **G3** (Claude; sau: G1) Gói tái lập: hướng dẫn chạy lại (`web-test-agent/docs/TAI-LAP.md`), kiểm tra trên bản sao sạch: 2.298/2.298 lượt khớp
- [~] **G4** (Bạn + Claude; sau: G1) Bản demo và video dự phòng: đã có bản demo `npm run demo`, kịch bản (`web-test-agent/docs/DEMO.md`) và video; còn lại: bạn xem video, tập một lượt có bấm giờ, chép video ra USB
- [ ] **G5** (Bạn; sau: G2) Tự rà soát hoặc nhờ một người ngoài đề tài đọc, sửa báo cáo
- [ ] **G6** (Bạn + Claude; sau: G2; tuỳ chọn) Bài báo ngắn cho hội thảo
- [ ] **G7** (Bạn + Claude; sau: G4, G5) Slide hoặc poster, tập trình bày và trả lời phản biện
- [ ] **G8** (Bạn; sau: G3, G5) Nộp hồ sơ

## Nguyên tắc không được phá

1. Đăng ký (commit) thay đổi kế hoạch **trước** khi chạy. Không chạy lại một lượt chỉ vì kết quả xấu.
2. Không sửa 22 file đóng băng. Không gộp số liệu Gemini với Claude.
3. Không gọi bộ test đối chiếu là "độc lập" hay "của con người"; không sửa nó sau khi đóng băng.
4. Khi gần hạn nộp, cắt theo thứ tự: G6, F3–F4, F1–F2. Không cắt B, D, E.
