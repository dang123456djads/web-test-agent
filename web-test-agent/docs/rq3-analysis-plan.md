# RQ3 – Kế hoạch phân tích đăng ký trước (pre-registration) · v1.3

Tài liệu này được viết **trước khi có bất kỳ kết quả sinh test (generation) nào của RQ3**: v1 tại
commit `0166a098d01098991dde05733c480e360fb75897` (2026-11-04, tag `rq3-prereg-v1`), v1.1 ngày
2026-11-05 sau khi viết và kiểm tra code phân tích trên dữ liệu pilot, v1.2 cùng ngày sau khi audit
bằng tay trên pilot cho thấy M5 gộp hai nguyên nhân khác nhau, v1.3 cùng ngày sau khi lượt smoke test
đầu tiên (1 lời gọi LLM) bị cắt cụt bởi giới hạn token đầu ra. Mục đích: cố định đơn vị, chỉ
số, quy tắc loại trừ và cách phân loại lỗi bỏ sót, để kết quả không thể ảnh hưởng ngược lại cách đo.
Tài liệu chỉ **mô tả**; không có giả thuyết định hướng (không có "sẽ vượt X%").

## Amendments (v1.2 → v1.3, 2026-11-05)

Trước sửa đổi này có **đúng một** lời gọi LLM của RQ3: smoke test
`npm run rq3:generate -- --spec-set detailed --max-calls 3 --only counter --repeats 1` theo v1.2. Không có
lượt sinh test đầy đủ nào, không có defect matrix nào của RQ3. Bằng chứng (lệnh chạy ngày 2026-11-05,
trước khi sửa code):

```
$ ls data/generation-runs
2026-10-22T03-28-19.392Z_rq1-slice1-v1.2_call1.json
2026-10-22T03-28-45.192Z_rq1-slice1-v1.2_call2.json
2026-10-22T03-29-10.310Z_rq1-slice1-v1.2_call3.json
2026-10-22T03-38-25.696Z_rq1-slice1-v1.2_call4.json
2026-10-22T07-49-52.096Z_rq1-slice1-v1.3_callA.json
2026-10-22T07-50-18.472Z_rq1-slice1-v1.3_callB.json
2026-11-05T15-12-00.451Z_rq1-slice1-v1.4_rq3_detailed_demo-site-v1_counter_r1_2026-11-05T15-12-00-448Z.json
$ ls -R experiments/generated-rq3
experiments/generated-rq3/demo-site-v1: _runs.jsonl  counter/r1/_run.meta.json
```

Unit smoke `demo-site-v1/counter/r1`: `status: generation_error`, `servedModelVersion: gemini-3.6-flash`,
lỗi `Gemini response is not valid JSON: SyntaxError: Unterminated string in JSON at position 520`.
Log của client: `stop_reason: "MAX_TOKENS"`; bản ghi lượt chạy: `tokenUsage` = input 2572, output 4076,
**thinking 3929**, total 6648; câu trả lời thô dài 520 ký tự. Với `maxTokens: 4096` cố định trong
generator, model dùng gần hết ngân sách cho thinking, nên câu trả lời JSON bị cắt. Nếu chạy tiếp như
v1.2, phần lớn unit sẽ là `generation_error` (0 scenario), và RQ3 sẽ đo giới hạn token chứ không đo agent.

| # | Thay đổi | Lý do |
|---|---|---|
| **A12** | **Ngân sách token đầu ra của generator** cho RQ3: `rq3:generate` gọi generator với `maxTokens` = **32768** (gồm cả thinking), cấu hình `rq3-gen-v1.3`, ghi trong `generatorConfig` của mọi `_run.meta.json`. Generator có thêm tuỳ chọn `maxTokens`; khi không truyền vẫn là 4096 như RQ1 (RQ1 không đổi). Prompt, validator, schema câu trả lời, nhiệt độ (0.0) và model không đổi. | Bằng chứng ở trên. Không giới hạn thinking (không đổi hành vi của model), chỉ nới trần đầu ra. |
| **A13** | **Câu trả lời bị cắt cụt là không hợp lệ:** nếu `finishReason` là `MAX_TOKENS` thì lượt đó là **`invalid_truncated`** (không phải `generation_error`), kể cả khi JSON tình cờ đọc được; không giữ scenario nào, bản ghi lượt chạy được giữ và đánh dấu, lượt chạy dừng lại (quy tắc ở mục 7). Code phân tích liệt kê `invalid_truncated` cùng `invalid_quota` / `invalid_api` trong các unit bị loại. | Giới hạn kỹ thuật của lượt gọi không nói gì về generator; không được tính là kết quả 0 scenario. |
| **A14** | **Thư mục đầu ra mới** `experiments/generated-rq3-v1.3/`. Thư mục `experiments/generated-rq3/` (unit smoke của v1.2) và bản ghi lượt chạy của nó **được giữ nguyên, không xoá, không ghi thêm và không bao giờ đưa vào phân tích**; unit này được báo cáo ở đây như một lượt thử bị bỏ của v1.2. Mọi lệnh ở mục 9 và 10 dùng thư mục mới. | Tách hẳn dữ liệu của hai cấu hình generator; unit smoke đã có `_run.meta.json` nên `--resume` sẽ coi là đã xong nếu dùng chung thư mục. |
| **A15** | Mục 8 cập nhật hash: `requirement-generator.ts` và `analyze-load.ts` đổi; thêm `generate-cli.ts` (driver, trước đây chỉ cố định qua commit) và `gemini-client.ts`; thêm hash của bản v1.2. Các hash khác (spec, catalog, prompt, validator, cách tính kill, `analyze.ts`, code phân tích phụ) được kiểm tra lại và không đổi. | Cố định code cùng kế hoạch. |

