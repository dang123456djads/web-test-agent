# Hướng dẫn chạy lại nghiên cứu

Tài liệu này dành cho người muốn kiểm tra kết quả trên máy của mình. Có ba mức, mức sau tốn công hơn mức trước. **Mức 1 và 2 không gọi AI**, không cần tài khoản hay khoá API nào.

| Mức | Trả lời câu hỏi | Cần có |
|---|---|---|
| 1. Kiểm tra dữ liệu | Số trong báo cáo có đúng là tính từ dữ liệu đã lưu không? | Git, Node.js ≥ 20 |
| 2. Chạy lại trên trình duyệt | Chạy lại các kịch bản đã lưu thì có ra cùng kết quả không? | Thêm thư viện và Chromium |
| 3. Sinh lại bằng AI | Gọi AI lần nữa thì kịch bản có cho kết quả tương tự không? | Thêm Claude Code đã đăng nhập |

## Tải về

```bash
git clone --branch tool/exploratory-sites -c core.longpaths=true https://github.com/dang123456djads/web-test-agent.git
cd web-test-agent
```

Phải ghi rõ nhánh `tool/exploratory-sites`: nhánh mặc định `main` là bản cũ, chưa có dữ liệu và công cụ này.

Trên Windows **phải có `-c core.longpaths=true`**: vài file dữ liệu có tên rất dài, thiếu tuỳ chọn này thì git dừng giữa chừng và bỏ sót file. Nên đặt ở thư mục có đường dẫn ngắn.

Mọi lệnh bên dưới chạy từ thư mục gốc vừa tải về, trừ khi ghi khác.

## Mức 1. Kiểm tra dữ liệu

```bash
node tools/replication/replicate.js --data-only
```

Lệnh này kiểm tra bốn việc: tải về đủ file; các file đóng băng không bị sửa (so mã SHA-256 ghi trong kế hoạch); mọi bảng, hình và tài liệu kết quả khớp với số tính lại từ từng lượt chạy. Kết quả đúng là bốn dòng `ĐẠT` và `KẾT LUẬN: khớp.`

- Bảng và hình: [results/report/BANG-SO-LIEU.md](results/report/BANG-SO-LIEU.md)
- Mỗi số lấy từ file nào: [results/report/TRUY-VET.md](results/report/TRUY-VET.md)

## Mức 2. Chạy lại trên trình duyệt

Cài một lần:

```bash
cd web-test-agent
npm ci
npx playwright install chromium
cd ..
```

Rồi chạy:

```bash
node tools/replication/replicate.js
```

Mức thường có 2.298 lượt, mất **17 phút** trên máy của tác giả (20 luồng CPU, 6 trình duyệt song song). Thêm `--all` để chạy cả 9.903 lượt, ước tính khoảng 75 phút. Đừng để máy ngủ và đừng chạy việc nặng khác trong lúc này.

Công cụ chạy lại từng kịch bản đã lưu, mỗi lượt một lần, và so **từng lượt** với dữ liệu gốc: đạt hay lỗi, thất bại ở bước nào, với RQ2 thì cả trạng thái phục hồi.

| Phần | Mức thường | Thêm khi có `--all` |
|---|---|---|
| RQ1: kịch bản có hợp lệ trên trang sạch không | cả 178 kịch bản | |
| RQ2: phục hồi khi giao diện thay đổi | 25 thay đổi × 3 điều kiện | |
| RQ3: phát hiện 25 lỗi cài sẵn | lần sinh 1 của mỗi bộ yêu cầu | lần sinh 2 và 3 |
| Bộ test do tác giả viết (RQ3 và RQ4) | cả 10 file | |
| Thử nghiệm bổ sung v1.8 | | cả 180 kịch bản |

Kết quả nằm trong `web-test-agent/tmp/tai-lap-<thời điểm>/`: `KET-QUA.md` là bảng so sánh, `luot-chay.jsonl` là từng lượt. Dữ liệu gốc không bị ghi đè.

**Phần Claude ở RQ2.** Công cụ không gọi Claude mà dùng lại câu trả lời đã lưu trong `reports/mutations-v1.7-claude/_llm-calls.jsonl`, và chỉ dùng khi câu hỏi gửi đi giống hệt câu đã ghi. Vì vậy phần này kiểm tra được đường đi từ trang web đến kết luận, **không** kiểm tra được Claude có trả lời giống lần trước không.

**Nếu có khác biệt.** Mỗi thao tác chỉ được chờ 3 giây, nên máy yếu hoặc đang bận có thể làm một lượt đạt thành lỗi. Đóng bớt chương trình rồi chạy lại với ít tiến trình hơn: `--workers 2`. Nếu khác biệt vẫn còn ở cùng một lượt thì đó là khác biệt thật, nên ghi lại.

