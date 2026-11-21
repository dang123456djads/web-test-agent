# Phụ lục kế hoạch v1.4 (nháp): baseline viết tay và RQ4

Nov 21, 2026 · @Hải Đnagư

## 1. Mục đích và trạng thái

Phụ lục này đăng ký trước cách định nghĩa, viết, đóng băng và chạy bộ baseline Playwright viết tay, cùng hai chỉ số của RQ4, **trước khi** bất kỳ baseline nào được chạy trên lỗi hay đột biến. Kế hoạch v1.3 chỉ ghi baseline là "bộ test Playwright viết tay từ chính các spec" (mục 5, trạng thái PENDING) mà chưa nói định dạng, cách chạy hay cách đếm.

- **Giữ nguyên từ v1.3:** cấu hình sinh kịch bản, 10 spec đóng băng, 25 đột biến (23 phá vỡ + 2 đối chứng), 25 lỗi chức năng, các quy tắc `invalid_*` và A5, harness, và các file trong tập đóng băng.
- **Thêm mới:** định nghĩa baseline viết tay (mục 2), quy trình viết và đóng băng (mục 3), chỉ số (mục 4).
- **Trạng thái tại ngày 21/11/2026:** chưa có bộ baseline viết tay nào; chưa chạy baseline viết tay trên bất kỳ lỗi hay đột biến nào; runner mới chỉ được kiểm tra bằng spec mẫu trên ứng dụng sạch.

## 2. Định nghĩa bộ baseline viết tay

Baseline là một bộ mã Playwright do người viết từ đúng 10 spec đóng băng mà agent cũng nhận (5 spec × 2 bộ `demo-site` và `demo-site-vague`), không dùng LLM và không tự sửa. Mười bản sao chỉ đọc của spec đã được kiểm băm và khớp băm đóng băng.

| Yếu tố | Quy định |
| --- | --- |
| Đầu vào của người viết | 10 spec trong `baseline-kit/specs-input/` và ứng dụng sạch chạy cục bộ (cổng 8181) |
| Định dạng | Một module CommonJS mỗi spec trong `baseline-kit/specs/*.js`, xuất `{ id, specId, title, run(page, helpers) }` |
| Thư viện | Gói `playwright` và một helper `expect` tối thiểu (chưa cài `@playwright/test`) |
| Runner | `tools/baseline-runner/run-baseline.js` (nhánh `tool/baseline-runner`, commit `bfb0ee0`) |
| Bơm lỗi và đột biến | Dùng chính `PageManager` và hàm bơm của `ExperimentRunner`, không sao chép logic |
| Thời gian chờ hành động | 3000 ms, bằng harness của agent |
| Thử lại | Baseline thử 1 lần mỗi bước; harness của agent thử 3 lần mỗi bước. Lần lặp cả bộ là 3 ở cả hai phía |
| Chế độ cho người viết | `--clean-only`: chỉ chạy ứng dụng sạch, không in thông tin về lỗi hay đột biến |

Đầu ra của lỗi dùng cùng định dạng ma trận lỗi của harness. Bản ghi đột biến có thêm trường `scenarioId` và gộp nhiều spec cho mỗi đột biến, nên chỉ số đột biến của baseline được tính riêng theo mục 4, không đưa qua `rq3:analyze` (công cụ này sẽ coi mỗi spec là một lần sinh và để trống nhãn M5).

## 3. Quy trình viết và đóng băng

Bộ baseline chỉ được chỉnh khi chạy trên ứng dụng sạch. Từ lúc đóng băng, không được sửa sau khi đã thấy bất kỳ kết quả nào trên lỗi hay đột biến.

1. Người viết đọc 10 spec trong `specs-input/` và dùng ứng dụng sạch trên trình duyệt. Người viết không mở View source, DevTools Sources, thư mục kho mã, danh sách lỗi hay đột biến, và lịch sử git.
2. Người viết viết một module cho mỗi spec (10 module) và chỉnh chỉ bằng `--clean-only` cho đến khi tất cả đạt trên ứng dụng sạch.
3. Người viết ghi giờ vào `time-log.csv` và điền `ATTESTATION.md` (tên, ngày, xác nhận các điều cấm ở bước 1).
4. Người giám sát chép 10 module sang experiments/baseline-independent/ (đường dẫn được git theo dõi), tính SHA-256 từng file, ghi bảng băm vào tệp riêng docs/rq3-baseline-freeze-v1.md rồi commit kèm tag rq3-baseline-freeze-v1, **trước** lần chạy đầu tiên trên lỗi hay đột biến.
5. Người giám sát chạy một lần: `--defects all --repeat 3`, rồi đột biến tương ứng, không chạy thêm lần nào khác.
6. Nếu sau đó phát hiện lỗi do chính người viết (ví dụ spec sai trên ứng dụng sạch), bản sửa được lưu thành phiên bản mới và báo cáo cả hai kết quả, không thay thế bản đã đóng băng.

Kết quả trên lỗi và đột biến chỉ được xem sau bước 5, khi bộ baseline đã đóng băng. Người giám sát là người biết danh sách lỗi, nên người viết nên là một người khác nếu có thể.

Cơ chế đóng băng: bảng băm của kế hoạch v1.3 không sửa được vì chính kế hoạch đã đóng băng, nên bảng băm của 10 module nằm trong một tệp riêng docs/rq3-baseline-freeze-v1.md, tạo lúc đóng băng; phụ lục này không bị sửa sau khi đăng ký. `tools/check-frozen.js` được mở rộng theo kiểu chỉ thêm: đọc thêm bảng của tệp đóng băng đó và in riêng dòng "addendum rows: 10, mismatches: 0"; 22 dòng cũ và dòng "effective rows: 22" không đổi. Mã băm của chính phụ lục, commit và tag được ghi vào `docs/PROVENANCE-ADDENDA.md`. Thư mục `baseline-kit/` không được git theo dõi nên không dùng làm bản đóng băng.

