# Tổng quan tài liệu và điểm mới của đề tài

Cập nhật 23/12/2026. Claude Code tìm và đọc, tác giả **chưa tự đọc lại**. Đây là khảo sát có chủ đích, không phải tổng quan hệ thống: tìm trên web bằng 11 truy vấn, chọn bài gần nhất với RQ1–RQ4. Có thể còn bài bị sót.

**Mức đọc:** `A` = đọc phần lớn toàn văn. `B` = đọc phần lớn toàn văn, một phần qua bản tóm tắt tự động. `C` = chỉ đọc tóm tắt (abstract). Số liệu trong các bảng ở mức A và B đã được đối chiếu với nguyên văn của bài hoặc abstract; bài [12] thì chưa.

## 1. Các nghiên cứu gần nhất

### 1.1. LLM sinh và chạy kiểm thử web đầu-cuối

| Bài | Đối tượng | Kết quả chính | Liên hệ với đề tài | Mức |
| --- | --- | --- | --- | --- |
| **WebTestPilot** [1] | 4 ứng dụng mã nguồn mở, 100 yêu cầu, **100 lỗi cài sẵn** | Precision 0,96, recall 0,96 (PinATA: 0,26 và 0,69). Giữ được thao tác khi giao diện đổi: 39/40 (Playwright 29/40) | **Gần nhất với RQ3.** LLM chạy ở mỗi lần kiểm thử; đề tài chỉ dùng LLM lúc sinh rồi chạy lại không cần LLM. Có làm nhiễu yêu cầu (bỏ 10% câu, tóm tắt…) | A |
| WebTestBench [2] | 100 ứng dụng do AI tạo, 10 model | Không model nào đạt F1 trên 30%; tốt nhất 26,4% (recall 33,3%) | Agent bỏ sót nhiều lỗi; nguyên nhân chỉ nêu định tính | A |
| CATTest [3] | 102 ứng dụng do AI tạo, 190 lỗi tự nhiên | R-score tốt nhất 42,57/100 | Ba kiểu bỏ sót qua ví dụ, không có số đếm | B |
| Are Autonomous Web Agents Good Testers? [4] | 3 ứng dụng, 113 test case do người viết | PinATA đúng khoảng 60% kết luận; 5/26 ca sai là do **không quan sát được giao diện** | Cùng hướng với phát hiện về khâu quan sát của đề tài | A |
| GenIA-E2ETest [5] | 2 ứng dụng, 12 test case | Precision thực thi 82%, recall 85%, phải sửa tay 10% | Không đo phát hiện lỗi, không có đối chứng | B |
| Acceptance Test Generation [6] | 1 công ty, 50 kịch bản Gherkin | 60% dùng được ngay, 92% sau khi bổ sung ngữ cảnh hoặc sửa nhỏ | Gần RQ1; phát hiện lỗi chỉ là một ví dụ | B |

### 1.2. Mức chi tiết của yêu cầu và chất lượng oracle

| Bài | Đối tượng | Kết quả chính | Liên hệ với đề tài | Mức |
| --- | --- | --- | --- | --- |
| **Req2Test-Bench** [7] | 5 086 yêu cầu, 8 dự án; **loại các kịch bản cần trình duyệt** | Trong các test chưa bắt đủ lỗi, 77,9% **có chạy qua lỗi mà vẫn đạt**. 90–99% liên quan đến thông tin yêu cầu không nói rõ | **Kết luận trùng hướng với RQ3**, nhưng không phải web | A |
| ReqTestAgent [8] | 25 hàm Python × 4 kiểu mơ hồ, 189 đột biến | Bắt 492/756 (65,1%); giữa 4 kiểu mơ hồ gần như nhau (0,666–0,691) | Có thay đổi độ mơ hồ và đo bằng lỗi, nhưng ở mức hàm | A |
| All Smoke, No Alarm [9] | 86 156 thay đổi file test do agent viết | 80,2% có oracle yếu hoặc không có | Oracle yếu là vấn đề phổ biến; bài này không xét riêng web và không đo lỗi bắt được | B |
| From Business Requirements to Test Assertions [10] | 10 lỗi Defects4J | Oracle bám theo yêu cầu hơn là theo chương trình | Mức đơn vị, thử nghiệm nhỏ | C |