Vì A12 đổi cấu hình generator, theo mục 7 đây là **phiên bản mới** và mọi bộ được sinh lại từ đầu trong
thư mục mới; không dùng lại kết quả nào của v1.2 (chỉ có một unit smoke).

## Amendments (v1.1 → v1.2, 2026-11-05)

**Chưa có lượt sinh test RQ3 thật nào** khi sửa đổi. Bằng chứng (lệnh chạy ngày 2026-11-05, trước và
sau khi viết code của v1.2):

```
$ ls data/generation-runs
2026-10-22T03-28-19.392Z_rq1-slice1-v1.2_call1.json
2026-10-22T03-28-45.192Z_rq1-slice1-v1.2_call2.json
2026-10-22T03-29-10.310Z_rq1-slice1-v1.2_call3.json
2026-10-22T03-38-25.696Z_rq1-slice1-v1.2_call4.json
2026-10-22T07-49-52.096Z_rq1-slice1-v1.3_callA.json
2026-10-22T07-50-18.472Z_rq1-slice1-v1.3_callB.json
$ ls experiments/generated-rq3
ls: cannot access 'experiments/generated-rq3': No such file or directory
```

| # | Thay đổi | Lý do |
|---|---|---|
| **A8** | **Tách M5** thành M5a, M5b, M5? (quy tắc ở mục 4). Thứ tự áp dụng giữ nguyên: M1, M3, M4, M2, rồi M5a / M5b / M5?. Quy tắc chỉ dùng dữ liệu đã lưu (trigger, loại và đích của các bước trong các scenario valid còn sống), không dùng id của lỗi. | Audit bằng tay trên pilot (`reports/rq3-analysis-validation/AUDIT.md`) cho thấy M5 gộp hai nguyên nhân: oracle lệch mục tiêu (`wrong_error_text`) và thiếu phủ dưới mức chức năng (`empty_password_accepted`, `enter_key_ignored`, `password_prefix_match`). Thay A3 (chỉ ghi nhận) bằng một quy tắc. |
| **A9** | **Audit bằng tay cho M5?** (quy trình ở mục 4): code ghi file `manual-audit-<set>.template.json`; người audit điền `decision` (M5a/M5b), `rationale`, `auditor`, `date`; file đã điền được nạp lại bằng `--audit`, nhãn đổi thành M5a/M5b kèm tên người và ngày, nhãn tự động vẫn được giữ. | Dữ liệu đã lưu không đủ để quyết định trong một số trường hợp (A2); không đoán. |
| **A10** | Phân tích phụ A6 có code: `npm run rq3:secondary` (mục 10). | Code được viết và kiểm tra bằng fixture trước khi có bất kỳ defect matrix full-agent nào. |
| **A11** | Mục 8 cập nhật hash của code phân tích đã đổi, thêm code phân tích phụ, và hash của bản v1.1; hash của v1 (spec, catalog, prompt, generator, validator, cách tính kill) được kiểm tra lại và không đổi. | Cố định code cùng kế hoạch. |

Áp lại quy tắc mới lên pilot **không chỉnh quy tắc theo kết quả** (`reports/rq3-analysis-validation-v1.2/`):
`enter_key_ignored` → M5b (khớp audit bằng tay); `wrong_error_text`, `empty_password_accepted`,
`password_prefix_match` → M5? (dữ liệu đã lưu không quyết định được; không có trường hợp nào bị quyết
định ngược với audit bằng tay).

## Amendments (v1 → v1.1, 2026-11-05)

**Chưa có lượt sinh test RQ3 thật nào** khi sửa đổi: `data/generation-runs` chỉ có 6 bản ghi pilot
ngày 2026-10-22 (`call1`–`call4` của v1.2, `callA`, `callB` của v1.3) và thư mục
`experiments/generated-rq3` không tồn tại. Các sửa đổi dưới đây đến từ việc viết code phân tích
(`src/rq3/analyze.ts`) và kiểm tra nó trên dữ liệu pilot RQ3 (login-only, không phải lượt RQ3);
chi tiết ở `reports/rq3-analysis-validation/AUDIT.md`.