## 4. Chỉ số RQ3 và RQ4

**RQ3.** Quy tắc của kế hoạch v1.3 (dòng 126–130) áp dụng nguyên văn cho từng module baseline, coi mỗi module là một scenario. Module hợp lệ khi PASS trên bản sạch cả 3 lần. Module kill lỗi d khi FAIL dưới d cả 3 lần; kết quả trộn lẫn là chập chờn (flaky) và không phải kill. Một lỗi bị phát hiện khi có ít nhất một module hợp lệ kill nó. Với một bộ viết tay phẳng, chỉ có một "generation", nên DDR\_baseline = số lỗi bị phát hiện chia 25, để so với DDR\_union và DDR\_per\_generation (mean, min, max) của bộ agent. Các quy tắc gộp theo generation và quy tắc A5 của v1.3 không áp dụng cho baseline. Trường hợp module không hợp lệ được báo cáo riêng và không tính vào chỉ số. Báo cáo: số lỗi bị phát hiện trên 25 của baseline, của từng lần sinh agent, và danh sách lỗi mà hai bên bất đồng. Không suy ra "agent hơn baseline" khi chưa có bộ baseline đóng băng. Tổng hợp bằng một lệnh `summarize.js` sẽ được thêm vào nhánh `tool/baseline-runner` và commit trước khi chạy.

**RQ4.** Đơn vị đo là một đột biến trong 23 đột biến phá vỡ. Hai đột biến đối chứng chỉ dùng để xác nhận baseline vẫn đạt.

| Chỉ số | Agent | Baseline viết tay |
| --- | --- | --- |
| Can thiệp thủ công (số đột biến cần sửa ít nhất một chỗ) | Số đột biến tự sửa không xử lý được: 3 (có LLM, N = 1) và 9 (heuristic); cập nhật khi lặp ít nhất 3 lần | Số đột biến làm ít nhất một module hợp lệ thất bại cả 3 lần (không có tự sửa); trường hợp chập chờn ghi riêng |
| Thời gian bảo trì | Thời gian máy chạy tự sửa cộng thời gian sửa tay các đột biến còn lại | Thời gian sửa tay mỗi đột biến, đo bằng đồng hồ |

Quy trình đo thời gian cho baseline: mỗi đột biến được áp dụng riêng lên bộ đã đóng băng, theo thứ tự ngẫu nhiên (hạt giống ghi trong nhật ký). Đồng hồ chạy từ lúc người sửa thấy spec thất bại đến lúc cả 10 spec đạt lại trên bản đột biến đó. Sau mỗi lần, bộ được khôi phục về bản đóng băng. Ghi thêm các file đã sửa và số dòng đổi vào `maintenance-log.csv`.

## 5. Hạn chế đã biết

Baseline này không mù hoàn toàn, và các nguyên nhân đã biết được nêu ra đây để đọc kết quả đúng mức.

- **Mã nguồn trang lộ mã lỗi.** Các nhánh kiểm tra lỗi nằm ngay trong các handler sạch của `index.html` (khoảng dòng 308–457), nên không thể bỏ riêng khỏi bản phục vụ; người viết có thể thấy mã này qua View source. Biện pháp chỉ gồm bản cam kết `ATTESTATION.md` và quy tắc trong README.
- **Tác giả biết danh sách lỗi.** Tác giả đã thiết kế lỗi và đột biến. Nếu tác giả tự viết baseline thì chỉ đạt được "mù về hành vi" (chỉ dựa vào spec và ứng dụng sạch, đóng băng trước khi chạy lỗi), không phải mù thật.
- **Thử lại khác nhau.** Harness thử mỗi bước 3 lần còn baseline thử 1 lần. Baseline có thể hơi bất lợi với giao diện chậm, nhưng được bù bằng cơ chế tự đợi của Playwright với thời gian chờ 3000 ms.
- **Spec đóng băng chứa chữ "defect".** `login.json` dòng 17 có cụm "no defect flag" và không sửa được vì đã đóng băng. Cụm này chỉ cho biết có cờ lỗi, không nêu lỗi nào, và người viết vốn được biết có lỗi gài sẵn.
- **Một ứng dụng, một người viết.** Baseline do một người viết; độ dày và phong cách có thể khác nếu người khác viết.
- **Thiên lệch thời gian.** Người sửa cũng là người viết nên sửa nhanh hơn thực tế; đây là thiên lệch có lợi cho baseline.

## 6. Quyết định còn mở

| Quyết định | Đề xuất | Cần để |
| --- | --- | --- |
| Model sinh kịch bản | Giữ `gemini-3.6-flash` nếu dịch vụ phục hồi; nếu không, đổi sang `gemini-3.5-flash-lite` (id cố định), thư mục đầu ra mới, hai đơn vị v1.3 xem là bị hủy do lỗi dịch vụ | Chạy RQ1 và RQ3 phần sinh |
| Người viết baseline | Một bạn cùng khóa, vì tác giả biết danh sách lỗi | Giảm thiên lệch của RQ3 và RQ4 |
| Ứng dụng thứ hai cho RQ1 | Một ứng dụng mã nguồn mở chạy cục bộ (ví dụ TodoMVC), chỉ đo sinh và thực thi, không đột biến hay lỗi | RQ1 nói "các ứng dụng" số nhiều |

Cả ba mục phải được chốt và ghi ngày trước khi chạy bước tương ứng; việc đổi model phải nêu lý do là lỗi dịch vụ, không dựa trên kết quả.