### 1.3. Tự phục hồi locator

| Bài | Đối tượng | Kết quả chính | Liên hệ với đề tài | Mức |
| --- | --- | --- | --- | --- |
| **Healed, but on What?** [11] | 21 ứng dụng, 412 locator hỏng **qua các bản phát hành thật** | Healenium trả về phần tử ở 401/407 ca, trong đó **169 ca (42%) sai chức năng** | Chỉ ra điểm yếu của thay đổi tự tạo như RQ2. Không thử healer dùng LLM, không đo việc che lỗi | A |
| **LLM Self-Healing as Assisted Triage** [12] | 2 ứng dụng, 133 selector hỏng | LLM phục hồi 55–68%, **sửa nhầm khoảng 26%** | **Gần nhất với RQ2.** Chưa đọc được toàn văn | C |
| VON Similo LLM [13] | 48 ứng dụng, 804 cặp phần tử | Số ca định vị sai giảm từ 70 xuống 39 | LLM giúp định vị đã được chứng minh từ 2023 | C |
| Xu và cộng sự, ICST 2025 [14] | Bộ dữ liệu có sẵn | Kết hợp ChatGPT cải thiện các công cụ sửa test web | Như trên | C |
| ReproBreak [15] | 359 dự án; 449 lần hỏng locator tái hiện được | Chỉ công bố dữ liệu, không đánh giá công cụ | Nguồn thay đổi thật nếu muốn mở rộng RQ2 | B |
| Practical Limits of Autonomous Test Repair [16] | 1 giao diện, 300 báo cáo | Hội tụ 70%, còn 50% nếu loại các ca làm yếu assertion hoặc xóa test | Sửa test tự động có thể "đạt" giả | A |

### 1.4. Đánh giá bộ test web bằng lỗi cài sẵn

MAEWU [17] đặt 300 đột biến DOM lên 6 ứng dụng. Các bộ test Selenium có sẵn chỉ bắt được 56/278 đột biến không tương đương (20%). Bài cho thấy cách đo của RQ3 đã có tiền lệ, và chạm tới phần tử chưa đủ để phát hiện lỗi. (Mức A.)

## 2. So sánh trực tiếp

"–" nghĩa là không có, hoặc không thấy trong phần đã đọc.

| | Đề tài | [1] | [2] | [7] | [8] | [11] | [12] |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Web qua trình duyệt | ✔ | ✔ | ✔ | – | – | ✔ | ✔ |
| Kịch bản từ yêu cầu, sinh bằng LLM | ✔ | ✔ | ✔ | ✔ | ✔ | – | – |
| Cùng chức năng, nhiều mức yêu cầu | ✔ 2 mức | một phần (nhiễu) | – | – | ✔ 4 kiểu mơ hồ | – | – |
| Đo bằng lỗi chức năng cài sẵn | ✔ 25 | ✔ 100 | lỗi tự nhiên | đột biến | đột biến | – | – |
| Xếp mỗi lỗi bỏ sót vào một nguyên nhân, có số đếm | ✔ | – | – | ✔ | – | – | – |
| Đo phục hồi khi giao diện đổi | ✔ 23 | ✔ 40 | – | – | – | ✔ 407 | ✔ 133 |
| Đo tự phục hồi có che lỗi chức năng | ✔ (heuristic) | – | – | – | – | – | – (theo tóm tắt) |
| Số ứng dụng | **1** | 4 | 100 | 8 | 25 hàm | 21 | 2 |
| Đối chứng do người viết | chưa có | – | – | test của lập trình viên | test gốc | – | – |

## 3. Điểm mới có thể bảo vệ

**Không được nhận là mới:** dùng LLM sinh kiểm thử web; dùng LLM sửa locator; đánh giá test bằng lỗi cài sẵn; phát hiện "oracle yếu là vấn đề". Tất cả đã có người làm, phần lớn ở quy mô lớn hơn.

**Trong phạm vi các bài đã đọc, đề tài khác ở ba điểm:**

