# Hướng dẫn cho người viết test

Cảm ơn bạn đã giúp. Bạn sẽ tự viết 10 test cho một trang web nhỏ. Bộ test này là mốc so sánh trong một nghiên cứu, nên chỉ có giá trị khi bạn viết **độc lập**, chỉ dựa vào yêu cầu và những gì trang web hiển thị. Đọc hết trang này trước khi bắt đầu.

## 1. Cài đặt (một lần)

Cần Node.js 20 trở lên. Mở cửa sổ lệnh trong thư mục này và chạy:

```
npm install
npx playwright install chromium
```

## 2. Việc cần làm

1. Chạy `npm run app`, rồi mở http://127.0.0.1:8181/ để dùng thử trang web.
2. Đọc 10 yêu cầu trong `specs-input/`: 5 bản chi tiết (`demo-site`) và 5 bản ngắn (`demo-site-vague`). Tài khoản thử có sẵn trong đó.
3. Viết **đúng 10 file** trong `specs/`, mỗi yêu cầu một file. Mẫu: `specs/example.js`. Một file được phép kiểm tra nhiều trường hợp.
4. Chạy `npm test`. Mỗi test được chạy 3 lần và phải đạt cả 3. Chạy `npm test -- --headed` để nhìn trình duyệt.
5. Xoá `specs/example.js`, điền `time-log.csv` và ký `ATTESTATION.md`.
6. Gửi lại thư mục `specs/`, `time-log.csv` và `ATTESTATION.md`. **Không gửi `node_modules`.**

## 3. Được dùng

- 10 yêu cầu trong `specs-input/` (không sửa).
- Trang web đang chạy, qua giao diện nhìn thấy được: bấm, gõ, chọn, đọc chữ.
- Tài liệu chính thức của Playwright.

## 4. Không được dùng

- **"View source", công cụ nhà phát triển của trình duyệt (F12)**, Playwright codegen hoặc Inspector, hay tải mã HTML của trang. File `app.dat` chứa trang web, đừng giải mã. Lỡ thấy thì dừng lại và báo cho người gửi.
- **AI (ChatGPT, Claude, Gemini, Copilot…)** để viết, sửa hay gợi ý test. Tắt tính năng gợi ý mã bằng AI trong trình soạn thảo.
- Kho mã của dự án, test của người khác, hay kết quả nào của nghiên cứu.
- Trong test: `page.evaluate`, `$eval`, `addInitScript`, `exposeFunction`, biến `window` của trang, và tham số trên URL.

Không chắc điều gì được phép thì hỏi trước khi xem.

## 5. Cách viết

- Tìm phần tử theo thứ người dùng thấy: `getByRole`, `getByLabel`, `getByPlaceholder`, `getByText`.
- Chăm chút đều cho mọi yêu cầu. Đừng đoán xem nghiên cứu quan tâm chỗ nào.
- Yêu cầu bản ngắn không nêu kết quả mong đợi: tự quyết định cần kiểm tra gì, dựa vào yêu cầu và trang đang chạy.
- Mỗi thao tác chờ tối đa 3 giây, cả test tối đa 60 giây.
- Chỉ dùng gói `playwright` có sẵn.

## 6. Sau khi gửi

Bộ test được khoá lại. Bạn **không sửa** test nữa, kể cả khi nghe được kết quả. Nếu có test không chạy được trên máy của nhóm, người gửi sẽ chỉ báo lỗi trên trang bình thường để bạn sửa trước khi khoá.

`time-log.csv`: mỗi buổi làm một dòng, gồm ngày, giờ bắt đầu, giờ kết thúc, số phút, việc làm (`reading`, `exploring-app`, `writing`, `running`, `fixing`, `other`) và ghi chú.
