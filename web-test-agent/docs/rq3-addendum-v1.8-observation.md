# Phụ lục kế hoạch v1.8: thử nghiệm bổ sung phần tử hiển thị vào quan sát trang

23/12/2026 · Quyết định của tác giả, không qua ý kiến giảng viên. Đăng ký trước mọi lượt gọi AI của thử nghiệm này.

**Đây là thử nghiệm bổ sung, thiết kế SAU khi đã biết kết quả RQ3.** Nó không thay thế hay sửa kết quả chính (17/25 và 15/25). Báo cáo phải ghi rõ điều này.

## 1. Câu hỏi và giả thuyết

RQ3 cho thấy 16/18 lỗi bị bỏ sót do khâu kiểm tra kết quả. Một nguyên nhân khả dĩ: bộ quan sát chỉ gửi cho model phần tử tương tác, tiêu đề và ô thông báo, không gửi phần tử **chỉ hiển thị giá trị**.

- **H1 (chính):** khi được thấy các phần tử đó, model sinh ra kịch bản bắt được thêm lỗi, ở bộ **chi tiết**.
- **H2 (dự đoán đối lập):** bộ **mơ hồ** không cải thiện hoặc cải thiện ít hơn. Lý do: prompt đóng băng yêu cầu chỉ dùng `no_error` cho kịch bản thành công khi không có kết quả mong đợi, và bộ mơ hồ không cung cấp kết quả mong đợi. Nếu đúng, quan sát tốt hơn là chưa đủ khi yêu cầu không nói rõ kết quả.

## 2. Điều đã biết trước khi đăng ký

- Toàn bộ kết quả RQ3 v1.5, gồm danh sách lỗi bị bỏ sót và các cờ `needs_counter_display_selector`.
- Bốn lỗi mục tiêu ở mục 5 được chọn **từ danh sách bỏ sót đó**, vì cả hai bộ đều bỏ sót và hậu quả của chúng là một giá trị hiển thị.
- Đã chạy bộ quan sát mới trên trang sạch (không gọi AI): thêm đúng 3 phần tử `#page-indicator`, `#current-page`, `#counter-value`.
- Chưa có lượt gọi AI nào với quan sát mới.

Quy tắc chọn phần tử (mục 3) không nêu tên trang, chức năng hay phần tử nào. Tuy vậy, người thiết kế đã biết lỗi nào bị bỏ sót, nên thử nghiệm **không mù**.

## 3. Thay đổi duy nhất

Thêm vào danh sách tín hiệu trang mọi phần tử thoả tất cả điều kiện: đang hiển thị; có `id` duy nhất trong trang; có chữ trực tiếp của chính nó; không phải và không nằm trong phần tử tương tác, nhãn, tiêu đề h1–h3 hay ô thông báo. Tối đa 20 phần tử mỗi trạng thái (`src/rq3/content-observer.ts`).

Giữ nguyên: 10 spec, prompt `rq1-slice1-v1.4`, validator, trình chạy, model `claude-opus-5-6` effort `high` qua CLI cách ly, 25 lỗi, cách tính. Chương trình tự kiểm tra phần quan sát cũ trùng với v1.5 (mã băm `441fbdb4…`) và dừng nếu khác.

## 4. Các nhánh

| Nhánh | Quan sát | Phạm vi | Lượt gọi |
| --- | --- | --- | --- |
| **Thử nghiệm** | Cũ + phần tử hiển thị | 5 spec × 2 bộ × 3 lần | 30 |
| **Đối chứng đồng thời** | Cũ | `counter`, `navigation` × 2 bộ × 3 lần | 12 |
| Đối chứng lịch sử | Cũ | Dữ liệu v1.5 đã có | 0 |

Đối chứng đồng thời để loại khả năng model hoặc dịch vụ đã đổi so với v1.5. Hai nhánh được gọi xen kẽ theo từng lần sinh. Đối chứng chỉ gồm hai spec chứa lỗi mục tiêu để tiết kiệm hạn mức; so sánh trên ba spec còn lại chỉ dựa vào dữ liệu lịch sử nên yếu hơn.

