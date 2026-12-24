# Truy vết số liệu

Do `node tools/analysis/report-tables.js` tạo ra; không sửa tay. Kiểm tra lại: `node tools/analysis/report-tables.js --check`.

## Nguồn của từng bảng

| Bảng | Nội dung | Mã nguồn |
| --- | --- | --- |
| 1 | Kết quả sinh kịch bản | `rq1.detailed`, `rq1.vague` |
| 2 | Kịch bản hợp lệ theo chức năng | `rq1.detailed`, `rq1.vague` |
| 3 | Số thay đổi được phục hồi | `rq2` |
| 4 | Phục hồi theo kiểu hỏng | `rq2` |
| 5 | Kết quả phát hiện lỗi | `rq3.detailed`, `rq3.vague` |
| 6 | Lỗi phát hiện theo nhóm | `rq3.detailed`, `rq3.vague` |
| 7 | Vì sao bỏ sót | `rq3.detailed.labels`, `rq3.vague.labels` |
| 8 | Phân tích phụ: bật tự phục hồi bằng luật có che lỗi không | `secondary.detailed`, `secondary.vague` |
| 9 | Trước và sau khi bổ sung 3 phần tử | `observation.detailed`, `observation.vague` |
| 10 | Lỗi phát hiện của hai bên | `rq3.detailed`, `rq3.vague`, `author.defects` |
| 11 | RQ4: số thay đổi giao diện cần người sửa | `rq2`, `author.mutations` |
| 12 | Từng lỗi cài sẵn ("x" là bắt được) | `rq3.detailed`, `rq3.vague`, `observation.detailed`, `observation.vague`, `author.defects` |
| 13 | Từng thay đổi giao diện ("x" là không cần người sửa) | `rq2`, `author.mutations` |

## File gốc của từng mã nguồn

Đường dẫn tính từ `web-test-agent/`. SHA-256 tính trên nội dung với xuống dòng LF.

