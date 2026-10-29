# Phase 5 – Seeded Defects (RQ3)

Bộ lỗi chức năng cài sẵn dùng để đo **AI Agent phát hiện lỗi chức năng ở mức nào**.
Nguồn chuẩn duy nhất của danh sách lỗi: [`src/defects/catalog.ts`](../src/defects/catalog.ts)
(xem nhanh: `npm run defects -- --list`).

## Nguyên tắc thiết kế

1. **Mỗi lần chỉ bật một lỗi** (first-order, giống mutation testing).
2. **Lỗi chỉ đổi hành vi, không đổi selector/DOM**, nên độc lập với bộ UI/DOM mutation của RQ2.
3. **Mọi lỗi đều quan sát được** bằng ngôn ngữ assertion hiện có (`url_contains`, `element_visible`,
   `element_text`, `no_error`) hoặc qua một bước thất bại. Nếu không, RQ3 sẽ đo giới hạn của ngôn ngữ oracle
   chứ không đo agent.
4. **Mọi lỗi đều có kịch bản viết tay giết được** (`referenceScenarios`, trong
   [`experiments/defects/reference-suite.json`](../experiments/defects/reference-suite.json)), nên không có lỗi
   "tương đương" (không thể phát hiện). Điều này được kiểm chứng tự động bởi `tests/e2e/defect-e2e.test.ts`.

## Phân loại

| Trục | Giá trị |
|---|---|
| `category` | validation · feedback · action · state · navigation |
| `trigger` (loại test cần để lộ lỗi) | happy_path · negative_input · specific_data · alternate_path · multi_step |

`trigger` dùng để giải thích *vì sao* agent bỏ sót: ví dụ một bộ test chỉ có happy path sẽ không bắt được
các lỗi `negative_input`.

## Cách đo

Ma trận: kịch bản × (bản sạch + 25 lỗi) × cấu hình × số lần lặp.

- **Kịch bản hợp lệ**: PASS trên bản sạch ở mọi lần lặp. Kịch bản FAIL trên bản sạch là *báo động giả*
  (false alarm), bị loại khỏi việc tính kill, vì nếu giữ lại chúng sẽ "phát hiện" mọi lỗi.
- **Kill**: kịch bản hợp lệ FAIL dưới lỗi đó ở mọi lần lặp. Kết quả không nhất quán giữa các lần lặp được tính
  là *flaky*, không tính là kill.
- **Defect Detection Rate (DDR)** = số lỗi bị ≥1 kịch bản hợp lệ kill / tổng số lỗi, tách theo `category` và
  `trigger`.
- `killKinds` ghi lại lỗi bị bắt do *bước thất bại* hay do *assertion thất bại*. Ở cấu hình `full-agent`,
  các lỗi bị bắt do bước thất bại là nơi self-healing có thể **che lỗi**: nó "sửa" locator và đi tiếp.

## Chạy

```bash
npm run defects                                         # bộ tham chiếu, baseline, 25 lỗi
npm run defects -- --scenarios experiments/generated    # kịch bản do LLM sinh (RQ1 → RQ3)
npm run defects -- --config all --repeat 2              # 3 cấu hình, lặp 2 lần
npm run defects -- --category validation --defects empty_accepted,logout_noop
npm run test:defects                                    # kiểm chứng tính hợp lệ của bộ lỗi
```

Kết quả: `reports/defects/defect-matrix-<timestamp>.{json,md}`. File JSON chứa đủ catalog, mọi lần chạy và
metric, nên có thể phân tích lại mà không cần chạy lại.

Bật lỗi thủ công trên trình duyệt: mở `demo-site/index.html?defect=<id>`, hoặc gọi `window.applyDefect('<id>')`
trong console.