## Mức 3. Sinh lại bằng AI

Mức này **gọi Claude thật và tính vào hạn mức tài khoản của bạn**. Cần [Claude Code](https://code.claude.com) đã đăng nhập (`claude auth login`). AI không trả lời giống hệt nhau mỗi lần, nên không kỳ vọng ra đúng từng con số; hãy so khoảng kết quả.

**Chỉ làm trên một bản tải về riêng**, và chuyển thư mục kết quả tương ứng ra chỗ khác trước khi chạy. Nếu để nguyên, lệnh sinh kịch bản thấy đã có kết quả nên không gọi AI, còn lệnh RQ2 thêm một file mới vào cạnh file cũ. Các lệnh dưới đây chạy trong thư mục `web-test-agent`. Đọc phụ lục đăng ký trước.

| Phần | Số lượt gọi | Lệnh | Thư mục kết quả | Đăng ký |
|---|---|---|---|---|
| RQ1, RQ3: sinh kịch bản | 30 | `npx ts-node scripts/rq1-claude-official.ts generate`, rồi `clean` | `experiments/generated-rq3-v1.5-claude/` | [v1.5](rq3-analysis-plan-v1.5-addendum.md) |
| RQ2: tìm lại phần tử | 36 | `npx ts-node scripts/rq2-claude-official.ts run` | `reports/mutations-v1.7-claude/` | [v1.7](rq2-addendum-v1.7.md) |
| Thử nghiệm bổ sung | 42 | `npx ts-node scripts/rq3-observation.ts generate` | `experiments/generated-rq3-v1.8-observation/` | [v1.8](rq3-addendum-v1.8-observation.md) |

Sau khi sinh lại, chạy ma trận lỗi cho kịch bản mới (`<bộ>` là `detailed` hoặc `vague`, không gọi AI):

```bash
npx ts-node scripts/rq3-matrix-resumable.ts run <bộ> 0/1 --config baseline --repeat 3 --scenarios-root experiments/generated-rq3-v1.5-claude --out <thư mục mới>
npx ts-node scripts/rq3-matrix-resumable.ts merge <bộ> --config baseline --repeat 3 --scenarios-root experiments/generated-rq3-v1.5-claude --out <thư mục mới>
```

## Đã kiểm tra thế nào

Ngày 24/12/2026, Claude Code làm đúng các bước này theo yêu cầu của tác giả, trên máy của tác giả, với một bản tải về mới (commit `d2b5d8a` cộng các file của bước G1 và G3, không có `.env`, không có `node_modules`), Windows 11, Node 22.23.3, Playwright 1.63.0:

| Việc | Kết quả |
|---|---|
| Mức 1 | cả bốn dòng `ĐẠT` |
| Mức 2, mức thường | 2.298/2.298 lượt giống dữ liệu gốc, cả 9 số liệu chính khớp ([bảng so sánh](results/tai-lap/2026-12-24.md)) |
| Mức 2, `--all` | **chưa chạy trọn**; chạy thử 208 lượt lấy từ phần chỉ có ở `--all`, 0 lượt khác |
| Bộ test của phần mềm (`npm test`) | 776/776 đạt, `tsc` 0 lỗi, build được giao diện |
| Bài kiểm của công cụ nghiên cứu (`node --test`) | lần đầu 55/56, hai lần sau 56/56 (xem dưới bảng) |
| Mức 3 | không chạy lại, vì cần gọi AI |

**Một lần lỗi chưa rõ nguyên nhân.** Bài "matrix run" của `tools/baseline-runner` lỗi một lần, và chi tiết của lần đó không được giữ lại. Chạy lại 7 lần trên cùng bản tải về (2 lần cùng cả bộ, 2 lần riêng, 3 lần khi máy cố ý bị làm bận) đều đạt. Ở Mức 2, cả 520 lượt dùng công cụ này đều khớp dữ liệu gốc.

Mức 1 cũng đạt trên bản tải thẳng từ GitHub (commit `9242e57`). Hai điểm khác một máy hoàn toàn mới: Mức 2 chạy trên bản lấy từ kho trên máy, và Chromium đã có sẵn từ trước.

## Giới hạn

- Chạy lại cho thấy phép đo lặp lại được. Nó không làm kết quả đúng cho ứng dụng khác: mọi số liệu đến từ một ứng dụng thử nghiệm và một mô hình.
- Hai phần do người làm không chạy lại được: 3 nhãn lý do bỏ sót do tác giả duyệt, và việc viết bộ test của tác giả.
- Mới thử trên Windows 11. Công cụ không dùng gì riêng của Windows, nhưng macOS và Linux chưa được kiểm tra.
- Kết quả cũ của Gemini (tháng 10) được giữ lại nhưng không nằm trong phần chạy lại này.