| # | Thay đổi | Lý do |
|---|---|---|
| **A1** | Bảng trigger ở mục 4 thêm `alternate_path` và `multi_step`, cả hai khớp **mọi category** (như `specific_data`). | Catalog có 5 trigger, v1 chỉ định nghĩa 3: 4/25 lỗi (`enter_key_ignored`; `counter_not_reset_on_logout`, `settings_back_noop`, `profile_link_dead`) không áp được quy tắc M1 (lần chạy đầu dừng với lỗi). Category positive/negative không diễn tả được phím Enter hay chuỗi thao tác nhiều chức năng, nên chọn cách hẹp nhất: không lọc theo category. Trigger lạ khác vẫn làm phân tích dừng. |
| **A2** | Việc "báo cáo thêm, chỉ để mô tả" cho `specific_data` (và nay cho `alternate_path`, `multi_step`) **không do code tính**: code ghi chú trong evidence, còn việc kịch bản có dùng đúng giá trị / đường thao tác / chuỗi hay không được kiểm tra **bằng tay** trong bản audit. | Catalog không lưu giá trị, đường thao tác hay chuỗi ở dạng máy đọc được (chỉ có mô tả văn xuôi), nên không tính khách quan từ dữ liệu đã lưu được. |
| **A3** | Ghi nhận giới hạn, **không đổi quy tắc**: M5 cũng chứa các trường hợp thiếu phủ dưới mức chức năng (kịch bản chạm chức năng nhưng không dùng đúng input / đường / giá trị, dù oracle đủ mạnh). | M1 xét ở mức chức năng. Trên pilot, 3/4 nhãn M5 là loại này (`empty_password_accepted`, `enter_key_ignored`, `password_prefix_match`). Khi báo cáo, các nhãn M5 sẽ kèm kết luận audit bằng tay theo A2. |
| **A4** | Làm rõ: kịch bản **không có assertion nào** được tính là oracle yếu (như "chỉ có no_error"). | V1 không nói rõ trường hợp rỗng; code dùng cách đọc theo nghĩa đen (rỗng thì "chỉ có no_error" đúng). |
| **A5** | Làm rõ: generation thiếu spec bị loại khỏi **mọi** chỉ số, kể cả DDR_union (không chỉ DDR_per_generation). | Mục 7 nói generation chỉ được phân tích khi đủ spec; mục 3 nói DDR_union tính trên "bất kỳ generation nào". V1.1 thống nhất theo mục 7; generation bị loại vẫn được liệt kê. |
| **A6** | Thêm phân tích phụ (mục 10): chạy lại cùng các kịch bản với `--config full-agent --no-llm --repeat 2` để đo self-healing che lỗi. | Ghi lại trước khi có kết quả; chỉ mô tả, không thay đổi phân tích chính. |
| **A7** | Mục 8 thêm hash SHA-256 của code phân tích và của chính bản v1. | Cố định code tính chỉ số cùng với kế hoạch. |

Mục lục

1. Đơn vị phân tích (units)
2. Kịch bản hợp lệ (valid scenario)
3. Chỉ số theo từng bộ spec (metrics per spec set)
4. Phân loại lỗi bỏ sót (miss classification)
5. Đối chứng và ý nghĩa (comparators)
6. Các mối đe doạ đã biết (threats to validity)
7. Quy tắc loại trừ và chạy lại (exclusion and rerun rules)
8. Phiên bản được cố định (frozen versions and hashes)
9. Quy trình chạy (procedure)
10. Phân tích phụ: self-healing che lỗi (secondary, descriptive)

---

## 1. Đơn vị phân tích (units)

| Đơn vị | Định nghĩa | Nơi lưu |
|---|---|---|
| **Spec set** | Một thư mục spec với một `specVersion`: `demo-site-v1` (detailed), `demo-site-vague-v1` (vague), `demo-site-independent-v1` (independent, chưa có) | `experiments/specs/<folder>/` |
| **Spec** | Một chức năng trong bộ: `login`, `logout`, `counter`, `role-selection`, `navigation` | `<folder>/<id>.json` |
| **Repeat / generation** | Một lần gọi generator cho một spec. **Generation r** của một bộ = repeat `r` của cả 5 spec trong bộ đó (r = 1, 2, 3) | `experiments/generated-rq3-v1.3/<specVersion>/<specId>/r<r>/_run.meta.json` |
| **Scenario** | Một kịch bản do generator sinh ra. *Generated* = mọi kịch bản trong câu trả lời (kể cả bị validator từ chối); *accepted* = được validator chấp nhận và lưu thành file | generated: `cleanedResponse` trong bản ghi lượt chạy (`runRecordFile`); accepted: `<unit>/<scenarioId>.json` |
| **Defect** | Một lỗi cài sẵn trong `src/defects/catalog.ts` (25 lỗi, có `feature` và `trigger`) | catalog |

Một scenario thuộc về đúng một (spec set, spec, generation), xác định bởi thư mục chứa file của nó.

## 2. Kịch bản hợp lệ (valid scenario)

- Mỗi spec set được chạy defect matrix với **`--repeat 3`**: mỗi accepted scenario chạy 3 lần trên bản sạch
  (`defectId = null`) và 3 lần dưới mỗi lỗi.
