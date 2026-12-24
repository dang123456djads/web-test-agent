# Thử nghiệm bổ sung: tự phục hồi có che lỗi không (F2, 24/12/2026)

Theo phụ lục v1.11 (`docs/rq3-addendum-v1.11-masking.md`), đăng ký trước mọi lượt chạy có lỗi. **Thử nghiệm được thiết kế sau khi đã biết kết quả RQ2 và RQ3**, không thay thế kết quả nào đã có. Dữ liệu: `reports/masking-v1.11/`. Không gọi AI. 7 212 lượt chạy (chi tiết 3 272, mơ hồ 3 940), 2 lần lặp, 0 ô chập chờn, mọi kịch bản đều đạt trên trang sạch, mọi cặp đều so được.

## Trả lời ngắn

**Có.** Khi một phần tử bị mất hoặc bị thay bằng bản không hoạt động, tự phục hồi bằng luật có thể làm kịch bản báo "đạt" và che lỗi. Cả hai bộ đều rơi vào mức nặng nhất của quy tắc: **"Có che ở mức bộ kịch bản"**, tức có lỗi mà không còn kịch bản nào trong bộ bắt được.

Đây là phép thử cố ý khắc nghiệt. Các tỉ lệ dưới đây **không phải ước lượng cho thực tế**.

## Kết quả theo quy tắc đã đăng ký

| | Chi tiết: mất | Chi tiết: thay | Mơ hồ: mất | Mơ hồ: thay |
| --- | --- | --- | --- | --- |
| **Cặp bị che** | **7/251 (2,8%)** | **12/251 (4,8%)** | **15/301 (5,0%)** | **57/301 (18,9%)** |
| – thao tác nhầm sang phần tử khác | 7 | 0 | 15 | 0 |
| – dùng bản thay thế, kịch bản không kiểm tra ra | 0 | 12 | 0 | 57 |
| Vẫn bắt được: hỏng ở bước thao tác | 239 | 193 | 285 | 199 |
| Vẫn bắt được: phần kiểm tra báo lỗi | 5 | 46 | 1 | 45 |
| Lỗi có ít nhất một cặp bị che | 2/9 | 2/9 | 4/13 | 4/13 |
| **Lỗi mất hẳn khỏi cả bộ** | **1** | 0 | **3** | 0 |

- **Lỗi mất hẳn:** mất nút quay lại ở trang About (cả hai bộ); mất nút quay lại ở trang Settings và Profile (bộ mơ hồ; bộ chi tiết không có kịch bản hợp lệ nào dùng hai nút này).
- **H1 đúng:** có cặp bị che ở cả hai bộ.
- **H2 đúng ở cả hai bộ:** bản thay thế bị che nhiều hơn phần tử mất (4,8% so với 2,8%; 18,9% so với 5,0%).
- **H3 đúng:** bộ mơ hồ 72/602 (12,0%), bộ chi tiết 19/502 (3,8%). Chỉ tính 9 phần tử mà cả hai bộ đều dùng, bộ mơ hồ là 63/568 (11,1%).

"Đúng" ở đây chỉ là đúng chiều đã dự đoán, không phải kiểm định thống kê.

## Lợi ích trên cùng các phần tử

Khi phần tử chỉ đổi mã và vẫn hoạt động đúng, tự phục hồi bỏ được báo động giả ở **182/251 (72,5%)** cặp của bộ chi tiết và **265/301 (88,0%)** cặp của bộ mơ hồ. Vậy tự phục hồi có ích, nhưng có cái giá; báo cáo phải nêu cả hai.

| Phần tử | Chi tiết: mất · thay bị che | Chi tiết: đổi mã, cứu được | Mơ hồ: mất · thay bị che | Mơ hồ: đổi mã, cứu được |
| --- | --- | --- | --- | --- |
| `#email` | 0/62 · 6/62 | 62/62 | 0/76 · 21/76 | 76/76 |
| `#password` | 0/62 · 6/62 | 62/62 | 0/76 · 21/76 | 76/76 |
| `#login-btn` | 0/65 · 0/65 | 41/65 | 0/79 · 6/79 | 79/79 |
| `#increment-btn` | 1/15 · 0/15 | 0/15 | 0/8 · 0/8 | 0/8 |
| `#decrement-btn` | 0/6 · 0/6 | 0/6 | 1/6 · 0/6 | 0/6 |
| `#role-select` | 0/15 · 0/15 | 0/15 | 0/8 · 0/8 | 0/8 |
| `#about-link` | 0/6 · 0/6 | 5/6 | 0/5 · 0/5 | 5/5 |
| `#about-back-btn` | **6/6** · 0/6 | 0/6 | **5/5** · 0/5 | 0/5 |
| `#settings-link` | – | – | 0/8 · 0/8 | 8/8 |
| `#settings-back-btn` | – | – | **6/6** · 0/6 | 0/6 |
| `#profile-link` | – | – | 0/3 · 0/3 | 3/3 |
| `#profile-back-btn` | – | – | **3/3** · 0/3 | 0/3 |
| `#logout-btn` | 0/14 · 0/14 | 12/14 | 0/18 · 9/18 | 18/18 |

