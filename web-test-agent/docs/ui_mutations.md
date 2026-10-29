# Phase 4 – UI/DOM Mutations (RQ2)

Bộ thay đổi giao diện dùng để đo **độ bền của locator / khả năng tự phục hồi** của AI Agent.
Nguồn chuẩn duy nhất: [`src/mutations/catalog.ts`](../src/mutations/catalog.ts)
(xem nhanh: `npm run mutations -- --list`). Bộ kịch bản
[`experiments/mutations/mutation-suite.json`](../experiments/mutations/mutation-suite.json) được sinh từ catalog
(`npm run mutations:build`).

## Vì sao không giữ nguyên 5 mutation của M10

Trong 5 mutation M10 (id, class, aria-label, placeholder, text), chỉ `id` làm hỏng locator của kịch bản. Bốn
mutation còn lại đổi thuộc tính mà locator `#login-btn` / `#email` không dùng, nên baseline vẫn PASS. Thực chất
chúng là **đối chứng**, không phải ca đo độ bền. Bộ M10 vẫn giữ nguyên để tái lập kết quả cũ.

## Nguyên tắc thiết kế

1. **Mutation chỉ đổi giao diện, không đổi hành vi.** Bộ seeded defects
   ([seeded_defects.md](seeded_defects.md)) thì ngược lại: đổi hành vi.
2. **Mỗi mutation đi cùng kiểu locator mà nó làm hỏng** (`steps.*.original`): id, class, name, data-testid,
   text, aria, placeholder, vị trí, quan hệ cha–con. Test thật cũng vỡ theo đúng các kiểu này.
3. **Ground truth** `steps.*.expected` là locator đúng sau mutation. Nó được ghi vào `expectedSelectors`.
4. **`breakage`** cho biết locator cũ hỏng theo cách nào. Điều này quan trọng vì self-healing chỉ được kích
   hoạt khi một bước thất bại:

| breakage | Hiện tượng | Healing có cơ hội không? |
|---|---|---|
| `missing` | locator không khớp phần tử nào, bước thất bại | có |
| `multiple_match` | khớp nhiều phần tử (strict mode), bước thất bại | có |
| `wrong_element` | locator **lặng lẽ** khớp nhầm phần tử, assertion thất bại | **không** |
| `none` | đối chứng, locator vẫn đúng | không cần |

## Phân loại

| Trục | Giá trị |
|---|---|
| `kind` | attribute · text · structure · decoy · combined · style |
| `difficulty` | easy (còn nhiều tín hiệu ngữ nghĩa) · medium · hard (khác ngôn ngữ / mất gần hết tín hiệu / chỉ còn vị trí) |
| `expectation` | recoverable · ambiguous (có phần tử mồi, đoán sai là nguy hiểm) · control |

## Kiểm chứng tính hợp lệ (`tests/e2e/mutation-e2e.test.ts`)

Với **từng** mutation:

1. Test viết theo UI cũ PASS trên trang sạch, tức là locator gốc hợp lệ.
2. Test đã sửa (dùng `expected`) PASS trên trang đã mutation. Điều này chứng minh hành vi được giữ nguyên và
   ground truth đúng.
3. Test cũ trên trang đã mutation thất bại **đúng như nhãn `breakage`**: `missing`/`multiple_match` hỏng ở
   bước, `wrong_element` hỏng ở assertion, `none` PASS.

## Chỉ số (`src/mutations/mutation-metrics.ts`)

- **Recovery rate** = số ca PASS / số ca có làm hỏng locator (không tính đối chứng). Tách theo `kind`,
  `breakage`, `difficulty`.
- **Controls passed**: mọi cấu hình phải PASS 100%. Nếu healing được kích hoạt trên ca đối chứng thì đó là báo
  động giả.
- **Unsafe heals**: healing báo `healed` nhưng test vẫn FAIL, tức là đã sửa locator sang nhầm phần tử.
- **Flaky**: kết quả không nhất quán giữa các lần lặp. Những ca này không được tính là đã phục hồi.

## LLM fallback

`grounding-only` / `full-agent` chỉ thật sự gọi LLM (Gemini, theo `GEMINI_MODEL`) khi `.env` có `GEMINI_API_KEY`.
Trước 2026-10-29 runner không truyền LLM client cho cả grounding lẫn healing. Vì vậy mọi kết quả M10 và lượt
chạy `04-01` đều là **tất định, không có LLM**.

- CLI **từ chối** chạy các cấu hình LLM nếu không có key. Muốn chạy kiểu tất định thì phải chủ động thêm
  `--no-llm` (dùng cho ablation).
- Báo cáo ghi rõ `LLM fallback: <model>` hoặc `disabled`.
- Mỗi lượt chạy ghi số lần gọi LLM. Lượt nào gặp lỗi hạ tầng LLM (timeout, 5xx, JSON hỏng) được đánh dấu
  `LLM-ERROR` và **loại khỏi mọi tỉ lệ**. Nếu không loại, grounding/healing sẽ báo "not healed" và lỗi hạ tầng
  bị tính nhầm là agent thất bại.
- Gặp **429 / hết quota** thì CLI dừng ngay và không ghi báo cáo. Gói miễn phí Gemini cho khoảng 20 request
  mỗi ngày cho mỗi model.

## Chạy

```bash
npm run mutations                                  # baseline, 25 mutation (không gọi LLM)
npm run mutations -- --config all --repeat 2       # 3 cấu hình; grounding-only/full-agent có thể gọi Gemini
npm run mutations -- --kind text,decoy
npm run test:mutations                             # kiểm chứng tính hợp lệ
```

Kết quả: `reports/mutations/mutation-matrix-<timestamp>.{json,md}`.

Bật mutation thủ công: `demo-site/index.html?mutation=<id>` hoặc `window.applyMutation('<id>')`. Hoàn tác bằng
cách tải lại trang.