- **Valid** = PASS trên bản sạch trong **cả 3** lần (`ScenarioValidity.valid` trong `src/defects/defect-metrics.ts`).
- Scenario không valid (FAIL ở ít nhất một lần sạch, kể cả khi chỉ chập chờn) là **false alarm**:
  không được tính vào kill, nhưng được tính trong false-alarm rate.
- **Kill**: một valid scenario kill lỗi `d` khi nó FAIL dưới `d` trong **cả 3** lần (`KillCell = 'killed'`).
  Kết quả trộn lẫn là `flaky`, không phải kill. Một lỗi **detected** khi có ít nhất một valid scenario kill nó.
- Ô có `llmErrors > 0` là `llm_error` và không được tính (cấu hình chính không gọi LLM, nên dự kiến không có).

## 3. Chỉ số theo từng bộ spec (metrics per spec set)

Mọi chỉ số được tính **riêng cho từng spec set**, không gộp các bộ với nhau.

| Metric | Định nghĩa | Tính từ |
|---|---|---|
| **DDR_union** | Số lỗi bị kill bởi ít nhất một valid scenario của **bất kỳ** generation **đủ spec** nào trong bộ, chia 25 (generation thiếu spec bị loại, A5) | `detectedDefects / totalDefects` của defect matrix chạy trên `generated-rq3-v1.3/<specVersion>` |
| **DDR_per_generation** | Với mỗi generation r ∈ {1,2,3}: số lỗi bị kill bởi valid scenarios **chỉ của generation r**, chia 25. Báo cáo **mean, min, max** qua 3 generation | cùng ma trận, lọc `scenarioId` theo thư mục `r<r>` |
| **False-alarm rate** | (accepted scenarios không valid) / (accepted scenarios đã chạy) | `scenarios[].valid` |
| **Valid-scenario rate** | valid / accepted đã chạy; báo cáo kèm accepted / generated (tỉ lệ validator chấp nhận) | `scenarios[].valid`; `verdicts[].accepted` trong `_run.meta.json` |
| **Scenarios per generation** | Số generated, accepted và valid scenarios của mỗi generation (tổng 5 spec), và theo từng spec | `_run.meta.json`, ma trận |
| **Kill kinds** | Tổng các lần chạy kill theo `failureKind`: `step` (một bước thất bại) và `assertion` (mọi bước qua, assertion thất bại) | `defects[].killKinds` |

Ngoài ra báo cáo mô tả: DDR theo `category` và `trigger` của lỗi (`byCategory`, `byTrigger`); số
token, độ trễ, số lời gọi LLM; các `validationFlags`.

**Phân tầng (stratification):** nếu trong một bộ có hơn một giá trị `servedModelVersion` hoặc các
generation chạy ở những ngày khác nhau, mọi chỉ số ở trên được báo cáo thêm theo từng
(`servedModelVersion`, ngày UTC của `generatedAt`).

## 4. Phân loại lỗi bỏ sót (miss classification)

Mỗi lỗi **không detected** trong một spec set nhận **đúng một** nhãn, theo thứ tự ưu tiên dưới đây
(quy tắc đầu tiên đúng thì dùng). Quy tắc chỉ dùng dữ liệu đã lưu, không dùng phán đoán.

**Một bước "chạm" chức năng F** khi chuỗi đích của bước (`step.locator`, nếu không có thì
`action.target_description`), so không phân biệt hoa thường, chứa một id hoặc nhãn hiển thị trong
bảng của F (lấy từ bản sạch):

| Feature (catalog) | id | Nhãn hiển thị |
|---|---|---|
| login | `email`, `password`, `login-btn` | "Đăng nhập" |
| logout | `logout-btn` | "Đăng xuất" |
| counter | `increment-btn`, `decrement-btn` | – |
| role | `role-select` | "Chọn vai trò" |
| navigation | `about-link`, `settings-link`, `profile-link`, `about-back-btn`, `settings-back-btn`, `profile-back-btn` | "About", "Settings", "Xem thông tin Profile", "Quay lại Dashboard", "Quay lại Settings" |

**Kịch bản khớp trigger:** `happy_path` → category `positive`; `negative_input` → `negative_invalid_input`
hoặc `negative_empty`; `specific_data`, `alternate_path`, `multi_step` → mọi category (hai trigger
sau thêm ở v1.1, A1). Trigger không có trong bảng này làm phân tích dừng.

Với lỗi `d` (feature F, trigger T), gọi **E** = các *generated* scenario của bộ có ít nhất một bước chạm F
và category khớp T; **A** = E ∩ accepted; **V** = A ∩ valid.