1. **Truy nguyên từng lỗi bị bỏ sót trong kiểm thử web.** Mỗi lỗi bị bỏ sót được gán đúng một nguyên nhân bằng quy tắc đăng ký trước, cho hai mức chi tiết của cùng yêu cầu trên cùng ứng dụng và cùng bộ lỗi. Kết quả: 16/18 do kiểm tra kết quả, 0/18 do quên chức năng. Req2Test-Bench có kết luận gần giống nhưng loại các kịch bản cần trình duyệt, nên đề tài bổ sung bằng chứng ở phần còn thiếu này.
2. **Chỉ ra khâu quan sát trang là nguyên nhân khả dĩ.** Kịch bản về bộ đếm ghi cờ thiếu selector dù có giá trị mong đợi. Thử nghiệm can thiệp (phụ lục v1.8) **ủng hộ** điều này trên một ứng dụng nhỏ: thêm 3 phần tử hiển thị thì bộ chi tiết từ 17 lên 23/25, bộ mơ hồ từ 15 lên 17/25. Thử nghiệm được thiết kế sau khi biết kết quả RQ3.
3. **Đo trực tiếp việc tự phục hồi che lỗi chức năng**, bằng cách chạy cùng kịch bản và cùng lỗi khi tắt và bật tự phục hồi. Với 25 lỗi chức năng của RQ3: 0/717 cặp bị che, nhưng các lỗi đó không làm mất hay thay phần tử nào. Với lỗi làm mất hoặc thay phần tử (phụ lục v1.11, `docs/results/RQ3-MASKING.md`): bị che 19/502 cặp ở bộ chi tiết và 72/602 ở bộ mơ hồ, có lỗi mất hẳn khỏi cả bộ. Phải nêu cả hai kết quả. Các bài đã đọc đo việc sửa nhầm phần tử, không đo việc che lỗi. Giới hạn: heuristic, một ứng dụng nhỏ, lỗi tự tạo; thử nghiệm thứ hai được thiết kế sau khi biết kết quả RQ2 và RQ3.

**Câu nên dùng trong báo cáo:** "Trong phạm vi các công trình chúng tôi khảo sát, chưa thấy nghiên cứu nào vừa đo khả năng phát hiện lỗi của kịch bản web do LLM sinh ở hai mức chi tiết của yêu cầu, vừa truy nguyên từng lỗi bị bỏ sót bằng quy tắc đăng ký trước." Không viết "đầu tiên" hay "chưa ai làm".

## 4. Câu hỏi hội đồng dễ hỏi

- **"WebTestPilot đạt 96%, sao các em chỉ 60–68%?"** Không so trực tiếp được: khác ứng dụng, khác lỗi, và WebTestPilot gọi LLM trong mỗi lần chạy, còn kịch bản của đề tài chạy lại không cần LLM. Đề tài không nhằm vượt con số đó mà nhằm giải thích vì sao lỗi bị bỏ sót. Phải thừa nhận nó mạnh hơn về quy mô.
- **"87% phục hồi có thật không?"** Đó là 23 thay đổi tự tạo trên một ứng dụng. Trên bản phát hành thật, bài [11] cho thấy healer có thể trả về sai chức năng tới 42%. Không được suy rộng con số 87%.
- **"Chỉ một ứng dụng?"** Đây là hạn chế lớn nhất so với mọi bài ở bảng trên. TodoMVC (bước F3, F4) giảm bớt cho RQ1, không giải quyết cho RQ2 và RQ3.

## 5. Còn phải làm

1. Tác giả tự đọc toàn văn 4 bài: [1], [7], [11], [12]. Bài [12] không mở được từ máy này (SSRN ngắt kết nối); thử mạng khác, thư viện trường, hoặc DOI của tạp chí.
2. Tìm thêm công trình trong nước. Một lần tìm chỉ thấy đồ án và mã nguồn, chưa thấy bài báo; chưa đủ để nói là không có.
3. Kiểm tra lại số trang và nơi đăng theo mẫu trích dẫn của đơn vị tổ chức.

## Tài liệu tham khảo