## Vì sao lỗi bị che

Phần này là phân tích **sau khi thấy kết quả**, không nằm trong quy tắc đã đăng ký.

**Cần hai điều cùng lúc:** tự phục hồi tìm ra một phần tử khác, **và** kịch bản kiểm tra kết quả quá yếu. Đọc phần kiểm tra của cả 91 cặp bị che thì không cặp nào kiểm tra tác dụng của đúng bước đã bị thay:

| Bộ | Phần kiểm tra của các cặp bị che | Số cặp |
| --- | --- | --- |
| Mơ hồ | Chỉ kiểm tra có thông báo lỗi hiện ra, không kiểm tra nội dung | 42 |
| Mơ hồ | Chỉ kiểm tra "không phát sinh lỗi" | 29 |
| Mơ hồ | Một nút luôn hiển thị, dù bước trước có tác dụng hay không | 1 |
| Chi tiết | Thông báo "nhập đầy đủ email và mật khẩu", vẫn đúng khi ô nhập không nhận dữ liệu | 12 |
| Chi tiết | Phần tử vẫn hiển thị dù không quay lại hay không bấm đúng nút | 7 |

Điều này khớp với kết quả chính của RQ3: nguyên nhân lớn nhất của lỗi bị bỏ sót là phần kiểm tra kết quả.

**Vì sao mất nút quay lại thì luôn bị che.** Với mô tả "Quay lại Dashboard (trang About)", bộ luật cho nút thật và liên kết "About" cùng 0,995 điểm, vì chữ "About" trong mô tả trùng với chữ của liên kết. Hệ quả:

- Nút chỉ đổi mã: hai phần tử bằng điểm, bộ phục hồi từ chối vì mơ hồ. Đây là lý do cứu được 0 cặp.
- Nút mất hẳn: chỉ còn liên kết sai, không còn gì để so, nên nó được chọn với điểm rất cao.

Vậy bước chặn "mơ hồ" chỉ có tác dụng khi phần tử đúng **còn** trên trang. Đã kiểm tra bằng cách cho bộ phục hồi chấm điểm riêng ba nút quay lại, mỗi nút một mô tả lấy từ kịch bản.

**Khi phần tử mất mà bộ phục hồi vẫn chọn phần tử khác** (chắc chắn là chọn sai): bộ chi tiết 16 cặp, 7 bị che; bộ mơ hồ 19 cặp, 15 bị che. Các cặp còn lại vẫn báo hỏng ở phần kiểm tra hoặc ở bước sau.

## Đọc cho đúng

- **Bộ chi tiết không hẳn "chống che lỗi" tốt như con số.** Trong 46 cặp thay thế mà phần kiểm tra báo lỗi, 16 cặp cũng báo lỗi khi phần tử chỉ đổi mã. Chúng hỏng vì phần kiểm tra dùng mã cũ, không phải vì nhận ra chức năng đã mất. Tự phục hồi chỉ sửa bước thao tác, không sửa phần kiểm tra. Cùng lý do đó làm bộ chi tiết còn 28 báo động giả khi đổi mã.
- **Không mâu thuẫn với 0/717 cặp ở `RQ3-CLAUDE.md`.** 25 lỗi ở đó không làm mất hay thay phần tử nào nên tự phục hồi hầu như không có dịp che. Hai kết quả phải được nêu cùng nhau.
- "Bắt được" nghĩa là có báo động để người xem kiểm tra, không phải kịch bản đã chỉ ra đúng lỗi. Khi tắt tự phục hồi, mọi thay đổi đều bị báo hỏng, kể cả đổi mã vô hại.

## Giới hạn

- Một ứng dụng nhỏ, 13 phần tử, lỗi do nhóm tự tạo theo quy tắc; mã mới `-v2` cố ý dễ nhận ra. Thử nghiệm không mù (phụ lục, mục 2).
- Các cặp không độc lập vì hầu hết kịch bản có chung bước đăng nhập. Chỉ mô tả, không kiểm định thống kê. Không gộp hai bộ.
- **Phần AI bị tắt.** Kết quả không nói gì về tự phục hồi có AI. Theo phụ lục, có cặp bị che thì được *xét* chạy thêm phần AI, với phụ lục riêng và sự đồng ý của tác giả.
- Không sửa bộ phục hồi dựa trên kết quả này rồi chạy lại trong cùng phụ lục.

## Gợi ý cho người dùng công cụ

Chưa được kiểm chứng bằng thử nghiệm:

1. Bước nào được tự phục hồi thì báo cáo nên ghi "đạt, cần xem lại" thay vì "đạt".
2. Kịch bản nên kiểm tra tác dụng của bước cuối, không chỉ "không có lỗi".
3. Bộ phục hồi nên từ chối khi phần tử thay thế khác loại với phần tử cũ (ví dụ nút thành liên kết).

## Kiểm tra lại

`npx ts-node scripts/masking-matrix.ts report` tạo lại các bảng từ dữ liệu gốc. Các số chính đã được đếm lại bằng một đoạn mã Python viết riêng từ `_parts/*.jsonl`, khớp hoàn toàn.