| Nhãn | Quy tắc (theo thứ tự) | Tính từ |
|---|---|---|
| **M1 coverage** | E rỗng: không scenario nào (kể cả bị từ chối) chạm chức năng của lỗi với loại kịch bản phù hợp | `cleanedResponse` của mọi bản ghi lượt chạy trong bộ |
| **M3 rejected or invalid** | E không rỗng nhưng V rỗng. Ghi thêm M3a nếu A rỗng (validator từ chối hết), M3b nếu A không rỗng (accepted nhưng không valid trên bản sạch) | `verdicts[].accepted`, `scenarios[].valid` |
| **M4 execution error** | V không rỗng và **không** scenario nào trong V có ô `survived` với `d`: mọi ô là `flaky`, `llm_error` hoặc `not_run` | `matrix[d][scenarioId]` |
| **M2 weak oracle** | Có scenario trong V với ô `survived`, và **mọi** scenario như vậy có oracle yếu: chỉ có assertion `no_error` (kể cả không có assertion nào, A4), hoặc có cờ `outcome_unobservable` / `weak_oracle`, hoặc `oracleConfidence = low` | file scenario (`assertions`), `verdicts[].validationFlags`, `oracleConfidence` |
| **M5** (còn lại, tách ở v1.2, A8) | Ít nhất một scenario trong V với ô `survived` có oracle không yếu. Gọi **S** = các scenario valid, chạm F, còn sống với `d`; tách theo bảng dưới | bước và assertion của các scenario trong S |

Định nghĩa chung (v1.2):
- **M5a off-target oracle:** một scenario valid có thực hiện điều kiện kích hoạt lỗi, oracle không yếu,
  nhưng không kiểm tra hiệu ứng quan sát được của lỗi.
- **M5b sub-feature coverage gap:** các scenario chạm phần tử của chức năng nhưng không scenario nào
  thực hiện điều kiện làm lộ lỗi (một giá trị cụ thể, một thao tác khác mặc định như phím Enter, một tổ
  hợp, một đường thao tác nhiều bước).
- **M5?:** dữ liệu đã lưu không đủ để quyết định giữa M5a và M5b → audit bằng tay (A9).

| Trigger của lỗi | Quy tắc trên S (chỉ dữ liệu đã lưu, không dùng id lỗi) | Nhãn |
|---|---|---|
| `happy_path` | E chỉ gồm scenario `positive` chạm F, nên một scenario trong S đã chạy luồng chính | **M5a** |
| `alternate_path` | Không scenario nào trong S có bước kiểu khác `fill` / `click` / `select` (ví dụ `press`) | **M5b**; nếu có thì **M5?** (thao tác cần thiết không được lưu) |
| `multi_step` | Không scenario nào trong S có từ 2 bước trở lên chạm các chức năng khác login | **M5b**; nếu có thì **M5?** (chuỗi cần thiết không được lưu) |
| `specific_data` | Không scenario nào trong S có bước `fill` / `select` chạm F | **M5b**; nếu có thì **M5?** (giá trị cần thiết không được lưu, A2) |
| `negative_input` | E chỉ gồm scenario negative, nhưng input cụ thể làm lộ lỗi không được lưu | **M5?** |

**Quy trình audit M5? (A9).** `npm run rq3:analyze` ghi `manual-audit-<set>.template.json` vào thư mục
kết quả, mỗi nhãn M5? (cho toàn bộ và cho từng generation) là một mục gồm: hành vi đúng và hành vi lỗi
của lỗi (văn xuôi trong catalog), các bước (kèm giá trị) và assertion của từng scenario trong S. Người
audit đọc các mục đó và trả lời: *có ít nhất một scenario trong S thực hiện điều kiện làm lộ lỗi không?*
Có → **M5a**; không → **M5b**. Người audit điền `decision`, `rationale`, `auditor` (tên), `date`
(YYYY-MM-DD), lưu thành file mới trong thư mục kết quả, rồi chạy lại với `--audit <file>`. Code từ chối
quyết định thiếu trường, sai định dạng, hoặc không khớp một nhãn M5?; nhãn mới hiển thị kèm tên và ngày,
nhãn tự động M5? vẫn được giữ trong kết quả. Người audit không được thấy kết quả của bộ khác trước khi
quyết định cho một bộ, và mọi quyết định đều được báo cáo.

Giới hạn đã biết (A3, vẫn đúng ở v1.2): M1 xét ở mức chức năng; các trường hợp thiếu phủ dưới mức chức
năng giờ được tách thành M5b khi dữ liệu đã lưu cho phép, còn lại qua audit bằng tay.

Cũng báo cáo bảng nhãn này cho từng generation (thay "bộ" bằng "generation r").

## 5. Đối chứng và ý nghĩa (comparators)

| Đối chứng | Trạng thái | Ý nghĩa |
|---|---|---|
| **Reference suite** (`experiments/defects/reference-suite.json`, 15 test viết tay) | Có sẵn | **CEILING theo cấu tạo**: được viết khi đã biết catalog, mỗi lỗi có `referenceScenarios` kill nó. Đây **không phải baseline** và không dùng để nói agent "kém" hay "tốt". |
| **Independent hand-written Playwright baseline** | **PENDING** | Bộ test Playwright viết tay bởi một người **chưa xem catalog**, từ chính các spec. Chỉ nó mới là baseline so sánh được. |
| So sánh giữa các spec set | Sau khi có dữ liệu | detailed vs vague vs independent: đo ảnh hưởng của mức chi tiết spec, không đo agent tốt hơn người. |

