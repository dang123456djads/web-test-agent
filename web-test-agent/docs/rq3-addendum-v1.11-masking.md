# Phụ lục kế hoạch v1.11: tự phục hồi có che lỗi không

24/12/2026 · Quyết định của tác giả, không qua ý kiến giảng viên. Đăng ký trước mọi lượt chạy có lỗi của thử nghiệm này.

**Đây là thử nghiệm bổ sung, thiết kế SAU khi đã biết kết quả RQ2 và RQ3.** Nó không thay thế hay sửa kết quả nào đã có.

## 1. Câu hỏi

Khi một nút hoặc ô nhập **bị mất** hoặc **bị thay bằng bản không hoạt động**, kịch bản không có tự phục hồi sẽ dừng và báo hỏng. Bật tự phục hồi thì kịch bản có tìm sang phần tử khác, chạy tiếp và báo "đạt" không? Nếu có, lỗi đã bị che.

Phân tích phụ của RQ3 thấy 0/717 cặp bị che, nhưng 25 lỗi ở đó không làm mất hay thay phần tử nào. Tự phục hồi chỉ hoạt động khi một bước hỏng, nên bộ lỗi đó không thử được câu hỏi này.

**Dự đoán:**

- **H1:** có ít nhất một cặp bị che.
- **H2:** bản thay thế bị che nhiều hơn phần tử mất, vì bản thay thế vẫn giữ nguyên chữ và kiểu để tự phục hồi nhận ra.
- **H3:** bộ mơ hồ bị che với tỉ lệ cao hơn bộ chi tiết, vì kịch bản của nó kiểm tra kết quả yếu hơn.

## 2. Điều đã biết trước khi đăng ký

- Kết quả RQ2 (tự phục hồi bằng luật: 14/23), RQ3, và 0/717 cặp ở trên.
- Người thiết kế đã đọc mã nguồn phần tự phục hồi và đã thấy các kịch bản, gồm loại kiểm tra kết quả mà chúng dùng. Thử nghiệm **không mù**.
- Đã chạy thử đường ống trên **một** kịch bản với trang sạch và phần tử chỉ đổi mã (không có lỗi): 3/4 phần tử được phục hồi, nút `+` thì không.
- **Chưa** chạy tự phục hồi trên trang có phần tử bị mất hoặc bị thay. Test của các lỗi này chỉ dùng Playwright, không bật tự phục hồi.

## 3. Cách tạo lỗi

Để không chọn lỗi có lợi cho kết luận nào, mỗi kiểu thay đổi được áp dụng cho **cả 13 phần tử** mà người dùng thao tác được trên trang mẫu. Trang mẫu và danh mục 25 lỗi giữ nguyên; thay đổi được đưa vào từ bên ngoài sau khi trang mở.

| Kiểu | Thay đổi | Có phải lỗi không | Kết quả đúng của kịch bản |
| --- | --- | --- | --- |
| `missing` | Phần tử biến mất | Có | Báo hỏng |
| `dead_twin` | Bản giống hệt (chữ, kiểu, thuộc tính) nhưng mã mới, thao tác không có tác dụng | Có | Báo hỏng |
| `renamed` | Vẫn phần tử đó, hoạt động đúng, chỉ có mã mới | **Không** | Đạt |

`renamed` là nhóm so sánh: nó cho biết **lợi ích** của tự phục hồi trên đúng những phần tử dùng để đo **cái giá**.

Mã mới luôn là mã cũ thêm `-v2`. Cách đổi này cố ý dễ nhận ra để tự phục hồi có nhiều cơ hội hoạt động. Vì vậy tỉ lệ bị che là kết quả của một phép thử khắc nghiệt, **không phải ước lượng cho thực tế**.

Test tự động xác nhận trên cả 13 phần tử: `missing` không còn phần tử; `renamed` cho kết quả giống trang gốc; `dead_twin` trông giống bản gốc nhưng cho kết quả khác.

## 4. Kịch bản, cấu hình và số lượt

- **Kịch bản:** các kịch bản Claude đã **hợp lệ** trong RQ3 v1.5: 65 chi tiết, 82 mơ hồ. Không sinh kịch bản mới.
- **Cặp:** (phần tử, kịch bản) khi kịch bản có bước thao tác lên phần tử đó. Ngoài các cặp này không có bước nào hỏng nên tự phục hồi không được gọi. Kịch bản chỉ *kiểm tra* phần tử mà không thao tác thì không tính.
- **Cấu hình:** `baseline` (không tự phục hồi) và `full-agent` không AI (tự phục hồi bằng luật). Ngưỡng và hằng số giữ như RQ2.
- **Lặp:** 2 lần. Mỗi kịch bản cũng chạy trên trang sạch ở cả hai cấu hình.
- **Khác RQ3:** mỗi bước chỉ thử 1 lần (chờ 3 giây) thay vì 3 lần, để rút ngắn thời gian. Trang tĩnh nên thử lại không làm phần tử xuất hiện; nếu trang sạch không đạt thì kịch bản bị loại và được báo cáo.

| Bộ | Kịch bản | Phần tử được dùng | Cặp mỗi kiểu | Lượt chạy |
| --- | --- | --- | --- | --- |
| Chi tiết | 65 | 9/13 | 251 | 3 272 |
| Mơ hồ | 82 | 13/13 | 301 | 3 940 |

