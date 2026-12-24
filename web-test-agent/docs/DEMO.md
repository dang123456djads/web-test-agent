# Kịch bản demo khi bảo vệ

Demo dài khoảng 5 phút, chạy trên máy của bạn, **không cần mạng và không gọi AI**. Nếu máy trục trặc thì mở video dự phòng (khoảng 3 phút 15 giây, có phụ đề, không có tiếng: bạn thuyết minh).

## Chuẩn bị

**Trước buổi bảo vệ một ngày** (trong thư mục `web-test-agent`):

1. Chạy `npm run demo:check`. Lệnh này tự bấm hết các bước dưới đây trong khoảng 1 phút, không hiện cửa sổ nào. Thấy dòng `Demo OK` là máy đã sẵn sàng.
2. Chép video dự phòng ra USB và mở thử trên máy sẽ trình chiếu.
3. Tập đủ một lượt có bấm giờ.

**Trước khi lên trình bày 10 phút:**

1. Cắm sạc, tắt thông báo và các chương trình khác.
2. Chạy `npm run demo`, chờ trình duyệt mở http://localhost:3002. Giữ nguyên cửa sổ lệnh.
3. Bấm **Trình chiếu** để chữ to hơn. Phím 1 đến 5 chuyển trang, Esc để thoát.
4. Mở sẵn video dự phòng và thu nhỏ xuống.

`npm run demo` dùng lịch sử riêng trong `tmp/demo-bao-ve/`, làm mới mỗi lần mở. Dữ liệu nghiên cứu không bị đụng tới.

## Các bước

| Phút | Bấm gì | Nói gì |
|---|---|---|
| 0:00 | Trang **Giới thiệu** | Người dùng nhập yêu cầu bằng tiếng Việt, agent tự kiểm thử trang web và báo lỗi. Chỉ vào bảy bước. |
| 0:30 | **Kiểm thử** → nguồn **Chỉ thư viện** → bản **Bản gốc** → lệnh `Đăng nhập sai` → **Chạy kiểm thử** | Trang đang chạy đúng. Cả 5 kịch bản đều đạt. |
| 1:10 | Bản **Có lỗi: không kiểm tra mật khẩu** → giữ nguyên lệnh → **Chạy kiểm thử** | Cùng một lệnh, nhưng trang này bị cài lỗi. Agent báo lỗi ở 2 trên 5 kịch bản, đúng hai trường hợp nhập sai mật khẩu. Kéo xuống cho xem lý do, rồi bấm vào ảnh chụp để mở lớn: trang báo đăng nhập thành công. |
| 2:10 | Bản **Giao diện đổi: nút Đăng nhập** → lệnh `Đăng nhập thành công` → **Chạy kiểm thử** | Trang vẫn đúng, chỉ mã của nút bị đổi. Agent chờ nút cũ khoảng 15 giây rồi tự tìm lại theo luật. Cả 2 kịch bản đạt. Chỉ vào dòng "đã tìm lại". |
| 3:10 | **Lịch sử** → lượt "Counter: ngay sau khi đăng nhập…" → **Xem chi tiết** | Phần AI viết kịch bản. Đây là lượt chạy thật ngày 24/12/2026, đã ghi từ trước: Claude viết 4 kịch bản từ một câu mô tả, cả 4 đạt. |
| 4:00 | **Kết quả** → RQ1, RQ2, RQ3 | Nói ba con số ở mục dưới. |
| 4:50 | Dừng | Nêu phạm vi của kết luận. |

Trong lúc chờ 15 giây ở bước tự phục hồi, hãy giải thích: công cụ thường dừng ở đây và người kiểm thử phải sửa kịch bản bằng tay.

## Số liệu cần nói đúng

- **RQ1:** 147/178 kịch bản do Claude (`claude-opus-5-6`) viết chạy đạt trên trang không có lỗi (chi tiết 65/93, mơ hồ 82/85).
- **RQ2:** trong 23 thay đổi giao diện: không có cơ chế phục hồi 0, chỉ dùng luật 14, luật kết hợp AI 20.
- **RQ3:** trong 25 lỗi cài sẵn: yêu cầu chi tiết tìm được 17, yêu cầu mơ hồ 15.

Bảng đầy đủ: [`results/report/BANG-SO-LIEU.md`](results/report/BANG-SO-LIEU.md).

## Điều không nên nói

- Đừng nói agent tốt hơn hay kém hơn người: bộ kiểm thử đối chiếu do chính bạn viết.
- Đừng nói các kịch bản ở bước 2 đến 4 do AI viết: chúng nằm trong thư viện có sẵn. Phần AI viết là bước mở từ Lịch sử.
- Đừng gộp Claude với Gemini: ba con số ở trên và lượt mở từ Lịch sử đều là của Claude. Kết quả của Gemini không nằm trong các con số này.
- Đừng nói kết quả đúng cho mọi trang web: thí nghiệm chỉ đo trên một ứng dụng mẫu.

## Khi gặp sự cố

| Tình huống | Cách xử lý |
|---|---|
| Trang không mở, hoặc góc trên hiện "Máy chủ chưa chạy" | Xem cửa sổ lệnh còn mở không. Chạy lại `npm run demo`, mất khoảng 20 giây. |
| Lệnh báo cổng 3002 đang bị dùng | Tắt chương trình đó, hoặc chạy PowerShell: `$env:PORT=3010; npm run demo` |
| Một lượt chạy quá 1 phút không xong | Chuyển sang video, nói: "Tôi xin dùng bản quay sẵn của đúng các bước này." |
| Máy hỏng | Mở video trên máy khác bằng USB. |

## Nếu muốn gọi AI trực tiếp

Không cần cho demo, và có rủi ro: cần mạng, mất khoảng nửa phút, kết quả mỗi lần một khác. Nếu hội đồng yêu cầu: chọn nguồn **AI sinh test**, chọn **Claude**, bản **Bản gốc**, rồi nhập yêu cầu có ghi kết quả mong đợi, ví dụ `Counter: sau khi đăng nhập, bấm + một lần thì bộ đếm hiện 1`. Mỗi lần gọi trừ vào hạn mức gói Claude của bạn.

## Quay lại video

`npm run demo:video` quay lại từ phần mềm thật và lưu vào `tmp/demo-video/demo-du-phong.mp4`. Mất khoảng 5 phút, cần có ffmpeg. Lệnh dừng và báo lỗi nếu một lượt chạy không ra đúng kết quả như trên. Video không nằm trên GitHub vì dung lượng lớn.