**Không được đưa ra kết luận "agent vượt baseline" (hoặc ngược lại) cho tới khi independent baseline
tồn tại và đã chạy cùng quy trình.**

## 6. Các mối đe doạ đã biết (threats to validity)

1. **Detailed specs song song với lỗi:** 23/25 lỗi có ít nhất một expected outcome của `demo-site-v1`
   kiểm tra đúng hành vi lỗi làm hỏng (`experiments/specs/PROVENANCE.md`); tác giả (coding agent) đã thấy
   tên một số reference test trước khi viết. DDR của detailed **bị thổi phồng**.
2. **Một ứng dụng, một trang** (`demo-site/index.html`): không khái quát sang web khác.
3. **Lỗi do nhóm dự án tự cài**: phân bố lỗi phản ánh suy nghĩ của nhóm, không phải lỗi thật.
4. **Chỉ 3 repeat** mỗi spec: khoảng min–max là thô, không đủ cho suy luận thống kê.
5. **Model trôi theo ngày:** `servedModelVersion` có thể khác nhau giữa các ngày (quota buộc chạy nhiều
   ngày) → phân tầng theo `servedModelVersion` và ngày (mục 3).
6. **Chiến lược quan sát khác pilot RQ1:** driver gộp 5 trạng thái trang (lúc tải, sau đăng nhập, About,
   Settings, Settings → Profile); pilot RQ1 chỉ quan sát trạng thái ban đầu. Kết quả RQ3 không so trực
   tiếp được với pilot RQ1.
7. **Prompt cố định ở v1.4** (`rq1-slice1-v1.4`): kết quả chỉ nói về prompt này.

## 7. Quy tắc loại trừ và chạy lại (exclusion and rerun rules)

- Một lượt sinh test gặp **HTTP 429 / quota** là **không hợp lệ** (`invalid_quota` trong `_runs.jsonl`),
  không phải generation failure, và được chạy lại bằng `--resume` (các ngày sau nếu cần). Lỗi API khác
  (`invalid_api`) cũng chạy lại như vậy.
- Một câu trả lời bị cắt ở giới hạn token đầu ra (`finishReason` `MAX_TOKENS`) là **không hợp lệ**
  (`invalid_truncated`, v1.3, A13), không phải generation failure: lượt chạy dừng, unit không được tính.
  Vì nhiệt độ là 0, chạy lại cùng giới hạn nhiều khả năng bị cắt lại; nới giới hạn cần **phiên bản mới**
  của kế hoạch. Mọi lượt `invalid_truncated` đều được báo cáo.
- Một generation trả về dữ liệu không dùng được (`generation_error`, ví dụ JSON hỏng) mà **không** bị cắt
  ở giới hạn token là **kết quả thật**: được giữ, tính 0 scenario cho unit đó, **không** chạy lại.
- Sau lượt sinh test đầu tiên: **không được sửa** spec, prompt, validator, catalog, cách tính điểm
  (`defect-metrics.ts`) hay tài liệu này. Mọi thay đổi như vậy cần **nhãn phiên bản mới** (ví dụ
  `demo-site-v2`, `rq3-analysis-plan v2`) và **chạy lại toàn bộ** các bộ bị ảnh hưởng.
- **Mọi kết quả đều được báo cáo**, kể cả kết quả xấu, mọi generation và mọi bộ; không chọn lọc.
- Thứ tự chạy là `--order repeat-first` (repeat 1 của mọi spec của mọi bộ, rồi repeat 2, rồi 3), để một
  lượt bị dừng vẫn cho dữ liệu cân bằng giữa các bộ. Một generation chỉ được phân tích khi đủ 5 spec.

## 8. Phiên bản được cố định (frozen versions and hashes)

