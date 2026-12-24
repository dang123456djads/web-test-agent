# Tự phục hồi có che lỗi không (phụ lục v1.11)

Tạo tự động bởi `scripts/masking-matrix.ts report`, 2026-12-24T10:34:15.323Z. Không gọi AI.

## Bộ chi tiết

**Kết luận theo quy tắc đã đăng ký:** Có che ở mức bộ kịch bản: có lỗi không còn kịch bản nào bắt được khi bật tự phục hồi.

Kịch bản: 65. Không đạt trên trang sạch ở lượt này: 0. Ô chập chờn: 0.

| | Mất phần tử | Thay bằng bản không hoạt động |
| --- | --- | --- |
| Cặp so được / tổng số cặp | 251/251 | 251/251 |
| **Bị che** | **7/251 (2,8%)** | **12/251 (4,8%)** |
| – do thao tác nhầm sang phần tử khác | 7 | 0 |
| – do bấm vào bản thay thế mà kịch bản không kiểm tra ra | 0 | 12 |
| Vẫn bắt được: không tìm ra phần tử thay thế | 239 | 193 |
| Vẫn bắt được: bước kiểm tra kết quả báo lỗi | 5 | 46 |
| Lỗi có ít nhất một cặp bị che / số lỗi | 2/9 | 2/9 |
| Lỗi mất hẳn khỏi cả bộ | 1: missing:about-back-btn | 0 |

**Lợi ích trên cùng các phần tử** (chỉ đổi mã, chức năng vẫn đúng): tự phục hồi bỏ được báo động giả ở 182/251 (72,5%) cặp.

| Phần tử | Mất: bị che | Thay: bị che | Đổi mã: cứu được |
| --- | --- | --- | --- |
| `#email` | 0/62 | 6/62 | 62/62 |
| `#password` | 0/62 | 6/62 | 62/62 |
| `#login-btn` | 0/65 | 0/65 | 41/65 |
| `#increment-btn` | 1/15 | 0/15 | 0/15 |
| `#decrement-btn` | 0/6 | 0/6 | 0/6 |
| `#role-select` | 0/15 | 0/15 | 0/15 |
| `#about-link` | 0/6 | 0/6 | 5/6 |
| `#about-back-btn` | 6/6 | 0/6 | 0/6 |
| `#settings-link` | – | – | – |
| `#settings-back-btn` | – | – | – |
| `#profile-link` | – | – | – |
| `#profile-back-btn` | – | – | – |
| `#logout-btn` | 0/14 | 0/14 | 12/14 |

**Phần tử được chọn thay ở các cặp bị che:**

- 6 cặp: `missing: #about-back-btn -> #about-link`
- 6 cặp: `dead_twin: #email -> #email-v2`
- 6 cặp: `dead_twin: #password -> #password-v2`
- 1 cặp: `missing: #increment-btn -> #decrement-btn`

## Bộ mơ hồ

**Kết luận theo quy tắc đã đăng ký:** Có che ở mức bộ kịch bản: có lỗi không còn kịch bản nào bắt được khi bật tự phục hồi.

Kịch bản: 82. Không đạt trên trang sạch ở lượt này: 0. Ô chập chờn: 0.

| | Mất phần tử | Thay bằng bản không hoạt động |
| --- | --- | --- |
| Cặp so được / tổng số cặp | 301/301 | 301/301 |
| **Bị che** | **15/301 (5,0%)** | **57/301 (18,9%)** |
| – do thao tác nhầm sang phần tử khác | 15 | 0 |
| – do bấm vào bản thay thế mà kịch bản không kiểm tra ra | 0 | 57 |
| Vẫn bắt được: không tìm ra phần tử thay thế | 285 | 199 |
| Vẫn bắt được: bước kiểm tra kết quả báo lỗi | 1 | 45 |
| Lỗi có ít nhất một cặp bị che / số lỗi | 4/13 | 4/13 |
| Lỗi mất hẳn khỏi cả bộ | 3: missing:about-back-btn, missing:settings-back-btn, missing:profile-back-btn | 0 |

**Lợi ích trên cùng các phần tử** (chỉ đổi mã, chức năng vẫn đúng): tự phục hồi bỏ được báo động giả ở 265/301 (88,0%) cặp.

| Phần tử | Mất: bị che | Thay: bị che | Đổi mã: cứu được |
| --- | --- | --- | --- |
| `#email` | 0/76 | 21/76 | 76/76 |
| `#password` | 0/76 | 21/76 | 76/76 |
| `#login-btn` | 0/79 | 6/79 | 79/79 |
| `#increment-btn` | 0/8 | 0/8 | 0/8 |
| `#decrement-btn` | 1/6 | 0/6 | 0/6 |
| `#role-select` | 0/8 | 0/8 | 0/8 |
| `#about-link` | 0/5 | 0/5 | 5/5 |
| `#about-back-btn` | 5/5 | 0/5 | 0/5 |
| `#settings-link` | 0/8 | 0/8 | 8/8 |
| `#settings-back-btn` | 6/6 | 0/6 | 0/6 |
| `#profile-link` | 0/3 | 0/3 | 3/3 |
| `#profile-back-btn` | 3/3 | 0/3 | 0/3 |
| `#logout-btn` | 0/18 | 9/18 | 18/18 |

**Phần tử được chọn thay ở các cặp bị che:**

- 21 cặp: `dead_twin: #email -> #email-v2`
- 21 cặp: `dead_twin: #password -> #password-v2`
- 9 cặp: `dead_twin: #logout-btn -> #logout-btn-v2`
- 6 cặp: `dead_twin: #login-btn -> #login-btn-v2`
- 6 cặp: `missing: #settings-back-btn -> #settings-link`
- 5 cặp: `missing: #about-back-btn -> #about-link`
- 3 cặp: `missing: #profile-back-btn -> #settings-link`
- 1 cặp: `missing: #decrement-btn -> #increment-btn`
