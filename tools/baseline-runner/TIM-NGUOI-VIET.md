# A4: tìm người viết bộ test đối chứng

Tài liệu cho tác giả, **không gửi cho người viết**. Chỉ gửi `baseline-kit/goi-nguoi-viet.zip`.

## Chọn ai

Bắt buộc:

- Viết được test web cơ bản bằng Playwright, hoặc biết Selenium/Cypress và JavaScript.
- Chưa từng xem kho mã, danh sách lỗi hay kết quả của đề tài.
- Không phải thành viên nhóm, và không nhận chỉ dẫn từ nhóm về nội dung test.

Nên có: đã học môn kiểm thử, hoặc từng thực tập kiểm thử. Người càng có kinh nghiệm thì phép so sánh với agent càng thuyết phục.

Tìm ở: bạn cùng khoá, nhóm lớp kiểm thử phần mềm, câu lạc bộ lập trình, anh chị khoá trên.

## Tin nhắn mẫu

> Chào bạn, mình đang làm nghiên cứu khoa học sinh viên về kiểm thử web và cần một người viết giúp bộ test Playwright độc lập để làm mốc so sánh.
>
> Việc cần làm: viết 10 file test bằng JavaScript cho một trang web nhỏ (đăng nhập, bộ đếm, chọn vai trò, điều hướng, đăng xuất), dựa trên yêu cầu có sẵn. Mình gửi một gói zip có hướng dẫn, làm trên máy bạn, không cần cài gì ngoài Node.js và Playwright.
>
> Điều kiện: biết Playwright cơ bản, tự viết và không dùng AI, chưa xem mã nguồn dự án của mình. Bạn ghi lại số giờ làm và ký một bản cam kết ngắn.
>
> Bạn có thể giúp mình trước ngày ___ không? Mình sẽ ghi lời cảm ơn trong báo cáo nếu bạn đồng ý.

Điền ngày cần xong. Nếu có thù lao thì nói rõ từ đầu, và không gắn thù lao với kết quả.

## Không được nói với người viết

- Số lỗi, loại lỗi, chức năng nào có lỗi, hay việc giao diện sẽ bị thay đổi.
- Kết quả của agent, lỗi agent bỏ sót, hay kỳ vọng của nhóm.
- Nhận xét rằng test "còn thiếu" chỗ nào. Chỉ được báo lỗi định dạng, hoặc test không đạt trên trang bình thường.

Người viết hỏi về nội dung yêu cầu thì trả lời: "Bạn tự quyết định theo yêu cầu và trang đang chạy." Ghi lại mọi câu hỏi và câu trả lời.

## Khi nhận lại

1. Kiểm tra đủ 10 file trong `specs/`, `time-log.csv` và `ATTESTATION.md` đã ký.
2. Chép 10 file vào `baseline-kit/specs/` (xoá `example.js` ở đó).
3. Nhắn Claude "đã nhận bộ đối chứng". Claude kiểm tra trên trang sạch, đóng băng, rồi mới chạy trên lỗi (E3, E4).

Gói được tạo bằng `node tools/baseline-runner/make-writer-pack.js`.
