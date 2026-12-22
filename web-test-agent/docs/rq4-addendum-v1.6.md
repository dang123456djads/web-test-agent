# Phụ lục kế hoạch v1.6: thu gọn RQ4

22/12/2026 · Quyết định của tác giả, không qua ý kiến giảng viên. Đăng ký khi **chưa có** bộ đối chứng viết tay nào và chưa có lượt chạy đối chứng nào.

## 1. Thay đổi

RQ4 chỉ còn đo **số lần cần người can thiệp**. Chỉ số "thời gian bảo trì" và quy trình bấm giờ ở mục 4 của phụ lục v1.4 bị bỏ; `docs/rq4-protocol-DRAFT.md` không được dùng.

**Lý do:** tác giả vừa thiết kế thay đổi giao diện, vừa là người sửa và người đo, nên thời gian đo được dễ thiên lệch. Quyết định này không dựa trên số liệu thời gian nào, vì chưa từng đo.

## 2. Chỉ số

Đơn vị là một thay đổi giao diện trong 23 thay đổi làm hỏng locator. Hai thay đổi vô hại chỉ dùng để xác nhận test vẫn đạt. Định nghĩa giữ nguyên từ v1.4:

- **Agent:** số thay đổi mà tự phục hồi không xử lý được. Báo cáo riêng khi có và khi không có LLM.
- **Đối chứng viết tay:** số thay đổi làm ít nhất một module hợp lệ thất bại cả 3 lần. Trường hợp chập chờn ghi riêng.
- **Kết quả chính:** hai số trên, trên 23, cùng danh sách thay đổi mà hai bên khác nhau.

Một lần "cần can thiệp" là một thay đổi cần sửa, không phải số dòng hay số chỗ phải sửa. Trường hợp agent chọn **nhầm phần tử** được tính là cần can thiệp, kể cả khi test đạt.

## 3. Điều đã biết trước khi đăng ký

Số của agent đã có từ RQ2: còn 9/23 thay đổi cần người sửa với heuristic (lặp 3 lần), 3/23 khi có LLM Gemini (1 lần). Số của đối chứng chưa có.

## 4. Hạn chế

- RQ4 không còn trả lời "tiết kiệm bao nhiêu thời gian", chỉ trả lời "giảm bao nhiêu lần phải sửa".
- Các thay đổi giao diện do tác giả thiết kế, trên một ứng dụng.
