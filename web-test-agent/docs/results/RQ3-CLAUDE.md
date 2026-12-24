# RQ3: phát hiện lỗi cài sẵn bằng kịch bản do Claude sinh (23/12/2026)

Theo kế hoạch v1.3 (mục 2–4) và phụ lục v1.5. 25 lỗi, cấu hình `baseline`, không LLM, 3 lần lặp, 13 884 lượt chạy. Dữ liệu gốc: `reports/defects-v1.5-claude/{detailed,vague}/`. Phân tích: `reports/rq3-analysis-v1.5-claude/{detailed,vague}-audited/` (`npm run rq3:analyze`, chạy riêng từng bộ vì file `_clean-run-*.json` ở thư mục gốc làm công cụ hiểu nhầm cấu trúc).

**Trạng thái:** 3 nhãn M5? đã được tác giả quyết định ngày 23/12/2026 (Claude Code liệt kê bằng chứng và đề xuất, tác giả duyệt). Phân tích phụ về tự phục hồi (mục 10 của kế hoạch) đã xong.

## Kết quả

| Chỉ số | Chi tiết | Mơ hồ |
| --- | --- | --- |
| **DDR_union** | **17/25 (68%)** | **15/25 (60%)** |
| DDR từng lần sinh (1 · 2 · 3) | 17 · 17 · 17 | 15 · 15 · 15 |
| Kịch bản hợp lệ | 65/93 (69,9%) | 82/85 (96,5%) |
| Báo động giả | 28/93 (30,1%) | 3/85 (3,5%) |
| Ô chập chờn | 0 | 0 |

Mỗi lần sinh đều bắt được **đúng cùng một tập lỗi** (hợp của ba lần bằng từng lần). Sinh thêm lần nữa không giúp bắt thêm lỗi trong dữ liệu này.

| Nhóm lỗi | Chi tiết | Mơ hồ |
| --- | --- | --- |
| Kiểm tra dữ liệu nhập | 4/5 | 5/5 |
| Thông báo | 6/6 | 4/6 |
| Thao tác | 4/6 | 4/6 |
| Trạng thái | 1/4 | 0/4 |
| Điều hướng | 2/4 | 2/4 |

## Vì sao bỏ sót

| Nhãn | Chi tiết (8 lỗi) | Mơ hồ (10 lỗi) |
| --- | --- | --- |
| M1 không chạm chức năng | 0 | 0 |
| **M2 kiểm tra (oracle) yếu** | **6** | **8** |
| M3 kịch bản không hợp lệ | 0 | 0 |
| M4 lỗi thực thi | 0 | 0 |
| M5a kiểm tra lệch chỗ | 0 | 2 (`wrong_error_text`, `enter_key_ignored`) |
| M5b thiếu trường hợp con | 2 (`enter_key_ignored`, `password_prefix_match`) | 0 |

- **Kịch bản có đi tới chức năng bị lỗi nhưng không kiểm tra đúng kết quả.** Không lỗi nào bị bỏ sót vì chức năng không được chạm tới.
- **Gộp M2 và M5a: 16/18 trường hợp bỏ sót là do phần kiểm tra kết quả**, chỉ 2/18 do thiếu trường hợp con (M5b, đều ở bộ chi tiết).
- **Ba nhãn quyết định bằng tay:** `password_prefix_match` (chi tiết) là M5b vì chỉ thử mật khẩu đúng, `wrongpassword` và để trống; `wrong_error_text` (mơ hồ) là M5a vì có nhập sai mật khẩu nhưng chỉ kiểm tra thông báo có hiện; `enter_key_ignored` (mơ hồ) là M5a vì có bấm Enter nhưng chỉ kiểm tra `no_error`.
- **Bộ đếm (3 lỗi, cả hai bộ đều bỏ sót):** mọi kịch bản hợp lệ chạm bộ đếm (18 và 11) đều mang cờ `outcome_unobservable`. Ở bộ chi tiết, một số kịch bản còn ghi cờ `needs_counter_display_selector` và giá trị mong đợi (`expected_counter_value:1`, `2`, `3`): model biết cần kiểm tra gì nhưng không có selector, vì bộ quan sát trang không gửi `#counter-value`. Điều này phù hợp với giải thích "giới hạn ở khâu quan sát", nhưng chưa được kiểm chứng bằng thử nghiệm có bổ sung phần tử đó.

## Phân tích phụ: tự phục hồi có che lỗi không

Chạy lại cùng các kịch bản với `--config full-agent --no-llm`, 2 lần lặp, 9 256 lượt. Dữ liệu: `reports/defects-v1.5-claude/{detailed,vague}-full-agent/`, phân tích: `reports/rq3-secondary-v1.5-claude/`. Chỉ mô tả, không thay đổi chỉ số chính.

| | Chi tiết | Mơ hồ |
| --- | --- | --- |
| Lỗi phát hiện: tắt → bật tự phục hồi | 17 → 17 | 15 → 15 |
| Cặp (lỗi, kịch bản) bắt được ở cả hai | 346 | 371 |
| **Cặp bị che** | **0** | **0** |
| Lượt có gọi tự phục hồi | 630/4836 | 492/4420 |
| – trong đó thành "đạt" | 0 | 0 |
| Ô chập chờn | 0 | 0 |

- Tự phục hồi heuristic không che lỗi nào **trong 25 lỗi này**. Không suy ra rằng nó không bao giờ che lỗi: bộ lỗi không được thiết kế để thử điều đó (ví dụ thiếu lỗi làm mất hoặc thay nhầm phần tử), và phần LLM bị tắt. *(Bổ sung 24/12/2026: thử nghiệm riêng với loại lỗi đó cho thấy **có** che lỗi, xem `RQ3-MASKING.md`.)*
- Lượt chạy đầu bị ngắt khi máy ngủ và đã chạy lại toàn bộ (`docs/PROVENANCE-ADDENDA.md`). Cả 3 718 kết quả của lượt bị ngắt trùng với kết quả mới.

## Cách đọc và giới hạn

- **DDR của bộ chi tiết bị thổi phồng:** 23/25 lỗi có kết quả mong đợi tương ứng ngay trong yêu cầu chi tiết (kế hoạch, mục 6.1). Không kết luận yêu cầu chi tiết tốt hơn; chênh lệch chỉ là 2 lỗi.
- **Chưa có đối chứng viết tay**, nên chưa được nói agent hơn hay kém người viết. Reference suite là mức trần theo cấu tạo, không phải đối chứng.
- Hai ma trận chạy song song, khác quy tắc "máy yên tĩnh"; cả 534 lượt trên trang sạch khớp với lần chạy sạch riêng (`docs/PROVENANCE-ADDENDA.md`).
- **Khác quy trình audit:** kế hoạch yêu cầu người audit không thấy kết quả của bộ kia trước khi quyết định. Tác giả đã xem DDR và danh sách lỗi bỏ sót của cả hai bộ trước khi audit.
- Một ứng dụng, lỗi do nhóm tự cài, 3 lần sinh, một model.