| Mã nguồn | File | SHA-256 |
| --- | --- | --- |
| `rq1.detailed` | `experiments/generated-rq3-v1.5-claude/demo-site-v1/counter/r1/_run.meta.json` | `ec09fd910d9fe936b56cd88f4b70e512cb2d6b6a9cfda73854ca8f3a45fec833` |
| `rq1.detailed` | `experiments/generated-rq3-v1.5-claude/demo-site-v1/counter/r2/_run.meta.json` | `a8f4b4534e8cf1e8bf5a6644ed25c5d4d239540ea29980944b0c685b83752188` |
| `rq1.detailed` | `experiments/generated-rq3-v1.5-claude/demo-site-v1/counter/r3/_run.meta.json` | `cf425b5a05d89c7ff28ba5f45f6f8523972f904757d08155fe90130612006c6a` |
| `rq1.detailed` | `experiments/generated-rq3-v1.5-claude/demo-site-v1/login/r1/_run.meta.json` | `adaf1923e50985e90707c98d6309c9dce83b8300bc666ac9929300a14f2a8336` |
| `rq1.detailed` | `experiments/generated-rq3-v1.5-claude/demo-site-v1/login/r2/_run.meta.json` | `2c1fbf9897bd2dd5b4a4198b5a5ef9b1c784b253adc45249bc25eb58544f248c` |
| `rq1.detailed` | `experiments/generated-rq3-v1.5-claude/demo-site-v1/login/r3/_run.meta.json` | `dd0984eecb316ae12735f2fca9d67c601ac7bd12157e8a344ad5230dbb04b3e5` |
| `rq1.detailed` | `experiments/generated-rq3-v1.5-claude/demo-site-v1/logout/r1/_run.meta.json` | `28d28898015990a80f71b1aae2c7c35eb55624d6949c7101408ce15314725be0` |
| `rq1.detailed` | `experiments/generated-rq3-v1.5-claude/demo-site-v1/logout/r2/_run.meta.json` | `8e9b90141817dbabd65231e0b3163d0460a0d4bf9345bffac64f1573e0fc9bcb` |
| `rq1.detailed` | `experiments/generated-rq3-v1.5-claude/demo-site-v1/logout/r3/_run.meta.json` | `68555833a8df8e0083e5e717284e548e5a4e96c13052eb32e1135d91402e1b9e` |
| `rq1.detailed` | `experiments/generated-rq3-v1.5-claude/demo-site-v1/navigation/r1/_run.meta.json` | `750f3a0db1d7a640daef8819c5d2736cd85736940e219f8037f69f0d3083cb7b` |
| `rq1.detailed` | `experiments/generated-rq3-v1.5-claude/demo-site-v1/navigation/r2/_run.meta.json` | `0ab1bd32b56a71e2ef6066ccdce3e5c493fec4b813eb5b1b0f0d6127c1f11342` |
| `rq1.detailed` | `experiments/generated-rq3-v1.5-claude/demo-site-v1/navigation/r3/_run.meta.json` | `170f077924d3ea9d0de08de299ad5f7de8bbc094e2b67b60ff71d8e790d914a2` |
| `rq1.detailed` | `experiments/generated-rq3-v1.5-claude/demo-site-v1/role-selection/r1/_run.meta.json` | `dd37e2dfd180afa6d0fa7a2e68e90957e81e34529097751fee038ae5d18f90e1` |
| `rq1.detailed` | `experiments/generated-rq3-v1.5-claude/demo-site-v1/role-selection/r2/_run.meta.json` | `d5c27a64a2c96261bb49573f18e436b7c05fa75afec7bb9cddde7d6f8caa54bb` |
| `rq1.detailed` | `experiments/generated-rq3-v1.5-claude/demo-site-v1/role-selection/r3/_run.meta.json` | `7923ff30cc3f4e8750b0e1593225950ff506789980aa652b353b4991f6ccfa62` |
| `rq1.detailed` | `reports/defects-v1.5-claude/detailed/defect-matrix-2026-12-22T15-29-51-089Z.json` | `2918297621b04ce97f2cbeb4b9924814fb659b6bc766f66fe522f1872c3f1301` |
| `rq3.detailed` | `reports/defects-v1.5-claude/detailed/defect-matrix-2026-12-22T15-29-51-089Z.json` | `2918297621b04ce97f2cbeb4b9924814fb659b6bc766f66fe522f1872c3f1301` |
| `rq3.detailed.labels` | `reports/rq3-analysis-v1.5-claude/detailed-audited/rq3-analysis-demo-site-v1.json` | `d13062ee9960168591d1b07691b8b4dff85232677bcf2a889f72459608fa915f` |
| `secondary.detailed` | `reports/defects-v1.5-claude/detailed/defect-matrix-2026-12-22T15-29-51-089Z.json` | `2918297621b04ce97f2cbeb4b9924814fb659b6bc766f66fe522f1872c3f1301` |
| `secondary.detailed` | `reports/defects-v1.5-claude/detailed-full-agent/defect-matrix-2026-12-23T04-20-34-984Z.json` | `4a61d3eed4e7c56fb63236ccb6308afe9bd36464a5981b94fd8b65afaf232ddd` |
| `observation.detailed` | `reports/defects-v1.5-claude/detailed/defect-matrix-2026-12-22T15-29-51-089Z.json` | `2918297621b04ce97f2cbeb4b9924814fb659b6bc766f66fe522f1872c3f1301` |
| `observation.detailed` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-v1/counter/r1/_run.meta.json` | `0f69ed39c85f2f8533abfc697cec7fa8b549b2c0017d97cba64b00dbad41293b` |
| `observation.detailed` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-v1/counter/r2/_run.meta.json` | `ed564fec7219ebcc998661b7dbb883df93ded3f8928c77be5a993131462374f6` |
| `observation.detailed` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-v1/counter/r3/_run.meta.json` | `3b3f8d7461c2037df2685ead3fc4f190e1342bc53427be69498910681825d3d0` |
| `observation.detailed` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-v1/login/r1/_run.meta.json` | `4b948055f2ec86d9a8a801ace7d03394e6dd6da566fbd2749cbb4a5e880a79fa` |
| `observation.detailed` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-v1/login/r2/_run.meta.json` | `61116c97c55fb5bf3903cf74c48a33b08e4677e078c4be3883731f0ab5f7ebaa` |
| `observation.detailed` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-v1/login/r3/_run.meta.json` | `e7016ee6115b629e4f6ec71bf4d345da33342ae34e49313b9d335906377bce56` |
| `observation.detailed` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-v1/logout/r1/_run.meta.json` | `f2b0f39c8bc0ec53616a822c60bfb52e982307f0fd5fd7480fd3963849dfdfed` |
| `observation.detailed` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-v1/logout/r2/_run.meta.json` | `2eb41a7e284ea7c008a3da4e1bf940cbeeb465a74738f5d8618af826d3d38feb` |
| `observation.detailed` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-v1/logout/r3/_run.meta.json` | `4088e972c2f0d23d7f3d18b3bb657cbaa3045d7eba59b7828b1d558e6835d167` |
| `observation.detailed` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-v1/navigation/r1/_run.meta.json` | `ca1b870d689839208679a3b7b9387b2b726d2e60c492ab91fff453b229c803e2` |
| `observation.detailed` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-v1/navigation/r2/_run.meta.json` | `3fbccb9d5d6b13ce8fced4733c7622a43b5e2bac419dca3235aa20cb7412b584` |
| `observation.detailed` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-v1/navigation/r3/_run.meta.json` | `c03192e299f42ea7dc9c532c8f0c97f5f582feea67c052bad888e3afba3b2f62` |
| `observation.detailed` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-v1/role-selection/r1/_run.meta.json` | `d9b9fdfdcadfe0711aa40649eeed92ed9d25f0735c1859f6d27ca567271a82a8` |
| `observation.detailed` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-v1/role-selection/r2/_run.meta.json` | `3df8e8fbc8948a7c50d8e154b9d1dd7569ddc09d796d6ea2b20788e23559a22f` |
| `observation.detailed` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-v1/role-selection/r3/_run.meta.json` | `15a3edd95c49c789f7d9c806b190d9df9025ef44ceae5670c98987703eb20c8b` |
| `observation.detailed` | `reports/defects-v1.8-observation/treatment/detailed-baseline/defect-matrix-2026-12-23T09-50-41-467Z.json` | `617433b0c9c1072432f6ca4049e0560093228f7ac4a6df6c30b1a27299a6596b` |
| `observation.detailed` | `reports/defects-v1.8-observation/control/detailed-baseline/defect-matrix-2026-12-23T09-50-47-609Z.json` | `28bee3cf5215b2676cbf2301facadd3b422890c0d4f4fb290e57d6f404d5db86` |
| `rq1.vague` | `experiments/generated-rq3-v1.5-claude/demo-site-vague-v1/counter/r1/_run.meta.json` | `4b7a6180864985edbedf7ed9d342b1bfbe0c1d59c9fee9704f7224a442f4625d` |
| `rq1.vague` | `experiments/generated-rq3-v1.5-claude/demo-site-vague-v1/counter/r2/_run.meta.json` | `fea62bfd487b9333c76a3ec7797f6c4ab796b844d7457a512b135aa38ac81bd9` |
| `rq1.vague` | `experiments/generated-rq3-v1.5-claude/demo-site-vague-v1/counter/r3/_run.meta.json` | `09bbbb57820702b3b241f2f0112d8c1b3d672313270bb88b3d0537a79a3ebad9` |
| `rq1.vague` | `experiments/generated-rq3-v1.5-claude/demo-site-vague-v1/login/r1/_run.meta.json` | `ff8cc9e906238c92afb359bf91e8f33013c5ee1a1281467b7cc04de05446a7a1` |
| `rq1.vague` | `experiments/generated-rq3-v1.5-claude/demo-site-vague-v1/login/r2/_run.meta.json` | `b13b2928ccd784717bbdc1b00a465de031f580fb99d46022406feb71b826bbb9` |
| `rq1.vague` | `experiments/generated-rq3-v1.5-claude/demo-site-vague-v1/login/r3/_run.meta.json` | `54585b1af6b95448d98570a44579bd55f1bdcb40ca5f33cc34f4e7753a55171f` |
| `rq1.vague` | `experiments/generated-rq3-v1.5-claude/demo-site-vague-v1/logout/r1/_run.meta.json` | `002a53eaedda6bad751f12f48e538971e6c5fc722b3d08c119c3fe0423c4a7fa` |
| `rq1.vague` | `experiments/generated-rq3-v1.5-claude/demo-site-vague-v1/logout/r2/_run.meta.json` | `cde01d6a3fc1f3b9b7cb6e0eca00124d02ee7a6770f3261379a3f12c13e5a1f6` |
| `rq1.vague` | `experiments/generated-rq3-v1.5-claude/demo-site-vague-v1/logout/r3/_run.meta.json` | `81da1f6cb732b67d5bca25ea8d6ea52b89928fbc0a96fe68e9531c8b3f56e2c8` |
| `rq1.vague` | `experiments/generated-rq3-v1.5-claude/demo-site-vague-v1/navigation/r1/_run.meta.json` | `65bfeed46160d3d4fff0bbf45871915105e7936e0a7b86f498c8f550d5802939` |
| `rq1.vague` | `experiments/generated-rq3-v1.5-claude/demo-site-vague-v1/navigation/r2/_run.meta.json` | `a42e7ddf9a08116919229bb029c51762cd41be219cb0edebd56ea637ad2d56f9` |
| `rq1.vague` | `experiments/generated-rq3-v1.5-claude/demo-site-vague-v1/navigation/r3/_run.meta.json` | `fb4431b135da5db9ebdbbc64b6c55feb79642cebc010359783fcadb5ff0213ab` |
| `rq1.vague` | `experiments/generated-rq3-v1.5-claude/demo-site-vague-v1/role-selection/r1/_run.meta.json` | `cab7b00ac785bcc1378e4d3a4a4cc49ba6aa0f6fbd03a9064e580f4652f04538` |
| `rq1.vague` | `experiments/generated-rq3-v1.5-claude/demo-site-vague-v1/role-selection/r2/_run.meta.json` | `e370376438f5de65444283c26dc5739cbdf8adcd9e521daa10ae32b85e7bebdb` |
| `rq1.vague` | `experiments/generated-rq3-v1.5-claude/demo-site-vague-v1/role-selection/r3/_run.meta.json` | `c68e04175c3c06f95f6ee4f68219e545d15578177e3e89b38d294267baeb251a` |
| `rq1.vague` | `reports/defects-v1.5-claude/vague/defect-matrix-2026-12-22T14-29-07-370Z.json` | `3693e474bdc746dcf65fbf35d1e7fedd58ae6e454c2c120d8c58ab3f0e847037` |
| `rq3.vague` | `reports/defects-v1.5-claude/vague/defect-matrix-2026-12-22T14-29-07-370Z.json` | `3693e474bdc746dcf65fbf35d1e7fedd58ae6e454c2c120d8c58ab3f0e847037` |
| `rq3.vague.labels` | `reports/rq3-analysis-v1.5-claude/vague-audited/rq3-analysis-demo-site-vague-v1.json` | `9beea15013ea367a836d403bd3dd76656bc833df6d8afa1284d9b9b4c90751ca` |
| `secondary.vague` | `reports/defects-v1.5-claude/vague/defect-matrix-2026-12-22T14-29-07-370Z.json` | `3693e474bdc746dcf65fbf35d1e7fedd58ae6e454c2c120d8c58ab3f0e847037` |
| `secondary.vague` | `reports/defects-v1.5-claude/vague-full-agent/defect-matrix-2026-12-23T04-00-19-010Z.json` | `89db0eaeb4ec79f11a621955d4d1acbfb3efd164dc10e03a992e43a84f8d0f6a` |
| `observation.vague` | `reports/defects-v1.5-claude/vague/defect-matrix-2026-12-22T14-29-07-370Z.json` | `3693e474bdc746dcf65fbf35d1e7fedd58ae6e454c2c120d8c58ab3f0e847037` |
| `observation.vague` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-vague-v1/counter/r1/_run.meta.json` | `90226315d1a8e57aa97348da3826d4c2608b13e373d46dc477d1c2369986b879` |
| `observation.vague` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-vague-v1/counter/r2/_run.meta.json` | `ea7e06a33f5ecfcbb8855117ff7db40c8c106f5250a0369591fc6f29d88a2485` |
| `observation.vague` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-vague-v1/counter/r3/_run.meta.json` | `5f76b417e92d2cbc6d5fa6bf141d47e5ad6183c6ac485b1132c95f7d64ffd8ca` |
| `observation.vague` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-vague-v1/login/r1/_run.meta.json` | `5afbc2c5bd3772d82b5b90e60a53a0e03c1c44215f055ffa47227f8ea8380328` |
| `observation.vague` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-vague-v1/login/r2/_run.meta.json` | `4c36aa4650e4a795702350c0677f257a517d1e6c7bfd1e9c5628baa55087e767` |
| `observation.vague` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-vague-v1/login/r3/_run.meta.json` | `574719c2a1f85fcbcfff8a43ba7e008547cc9fd918795fb8ef9efdeda6f8ede5` |
| `observation.vague` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-vague-v1/logout/r1/_run.meta.json` | `67aa1a77d01be410b691a71dbc1e892d808e41374b8e9c5179136ed8155f9736` |
| `observation.vague` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-vague-v1/logout/r2/_run.meta.json` | `6875b24e1dbf247ed6ab8365d7a5fd3c7952d82370ef99c76eb95df4dfc3fdd3` |
| `observation.vague` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-vague-v1/logout/r3/_run.meta.json` | `ded08c1d70c54fa6f41befbaed1dfb259d7962d42433446bfd8f4b030be3d363` |
| `observation.vague` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-vague-v1/navigation/r1/_run.meta.json` | `14daf346cd55e9ed950a4337742e2de7a2976757af569899674be4b311b6ff81` |
| `observation.vague` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-vague-v1/navigation/r2/_run.meta.json` | `eadc92214ed86adb7bdbacdf70188b1c8eec09fe056f81ff25e314cff9e4b1b0` |
| `observation.vague` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-vague-v1/navigation/r3/_run.meta.json` | `18537e1eff881472c13e5bf23a099da6791ef9a6ac1391f3a08e0e100a7f6914` |
| `observation.vague` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-vague-v1/role-selection/r1/_run.meta.json` | `70c36b79a875877582adf065d3633f548c2fd07e3439c10947b74cedaf8f86b0` |
| `observation.vague` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-vague-v1/role-selection/r2/_run.meta.json` | `ce42c0ef26b4501ab6bcfb62ef3b0b6408ffb22d4805c9c20e15f3e7c7179299` |
| `observation.vague` | `experiments/generated-rq3-v1.8-observation/treatment/demo-site-vague-v1/role-selection/r3/_run.meta.json` | `fbcd3a7ab76b1aedfe4a0393c708e7a5fa31ca445028a0172c51afccd7115f1f` |
| `observation.vague` | `reports/defects-v1.8-observation/treatment/vague-baseline/defect-matrix-2026-12-23T09-50-53-322Z.json` | `d265ba242fdb60be542c1b44626fa5045d9b88bad4e10d34734c7734a274e3b8` |
| `observation.vague` | `reports/defects-v1.8-observation/control/vague-baseline/defect-matrix-2026-12-23T09-50-58-946Z.json` | `180373fab1eb3392f6e0bb0326caf17ac33e0c5866c424ab029de9b72095cea2` |
| `rq2` | `reports/mutations/mutation-matrix-2026-11-08T02-09-24-352Z.json` | `2285c56f667192e0e8d00ee9465aebde66dbd9b5535d5d80be762c36372a61fc` |
| `rq2` | `reports/mutations-v1.7-claude/mutation-matrix-2026-12-22T15-56-53-541Z.json` | `4cd1c0c110ecfd7104518958edbc0ecf1f51fbb0217f5660dfd0d3519f82fde0` |
| `author.defects` | `experiments/baseline-results-v1.9-rerun/defect-run/runs.jsonl` | `4bae272cc741afa04d6e76d0b54f5fa68742d3060eec3259ca0d5e51e33985eb` |
| `author.mutations` | `experiments/baseline-results-v1.9-rerun/defect-run/runs.jsonl` | `4bae272cc741afa04d6e76d0b54f5fa68742d3060eec3259ca0d5e51e33985eb` |
| `author.mutations` | `experiments/baseline-results-v1.9-rerun/mutation-run/runs.jsonl` | `22503575d47ab22dfaffa6832705aec51d948f16f57cfd001daca1e6c29a2436` |

## Đối chiếu

49/49 phép đối chiếu khớp. "Tính lại" là số của công cụ này; "Đang ghi" là số do công cụ gốc lưu hoặc câu trong tài liệu.

| Nội dung | Tính lại | Đang ghi | Nơi ghi | Khớp |
| --- | --- | --- | --- | --- |
| detailed: lỗi phát hiện | 17 | 17 | `reports/defects-v1.5-claude/detailed/defect-matrix-2026-12-22T15-29-51-089Z.json` | có |
| detailed: kịch bản hợp lệ | 65 | 65 | `reports/defects-v1.5-claude/detailed/defect-matrix-2026-12-22T15-29-51-089Z.json` | có |
| detailed: hợp lệ ở lần chạy sạch riêng | 65 | 65 | `_clean-run-2026-12-22T09-31-59-282Z.json` | có |
| detailed: danh sách lỗi phát hiện | about_link_opens_settings double_submit_required email_not_checked empty_accepted empty_error_missing empty_password_accepted invalid_silent login_btn_disabled logout_noop no_hash_after_login password_not_checked role_message_hidden role_message_wrong_value success_with_error_toast valid_does_nothing valid_shows_error wrong_error_text | about_link_opens_settings double_submit_required email_not_checked empty_accepted empty_error_missing empty_password_accepted invalid_silent login_btn_disabled logout_noop no_hash_after_login password_not_checked role_message_hidden role_message_wrong_value success_with_error_toast valid_does_nothing valid_shows_error wrong_error_text | `reports/rq3-analysis-v1.5-claude/detailed-audited/rq3-analysis-demo-site-v1.json` | có |
| detailed: cặp cả hai · bị che · ngược | 346 0 0 | 346 0 0 | `reports/rq3-secondary-v1.5-claude/detailed/masking.json` | có |
| detailed: bổ sung quan sát, trước → sau | 17 23 23,23,23 | 17 23 23,23,23 | `reports/defects-v1.8-observation/observation-comparison-2026-12-23T09-51-39-567Z.json` | có |
| detailed: lỗi bắt thêm | counter_decrement_noop counter_increment_by_two counter_not_reset_on_logout page_indicator_stale profile_link_dead settings_back_noop | counter_decrement_noop counter_increment_by_two counter_not_reset_on_logout page_indicator_stale profile_link_dead settings_back_noop | `reports/defects-v1.8-observation/observation-comparison-2026-12-23T09-51-39-567Z.json` | có |
| vague: lỗi phát hiện | 15 | 15 | `reports/defects-v1.5-claude/vague/defect-matrix-2026-12-22T14-29-07-370Z.json` | có |
| vague: kịch bản hợp lệ | 82 | 82 | `reports/defects-v1.5-claude/vague/defect-matrix-2026-12-22T14-29-07-370Z.json` | có |
| vague: hợp lệ ở lần chạy sạch riêng | 82 | 82 | `_clean-run-2026-12-22T09-31-59-282Z.json` | có |
| vague: danh sách lỗi phát hiện | about_link_opens_settings double_submit_required email_not_checked empty_accepted empty_error_missing empty_password_accepted invalid_silent login_btn_disabled logout_noop password_not_checked password_prefix_match profile_link_dead success_with_error_toast valid_does_nothing valid_shows_error | about_link_opens_settings double_submit_required email_not_checked empty_accepted empty_error_missing empty_password_accepted invalid_silent login_btn_disabled logout_noop password_not_checked password_prefix_match profile_link_dead success_with_error_toast valid_does_nothing valid_shows_error | `reports/rq3-analysis-v1.5-claude/vague-audited/rq3-analysis-demo-site-vague-v1.json` | có |
| vague: cặp cả hai · bị che · ngược | 371 0 0 | 371 0 0 | `reports/rq3-secondary-v1.5-claude/vague/masking.json` | có |
| vague: bổ sung quan sát, trước → sau | 15 17 17,17,16 | 15 17 17,17,16 | `reports/defects-v1.8-observation/observation-comparison-2026-12-23T09-51-39-567Z.json` | có |
| vague: lỗi bắt thêm | counter_decrement_noop counter_increment_by_two | counter_decrement_noop counter_increment_by_two | `reports/defects-v1.8-observation/observation-comparison-2026-12-23T09-51-39-567Z.json` | có |
| RQ2 không cơ chế: phục hồi · chập chờn · gọi AI | 0 0 0 | 0 0 0 | `reports/mutations/mutation-matrix-2026-11-08T02-09-24-352Z.json` | có |
| RQ2 luật: phục hồi · chập chờn · gọi AI | 14 0 0 | 14 0 0 | `reports/mutations/mutation-matrix-2026-11-08T02-09-24-352Z.json` | có |
| RQ2 luật, grounding-only: phục hồi · chập chờn · gọi AI | 14 0 0 | 14 0 0 | `reports/mutations/mutation-matrix-2026-11-08T02-09-24-352Z.json` | có |
| RQ2 luật và Claude: phục hồi · chập chờn · gọi AI | 20 0 18 | 20 0 18 | `reports/mutations-v1.7-claude/mutation-matrix-2026-12-22T15-56-53-541Z.json` | có |
| RQ2 Claude, grounding-only: phục hồi · chập chờn · gọi AI | 20 0 18 | 20 0 18 | `reports/mutations-v1.7-claude/mutation-matrix-2026-12-22T15-56-53-541Z.json` | có |
| Bộ tác giả: lỗi phát hiện | about_link_opens_settings counter_decrement_noop counter_increment_by_two counter_not_reset_on_logout double_submit_required email_not_checked empty_accepted empty_error_missing empty_password_accepted enter_key_ignored invalid_silent login_btn_disabled logout_noop no_hash_after_login page_indicator_stale password_not_checked profile_link_dead role_message_hidden role_message_wrong_value settings_back_noop valid_does_nothing valid_shows_error wrong_error_text | about_link_opens_settings counter_decrement_noop counter_increment_by_two counter_not_reset_on_logout double_submit_required email_not_checked empty_accepted empty_error_missing empty_password_accepted enter_key_ignored invalid_silent login_btn_disabled logout_noop no_hash_after_login page_indicator_stale password_not_checked profile_link_dead role_message_hidden role_message_wrong_value settings_back_noop valid_does_nothing valid_shows_error wrong_error_text | `experiments/baseline-results-v1.9-rerun/summary.json` | có |
| Bộ tác giả: thay đổi cần sửa | 7 | 7 | `experiments/baseline-results-v1.9-rerun/summary.json` | có |
| Trang "Kết quả" của giao diện | khớp | khớp | `web/src/data/research.json` | có |
| · 2. Hợp lệ / được chấp nhận · 65/93 (69,9%) · 82/85 (96,5%) · | có trong tài liệu | có trong tài liệu | `docs/results/RQ1-CLAUDE.md` | có |
| · 3. Hợp lệ và quan sát được kết quả / được chấp nhận · 36/93 (38,7%) · 33/85 (38,8%) · | có trong tài liệu | có trong tài liệu | `docs/results/RQ1-CLAUDE.md` | có |
| · Bộ đếm · 18/18 · 11/11 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ1-CLAUDE.md` | có |
| · Đăng nhập · 15/21 · 27/27 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ1-CLAUDE.md` | có |
| · Đăng xuất · 14/18 · 15/15 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ1-CLAUDE.md` | có |
| · Điều hướng · 0/18 · 21/21 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ1-CLAUDE.md` | có |
| · Chọn vai trò · 18/18 · 8/11 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ1-CLAUDE.md` | có |
| · Không có cơ chế · 0/23 (0%) · 3 · 0 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ2-CLAUDE.md` | có |
| · Heuristic, không LLM · 14/23 (60,9%) · 3 · 0 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ2-CLAUDE.md` | có |
| · Heuristic + Claude · 20/23 (87,0%) · 3 · 0 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ2-CLAUDE.md` | có |
| · Locator cũ khớp nhầm phần tử khác · 0/3 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ2-CLAUDE.md` | có |
| Đủ 150/150 lượt trong một lần chạy, 36 lượt gọi model | có trong tài liệu | có trong tài liệu | `docs/results/RQ2-CLAUDE.md` | có |
| · DDR_union · 17/25 (68%) · 15/25 (60%) · | có trong tài liệu | có trong tài liệu | `docs/results/RQ3-CLAUDE.md` | có |
| · DDR từng lần sinh (1 · 2 · 3) · 17 · 17 · 17 · 15 · 15 · 15 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ3-CLAUDE.md` | có |
| · Báo động giả · 28/93 (30,1%) · 3/85 (3,5%) · | có trong tài liệu | có trong tài liệu | `docs/results/RQ3-CLAUDE.md` | có |
| · Cặp (lỗi, kịch bản) bắt được ở cả hai · 346 · 371 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ3-CLAUDE.md` | có |
| · Lượt có gọi tự phục hồi · 630/4836 · 492/4420 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ3-CLAUDE.md` | có |
| 13 884 lượt chạy | có trong tài liệu | có trong tài liệu | `docs/results/RQ3-CLAUDE.md` | có |
| · Lỗi phát hiện trên 25 · 17 → 23 · 15 → 17 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ3-OBSERVATION.md` | có |
| · Kịch bản hợp lệ · 65/93 → 78/93 · 82/85 → 82/87 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ3-OBSERVATION.md` | có |
| · Báo động giả · 28/93 → 15/93 · 3/85 → 5/87 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ3-OBSERVATION.md` | có |
| 19 266 lượt chạy | có trong tài liệu | có trong tài liệu | `docs/results/RQ3-OBSERVATION.md` | có |
| · Từ yêu cầu chi tiết · 23/25 (5 file) · 17/25 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ3-RQ4-AUTHOR-SUITE.md` | có |
| · Từ yêu cầu mơ hồ · 18/25 (5 file) · 15/25 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ3-RQ4-AUTHOR-SUITE.md` | có |
| · Bộ test do tác giả viết · 7/23 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ3-RQ4-AUTHOR-SUITE.md` | có |
| · Agent, tự phục hồi bằng luật · 9/23 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ3-RQ4-AUTHOR-SUITE.md` | có |
| · Agent, có thêm Claude · 3/23 · | có trong tài liệu | có trong tài liệu | `docs/results/RQ3-RQ4-AUTHOR-SUITE.md` | có |
