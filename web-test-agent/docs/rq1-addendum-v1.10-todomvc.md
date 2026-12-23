# Phụ lục kế hoạch v1.10: RQ1 trên ứng dụng thứ hai (TodoMVC)

23/12/2026 · Quyết định của tác giả, không qua ý kiến giảng viên. Đăng ký trước mọi lượt gọi AI trên TodoMVC. Kết quả chính của RQ1 trên `demo-site` (phụ lục v1.5) giữ nguyên.

## 1. Câu hỏi

Bộ sinh kịch bản, **giữ nguyên không chỉnh sửa**, dùng được tới đâu trên một ứng dụng do người khác viết? Chỉ đo sinh và chạy kịch bản trên bản gốc; không cài lỗi, không đổi giao diện. RQ2 và RQ3 không được mở rộng.

## 2. Điều đã biết trước khi đăng ký

Đã kiểm tra bằng bộ quan sát thật và một AI giả (câu trả lời viết tay, không lưu làm kết quả):

- Lúc mới mở trang, agent chỉ thấy **ô nhập việc, 3 link giới thiệu và tiêu đề**. Danh sách, bộ đếm, bộ lọc và nút xoá chỉ hiện sau khi có việc. Bộ quan sát biết đăng nhập và đi theo link, nhưng không biết nhập thử dữ liệu.
- Kể cả sau khi thêm một việc, bộ quan sát chỉ thấy thêm 3 link lọc; vẫn không thấy ô hoàn thành, tên việc, bộ đếm. Quy tắc bổ sung của phụ lục v1.8 không thêm được gì, vì TodoMVC không đặt `id`.
- Validator loại mọi kịch bản có bước thao tác lên phần tử không quan sát được.
- 7/23 kết quả mong đợi cần thao tác mà bộ sinh không có (nhấp đúp, rê chuột, mở địa chỉ, Back).

**Dự đoán, ghi trước:**

- **P1:** tỉ lệ được chấp nhận thấp hơn mức 100% của `demo-site`, chủ yếu vì `ungrounded_step`.
- **P2:** mỗi lần sinh kiểm tra được nhiều nhất **4/23** kết quả mong đợi: add-complete 2, 3, 6 và toggle-all-counter 1. Các kết quả còn lại cần bấm vào phần tử agent không thấy, hoặc cần khẳng định một thứ không hiện, là loại kiểm tra bộ sinh không có.

Kết quả thấp vì vậy là điều được dự đoán. Nó nói về **giới hạn của cả hệ thống**, chủ yếu là khâu quan sát, không phải về năng lực của model.

## 3. Cách chạy

| Yếu tố | Quy định |
| --- | --- |
| Yêu cầu | 5 spec `todomvc-v1`, đóng băng ở `docs/rq1-todomvc-freeze-v1.md` |
| Đơn vị | 5 spec × 3 lần sinh = **15 lượt gọi**, theo thứ tự từng lần sinh |
| Giữ nguyên từ v1.5 | Prompt `rq1-slice1-v1.4`, validator, quan sát `states`, trình chạy, giới hạn token, model `claude-opus-5-6` effort `high` qua CLI cách ly |
| Quan sát | Mã băm `c6bffd11d6cb0b027852b121551377c51f297702c9dc18452455a4479f0e483d`; chương trình dừng nếu khác |
| Chạy sạch | Mỗi kịch bản được chấp nhận chạy 3 lần, `baseline`, không LLM, chờ tối đa 3000 ms |
| Lưu tại | `experiments/generated-rq1-todomvc-v1.10/` |

Lệnh, chạy từ `web-test-agent/`: `npx ts-node scripts/rq1-todomvc.ts generate`, rồi `clean`, rồi `summary`.

- Hết hạn mức hoặc lỗi dịch vụ: ghi `invalid_quota` / `invalid_api`, chạy tiếp bằng cùng lệnh. Lượt đã xong không chạy lại, kể cả khi kết quả xấu.
- Lần chạy sạch hoàn chỉnh đầu tiên là chính thức. Chạy khi máy không bận việc đo khác.
- Không sửa bộ quan sát, prompt hay validator rồi chạy lại trong phụ lục này. Cải tiến, nếu có, là thử nghiệm riêng với phụ lục riêng.

## 4. Chỉ số

Báo cáo theo từng spec, từng lần sinh (trung bình, nhỏ nhất, lớn nhất), và hai mức tổng: **cả 5 spec** (số chính) và **3 spec** có đủ thao tác (add-complete, filter, toggle-all-counter). Không bỏ mức nào.

1. Được chấp nhận / sinh ra.
2. Hợp lệ (PASS cả 3 lần) / được chấp nhận.
3. Hợp lệ và không có cờ `outcome_unobservable`, `weak_oracle` / được chấp nhận.
4. Chỉ số 2 và 3 tính trên **số sinh ra**. Cần thêm vì nhiều kịch bản có thể bị loại: tỉ lệ trên số được chấp nhận khi đó trông cao dù dùng được ít.
5. **Kết quả mong đợi được kiểm tra**, trên 23, theo từng lần sinh. Một kết quả được tính khi có ít nhất một kịch bản hợp lệ vừa làm đúng các thao tác của kết quả đó, vừa có assertion sẽ sai nếu kết quả đó sai. Claude gán nhãn kèm lý do cho từng ca, tác giả duyệt; ghi rõ điều này trong báo cáo.
6. Lý do bị loại (cờ của validator) và phần hỏng của kịch bản không hợp lệ (bước hay assertion).

Đặt cạnh bộ chi tiết của `demo-site` để mô tả, không kiểm định thống kê và không gộp số liệu hai ứng dụng.

## 5. Hạn chế

- Một ứng dụng nhỏ, một model, 3 lần sinh. Không đủ để nói về ứng dụng web nói chung.
- Claude soạn 5 spec (tác giả duyệt), viết công cụ chạy, và cũng là model sinh kịch bản. Các lượt sinh được cách ly khỏi dự án.
- TodoMVC rất phổ biến, nên model có thể đã biết cấu trúc của nó từ dữ liệu huấn luyện, ví dụ đoán đúng selector `.todo-count` dù không quan sát được. Báo cáo nêu số kịch bản hợp lệ dùng selector ngoài phần quan sát.
- Người thiết kế đã biết giới hạn ở mục 2 trước khi đăng ký, nên các dự đoán không mù.