1. Teoh, X., Lin, Y., Nguyen, D.-M., Ren, R., Zhang, W., Dong, J. S. (2026). WebTestPilot: Agentic End-to-End Web Testing against Natural Language Specification by Inferring Oracles with Symbolized GUI Elements. PACMSE (FSE). [arXiv:2602.11724](https://arxiv.org/abs/2602.11724), doi:10.1145/3797115.
2. Kong, F. và cộng sự (2026). WebTestBench: Evaluating Computer-Use Agents towards End-to-End Automated Web Testing. [arXiv:2603.25226](https://arxiv.org/abs/2603.25226).
3. Hong, B., Zhang, Z., He, J., Zhang, K., Huang, Z. (2026). Framework and Benchmark for Code-Driven Agentic Testing in Web Development. [arXiv:2609.00081](https://arxiv.org/abs/2609.00081).
4. Chevrot, A., Vernotte, A., Falleri, J.-R., Blanc, X., Legeard, B. (2025). Are Autonomous Web Agents Good Testers? [arXiv:2504.01495](https://arxiv.org/abs/2504.01495).
5. Júnior, E., Valejo, A., Valverde-Rebaza, J., Neves, V. de O. (2025). GenIA-E2ETest: A Generative AI-Based Approach for End-to-End Test Automation. SBES 2025. [arXiv:2510.01024](https://arxiv.org/abs/2510.01024).
6. Ferreira, M., Viegas, L., Faria, J. P., Lima, B. (2025). Acceptance Test Generation with Large Language Models: An Industrial Case Study. [arXiv:2504.07244](https://arxiv.org/abs/2504.07244).
7. Qi, B., Liu, Y., Lin, Y., Zhou, Y., Sun, H., Dong, J. S. (2026). Benchmarking LLM Agents for Behaviorally Adequate Test Generation from Software Requirements. [arXiv:2610.36584](https://arxiv.org/abs/2610.36584).
8. Shi, Y., Song, R. (2026). ReqTestAgent: execution-grounded language-model agents for acceptance testing under requirement ambiguity. Frontiers in Artificial Intelligence 9, 1960601. [doi:10.3389/frai.2026.1960601](https://doi.org/10.3389/frai.2026.1960601).
9. Banik, D., Chowdhury, K., Shamim, S. I. (2026). All Smoke, No Alarm: Oracle Signals in Agent-Authored Test Code. [arXiv:2606.18168](https://arxiv.org/abs/2606.18168).
10. Ma, T., Eisty, N. U. (2026). From Business Requirements to Test Assertions: Evaluating LLM-Generated Oracles on Real Bugs. [arXiv:2607.10277](https://arxiv.org/abs/2607.10277).
11. Malhotra, S. (2026). Healed, but on What? An Empirical Study of Self-Healing Web Locators Across Released Versions of Twenty-One Applications. [arXiv:2612.29633](https://arxiv.org/abs/2612.29633).
12. Malhotra, S. (2027). LLM self-healing of web locators as assisted triage: An adversarial benchmark, deployment lessons, and an unconfirmed cross-layer observability blueprint. Journal of Systems and Software 245, 113157. [doi:10.1016/j.jss.2026.113157](https://doi.org/10.1016/j.jss.2026.113157); [SSRN 6963910](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=6963910). *Số liệu lấy từ tóm tắt do công cụ tìm kiếm trả về; thông tin tạp chí lấy từ danh mục tham khảo của [11].*
13. Nass, M., Alégroth, E., Feldt, R. (2024). Improving web element localization by using a large language model. Software Testing, Verification and Reliability 34(7), e1893. [arXiv:2310.02046](https://arxiv.org/abs/2310.02046).
14. Xu, Z., Li, Q., Tan, S. H. (2025). Understanding and Enhancing Attribute Prioritization in Fixing Web UI Tests with LLMs. ICST 2025, 326–337. [arXiv:2312.05778](https://arxiv.org/abs/2312.05778).
15. de Moura, T. S., Adamietz, L., Mehboob, S., Noller, Y. (2026). ReproBreak: A Dataset of Reproducible Web Locator Breaks. [arXiv:2605.12158](https://arxiv.org/abs/2605.12158).
16. Lee, H. (2026). Practical Limits of Autonomous Test Repair: A Multi-Agent Case Study with LLM-Driven Discovery and Self-Correction. [arXiv:2605.01471](https://arxiv.org/abs/2605.01471).
17. Yandrapally, R., Mesbah, A. (2021). Mutation Analysis for Assessing End-to-End Web Tests. ICSME 2021. [PDF của tác giả](https://people.ece.ubc.ca/amesbah/resources/papers/icsme21.pdf).