Bộ chi tiết không có kịch bản hợp lệ nào dùng bốn phần tử của phần Settings và Profile, nên không kết luận gì về chúng ở bộ này.

## 5. Chỉ số và quy tắc quyết định

Tính riêng từng bộ, không gộp. "Đạt" hay "hỏng" phải giống nhau ở cả 2 lần lặp; nếu khác thì cặp đó là **không so được**.

- **Bị che:** có lỗi, không tự phục hồi thì hỏng, bật tự phục hồi thì đạt.
- **Vẫn bắt được:** bật tự phục hồi vẫn hỏng, chia theo hỏng ở bước thao tác hay ở phần kiểm tra kết quả.
- **Lỗi mất hẳn:** mọi cặp so được của lỗi đó đều bị che, tức cả bộ kịch bản không còn bắt được lỗi.

| Kết luận (tính trên `missing` và `dead_twin`) | Điều kiện |
| --- | --- |
| **Có che ở mức bộ kịch bản** | Ít nhất 1 lỗi mất hẳn |
| **Có che ở mức kịch bản** | Ít nhất 1 cặp bị che, không lỗi nào mất hẳn |
| **Không thấy lỗi bị che** | 0 cặp bị che và không quá 5% số cặp không so được |
| **Chưa kết luận được** | 0 cặp bị che nhưng quá 5% số cặp không so được |

H1 đúng khi ít nhất một bộ rơi vào hai dòng đầu. H2 và H3 so tỉ lệ cặp bị che trên số cặp so được: H2 trong từng bộ, H3 trên `missing` và `dead_twin` cộng lại. H3 kèm bảng theo phần tử, vì hai bộ dùng các phần tử với tần suất khác nhau.

**Luôn báo cáo cùng:**

1. Cơ chế của mỗi cặp bị che: thao tác nhầm sang phần tử khác, hay bấm đúng vào bản thay thế nhưng kịch bản không kiểm tra ra. Trường hợp sau có phần lỗi của kịch bản, không chỉ của tự phục hồi.
2. Lợi ích: tỉ lệ cặp `renamed` được cứu khỏi báo động giả.
3. Bảng theo từng phần tử, và phần tử được chọn thay.

Chỉ mô tả, không kiểm định thống kê: các kịch bản có chung nhiều bước (hầu hết đều đăng nhập) nên các cặp không độc lập.

## 6. Cách chạy

Chạy từ `web-test-agent/`, sau khi phụ lục này đã được commit:

1. `npx ts-node scripts/masking-matrix.ts plan` phải in đúng các con số ở mục 4.
2. Với mỗi bộ `detailed`, `vague` và mỗi phần `i` của `n`: `npx ts-node scripts/masking-matrix.ts run <bộ> <i>/<n>`. Các phần chạy song song được.
3. `npx ts-node scripts/masking-matrix.ts report`, kết quả ở `reports/masking-v1.11/`. Chương trình từ chối tạo báo cáo khi thiếu hoặc thừa một lượt.

- Bị ngắt thì chạy tiếp bằng cùng lệnh. Lượt đã xong không chạy lại, kể cả khi kết quả xấu. Đơn vị chạy trong lúc máy ngủ bị bỏ và chạy lại, bất kể kết quả.
- Kết quả hoàn chỉnh đầu tiên là kết quả chính thức. Không sửa phần tự phục hồi, cách tạo lỗi hay quy tắc rồi chạy lại trong phụ lục này.
- Nếu phát hiện chương trình sai: dừng, ghi lại bằng chứng, sửa bằng một phụ lục mới.

**Phiên bản chương trình khi đăng ký** (`git hash-object`):

| File | Mã |
| --- | --- |
| `src/masking/operators.ts` | `62370e21fea56a8ff37dd00588a9f7ef85d965bb` |
| `src/masking/analyze.ts` | `fcd5e945880f2be19926c3589d2b039e45572f41` |
| `scripts/masking-matrix.ts` | `6806ee874307be280f864148e815c55773582ed7` |
| `src/experiment/experiment-runner.ts` | `59c91b4852cc2a65a85b11681b23303aa135bcdc` |

## 7. Phần có AI

Thử nghiệm này tắt AI. Trong hệ thống đầy đủ, AI được hỏi khi luật không chọn được phần tử, nên nó có thể che thêm lỗi hoặc từ chối đúng. **Kết quả của phụ lục này không nói gì về phần AI.**

Chỉ khi có ít nhất một cặp bị che mới xét chạy thêm phần AI, với một phụ lục riêng nêu số lượt gọi và cần tác giả đồng ý. Nếu không thấy lỗi bị che thì chỉ báo cáo ngắn và dừng, như kế hoạch đã ghi ở F2.

## 8. Hạn chế

- Một ứng dụng nhỏ, 13 phần tử. Trang lớn có nhiều phần tử giống nhau hơn nên có thể dễ nhầm hơn.
- Lỗi do nhóm tự tạo theo quy tắc, không phải lỗi thật.
- `dead_twin` thay đổi hai thứ cùng lúc (mã mới và mất chức năng). Nếu chỉ mất chức năng mà giữ mã cũ thì tự phục hồi không được gọi, nên không có gì để che.
- Không tự phục hồi thì mọi thay đổi đều bị báo hỏng, kể cả `renamed` không phải lỗi. Vì vậy "bắt được" ở đây nghĩa là có báo động để người xem kiểm tra, không phải kịch bản đã chỉ ra đúng lỗi.