Ma trận: mọi kịch bản được chấp nhận × (25 lỗi + trang sạch) × 3 lần lặp, cấu hình `baseline`, không LLM.

## 5. Chỉ số và quy tắc quyết định

**Chỉ số chính**, tính riêng từng bộ: số lỗi mục tiêu bắt được trong mỗi lần sinh. Lỗi mục tiêu: `counter_decrement_noop`, `counter_increment_by_two`, `counter_not_reset_on_logout`, `page_indicator_stale`. Một lỗi chỉ được tính khi đối chứng đồng thời **không** bắt được nó ở lần sinh nào.

| Kết luận | Điều kiện |
| --- | --- |
| **Ủng hộ** | Ít nhất 2/4 lỗi mục tiêu, trong ít nhất 2/3 lần sinh |
| **Một phần** | Bắt được ít nhất 1 lỗi mục tiêu nhưng không đạt mức trên |
| **Không ủng hộ** | Không bắt được lỗi mục tiêu nào |

H1 xét theo bộ chi tiết. H2 đúng khi kết luận của bộ mơ hồ thấp hơn bộ chi tiết.

**Chỉ số phụ, luôn báo cáo cùng:**

1. DDR trên cả 25 lỗi so với v1.5, gồm **cả lỗi bắt thêm và lỗi bị mất**.
2. Tỉ lệ kịch bản hợp lệ và báo động giả. Quan sát nhiều hơn có thể làm kịch bản sai nhiều hơn.
3. Cơ chế: số kịch bản có kiểm tra phần tử mới, và số kịch bản mang cờ `outcome_unobservable`.
4. Nhãn nguyên nhân (M1–M5) của các lỗi vẫn bị bỏ sót, theo quy tắc của kế hoạch.

Chỉ mô tả, không kiểm định thống kê, vì chỉ có 4 lỗi mục tiêu và 3 lần sinh.

## 6. Cách chạy

Chạy từ `web-test-agent/`:

1. `npx ts-node scripts/rq3-observation.ts generate`
2. Với mỗi nhánh `treatment`, `control` và mỗi bộ `detailed`, `vague`: `npx ts-node scripts/rq3-matrix-resumable.ts run <bộ> <i>/<n> --config baseline --repeat 3 --scenarios-root experiments/generated-rq3-v1.8-observation/<nhánh> --out reports/defects-v1.8-observation/<nhánh>`, rồi `merge <bộ>` với cùng tham số.
3. `npx ts-node scripts/rq3-observation.ts compare`

- Hết hạn mức hoặc lỗi dịch vụ: ghi `invalid_quota` / `invalid_api`, chạy tiếp bằng cùng lệnh. Lượt đã xong không chạy lại, kể cả khi kết quả xấu.
- Các phần của ma trận được chạy song song. Đơn vị chạy trong lúc máy ngủ bị bỏ và chạy lại, bất kể kết quả.
- Kết quả hoàn chỉnh đầu tiên là kết quả chính thức. Không sửa quy tắc chọn phần tử rồi chạy lại trong phụ lục này.

## 7. Hạn chế

- Một ứng dụng nhỏ, chỉ thêm 3 phần tử. Trang lớn có thể có nhiều phần tử hiển thị hơn và làm model nhiễu; thử nghiệm không đo điều này.
- Quy tắc cần `id` duy nhất. Trang không đặt `id` sẽ không được lợi.
- Lỗi mục tiêu do nhóm tự cài và được chọn sau khi biết kết quả, nên mức cải thiện **không** được dùng để ước lượng cho ứng dụng khác.
- Phép kiểm tra chữ của trình chạy là "có chứa", nên `1` khớp cả với `-1` hoặc `10`. Giữ nguyên như RQ3.
- Mỗi phần tử chỉ gửi giá trị ở trạng thái đầu tiên nhìn thấy (ví dụ `#current-page` là `login`).