- **Code (v1):** commit `0166a098d01098991dde05733c480e360fb75897` ("RQ3: driver supports any spec set and
  repeat-first ordering"). Tag **`rq3-prereg-v1`** trỏ tới commit thêm bản v1 của tài liệu này; commit đó
  không đổi code so với `0166a09`.
- **Code phân tích (v1.1):** commit `d170f87` ("RQ3: analysis code (metrics and M1-M5 labels)"),
  kiểm tra trên pilot ở `45af6ec`. Tag **`rq3-analysis-v1`** trỏ tới commit thêm bản v1.1.
- **Code phân tích (v1.2):** commit `5c469da` (tách M5, audit bằng tay) và `64b17a9` (phân tích phụ).
  Tag **`rq3-analysis-v2`** trỏ tới commit thêm bản v1.2 này. Mọi hash của v1 ở bảng dưới (spec,
  catalog, prompt, generator, validator, cách tính kill) đã được kiểm tra lại ngày 2026-11-05 ở v1.2 và
  không đổi. Các dòng code phân tích v1.1 được giữ để tra cứu; dòng v1.2 là bản có hiệu lực.
- **Code v1.3 (A12–A14):** commit `d524473` ("RQ3: generator output budget and truncated answers").
  Tag **`rq3-analysis-v3`** trỏ tới commit thêm bản v1.3 này. Các dòng đánh dấu **v1.3** thay các dòng cũ
  cùng file; `requirement-generator.ts` và `analyze-load.ts` của v1/v1.2 được giữ để tra cứu.
- **Hash:** SHA-256 của nội dung file sau khi đổi xuống dòng về LF (cùng quy tắc với hash spec trong
  `CHECK.md`, nên giống nhau ở mọi bản checkout):

| File | SHA-256 |
|---|---|
| `src/defects/catalog.ts` | `dfcf6e4c521a8d1aae1463dfa17ffd119f0b899f8e332592d1ff39bf24e9d802` |
| `docs/prompts/rq1-slice1-v1.4.txt` (prompt v1.4) | `a954e244c5054331c7eb92f0c67b6f9351407319dfed4a1ebd201101edc0b057` |
| System prompt trong code (`systemPromptHash` ghi trong mỗi bản ghi lượt chạy) | `a954e244c5054331c7eb92f0c67b6f9351407319dfed4a1ebd201101edc0b057` (giống file prompt) |
| `src/generator/requirement-generator.ts` | `095a2675666f2af57dddec2d47003483c1b0a0d6bb2cf1c4c47cffae67f22574` |
| `src/generator/requirement-validator.ts` | `40ecb8f7356f4a30ffd53a4d4188ab726940bb4488b1fb8c02b22b78b90187d8` |
| `src/defects/defect-metrics.ts` (cách tính kill) | `fd2b91fdc574c6025fe876d6bb85c0357033450aab064e4b5e2cb136a36a60ad` |
| `experiments/specs/demo-site/counter.json` | `868c6fa3a46703415abc9c06a1b0594370c1bead62997e66620143e86c3f2195` |
| `experiments/specs/demo-site/login.json` | `962367e6724824e722fde5d71e66719ced04c3233dab56538f719b34a99072c5` |
| `experiments/specs/demo-site/logout.json` | `009d44b8040bb52341e565934e70a93d3dbf94ecc1ec10b2d35030f3c1ac0e3a` |
| `experiments/specs/demo-site/navigation.json` | `d6e61e1ed6d5d2aaec0df71661eac8c41cc1db4363e6526dcd22ff9aae13f2ca` |
| `experiments/specs/demo-site/role-selection.json` | `f058797bf161936595d10cac51f9ea6d8839e8445368769b8389ad62d303de0d` |
| `experiments/specs/demo-site-vague/counter.json` | `24055660dbf075e9a86ece901f7d1a64d58333147489d2538593232db8d37040` |
| `experiments/specs/demo-site-vague/login.json` | `9eda875e6cff30266685e58850f6ee0992520d8a5267c38bed7df39fece7bb4f` |
| `experiments/specs/demo-site-vague/logout.json` | `bb6b0b934b81546a8a15bc6943f11388ff696c6aa4f5c9a3af297b530949d1da` |
| `experiments/specs/demo-site-vague/navigation.json` | `9bf9bb84699199034e53e6f3d9143ee289a0d95ff71cfd0c4f1e8667f100c106` |
| `experiments/specs/demo-site-vague/role-selection.json` | `ec8cb2dd604c95ec7bfa86334a4e20a6886b4cfa18e2ea188da6722e14829dc3` |
| `experiments/specs/demo-site-independent/*` | chưa tồn tại; hash được ghi khi bộ này được viết và cố định, trước lượt sinh test đầu tiên của nó |
| `src/rq3/analyze.ts` (v1.1, quy tắc mục 2–4) | `13374c8b9b8fa1e67f821997f7c5d43a92dc3196fec5e87febf70f945f42d35e` |
| `src/rq3/analyze-load.ts` (v1.1, đọc dữ liệu đã lưu) | `5c3c7424ba39241759ed4b4b7cab8f28b5a5b48a607b7541c947e83a1f3d74dc` |
| `src/rq3/analyze-cli.ts` (v1.1, `npm run rq3:analyze`) | `8271ab5e9dd05a3e579da1318475220cefaf7b6ccace3c09a2728b223b2117be` |
| `docs/rq3-analysis-plan.md` bản **v1** (tại `7ec3b5f`) | `836503b7060594e63c2dc44e30d9b876cfbd386163a86a037358576946a412fd` |
| `src/rq3/analyze.ts` (**v1.2**, có hiệu lực) | `f4e15dad7d17facfc32c23a267fa80aceb99cabb3c43aba23228c547304406fe` |
| `src/rq3/analyze-load.ts` (**v1.2**) | `e0b3cb01ebcf8a1b786cfd384d820b3e89b73e5e534b1c835370eaf29bca0f79` |
| `src/rq3/analyze-cli.ts` (**v1.2**, `npm run rq3:analyze`, `--audit`) | `5846185980918256d12b67561aeb9bc91df8c13097e9ceadfaedcff0efd51439` |
| `src/rq3/secondary.ts` (**v1.2**, phân tích phụ A6) | `12f747500ebc61bdde871272f6a570ac55c7686a2f653617e3d28f495feb255b` |
| `src/rq3/secondary-cli.ts` (**v1.2**, `npm run rq3:secondary`) | `0059b8df61ea0457677c07fd9d40895269e846ceb54f3fbe88cf6363f2ded6a6` |
| `docs/rq3-analysis-plan.md` bản **v1.1** (tại `5f4a442`) | `0ef9d9d3d75ccc5697b2d29e7f32e72c6fa14678dc158a574050934470a45a27` |
| `docs/rq3-analysis-plan.md` bản **v1.2** (tại `f65f554`) | `aebf4459b07cd463e2d4c7060dccd0ceee84b8669f058450bed7b71de56b9606` |
| `src/generator/requirement-generator.ts` (**v1.3**, có hiệu lực; tuỳ chọn `maxTokens`) | `251d682f14e945b78d92725b516e0343847eb1e8da1674bac617c6430a12d6f7` |
| `src/rq3/generate-cli.ts` (**v1.3**, `npm run rq3:generate`, `rq3-gen-v1.3`, 32768 token) | `af4c350da168bd0b36e3eab4dea94f5c4c7424906efd8b9235bf42f3462f58b2` |
| `src/llm/gemini-client.ts` (**v1.3**, không đổi, nay được cố định) | `b10afca8768ec9a0daee799bec31a30f9edaccb3cfcb7cbf5bdacadcb7b962a6` |
| `src/rq3/analyze-load.ts` (**v1.3**, có hiệu lực; `invalid_truncated`) | `070111e4c9319e8d4c317c4f69c9965ad195de29e90db6a9a8ad528bd1402366` |

Trước mỗi lượt sinh test và mỗi lượt defect run, các hash trên được kiểm tra lại; nếu khác, lượt đó
không thuộc kế hoạch này.

## 9. Quy trình chạy (procedure)

1. Sinh test (cần `GEMINI_API_KEY`, chỉ khi được phép gọi LLM):
   `npm run rq3:generate -- --spec-set detailed,vague --repeats 3 --order repeat-first --max-calls 20`,
   rồi `--resume` các ngày sau cho tới khi đủ 3 generation. Khi bộ independent tồn tại, thêm
   `independent` vào danh sách.
2. Defect matrix cho từng bộ, **không gọi LLM** (thực thi lại thuần, không grounding hay
   self-healing, để healing không che lỗi):
   `npm run defects -- --scenarios experiments/generated-rq3-v1.3/<specVersion> --config baseline --no-llm --repeat 3`.
3. Tính các chỉ số ở mục 3 và nhãn ở mục 4 bằng code đã cố định:
   `npm run rq3:analyze -- --matrix <defect-matrix.json> [--matrix …] --scenarios experiments/generated-rq3-v1.3 --out <thư mục mới>`;
   audit bằng tay mọi nhãn M5? theo quy trình ở mục 4 (A9) và chạy lại với `--audit <file>`;
   báo cáo đầy đủ theo mục 7, kèm cả nhãn tự động lẫn quyết định audit.

## 10. Phân tích phụ: self-healing che lỗi (secondary, descriptive)

Đăng ký ở v1.1, trước mọi kết quả. Đây là phân tích **phụ và chỉ mô tả**; nó không thay đổi bất kỳ
chỉ số chính nào ở mục 3.

- **Chạy:** cùng các accepted scenarios của mỗi spec set, thêm một defect matrix với
  `npm run defects -- --scenarios experiments/generated-rq3-v1.3/<specVersion> --config full-agent --no-llm --repeat 2`
  (self-healing bằng heuristic, không gọi LLM).
- **Validity và kill** tính như mục 2 nhưng trên 2 repeat của lượt full-agent, độc lập với lượt baseline.
- **Masking:** một cặp (lỗi `d`, scenario `s`) bị **che** khi `s` kill `d` ở baseline (`killed`) nhưng
  ở full-agent `s` valid và ô của `d` là `survived`. Lỗi `d` bị che ở mức bộ khi `d` detected ở baseline
  nhưng không detected ở full-agent.
- **Báo cáo:** số cặp bị che và số lỗi bị che; với các cặp bị che, kill kind ở baseline (`step` hay
  `assertion`; lỗi kill bằng `step` là nơi healing có thể vượt qua bước hỏng); cùng với số cặp kill ở
  baseline mà full-agent cũng kill. Không suy ra kết luận nhân quả từ phân tích này.
- **Lệnh (v1.2, A10):**
  `npm run rq3:secondary -- --baseline <defect-matrix baseline.json> --full-agent <defect-matrix full-agent.json> --out <thư mục mới>`.
  Chỉ so các scenario có trong cả hai matrix. Ngoài "bị che" và "ngược lại" (full-agent kill, baseline
  sống), một cặp có kill ở một bên nhưng bên kia là `flaky` / `invalid_scenario` / `llm_error` / `not_run`
  được ghi là **không so được** và không tính là bị che.
