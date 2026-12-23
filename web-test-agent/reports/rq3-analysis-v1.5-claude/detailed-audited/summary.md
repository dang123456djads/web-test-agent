# RQ3 analysis summary

- Scenarios: `experiments/generated-rq3-v1.5-claude/demo-site-v1` · matrices: `reports/defects-v1.5-claude/detailed/defect-matrix-2026-12-22T15-29-51-089Z.json` · configuration baseline
- Manual audit applied to demo-site-v1: 4 decision(s) from D:\NCKH_TestWeb\web-test-agent\reports\rq3-analysis-v1.5-claude\detailed\manual-audit-demo-site-v1.filled.json

| Spec set | DDR_union | DDR_per_generation (mean, min, max, n) | False-alarm rate | Valid-scenario rate | Kill kinds (step / assertion) | M1 | M2 | M3 | M4 | M5a | M5b | M5? |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| demo-site-v1 | 17/25 | 68.0%, 68.0%, 68.0%, 3 | 28/93 | 65/93 | 651 / 387 | 0 | 6 | 0 | 0 | 0 | 2 | 0 |
