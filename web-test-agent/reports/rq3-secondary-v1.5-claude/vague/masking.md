# RQ3 secondary analysis: self-healing masking (descriptive)

- Plan amendment A6; descriptive only, no causal claim
- Baseline replay: `reports/defects-v1.5-claude/vague/defect-matrix-2026-12-22T14-29-07-370Z.json` (configuration baseline)
- Full-agent replay: `reports/defects-v1.5-claude/vague-full-agent/defect-matrix-2026-12-23T04-00-19-010Z.json` (configuration full-agent)
- Scenarios in both: 85
- Valid scenarios: baseline 82/85, full-agent 82/85

| Measure | Value |
|---|---|
| Defects masked (baseline detects, full-agent does not) | 0 |
| Defects reverse (full-agent detects, baseline does not) | 0 |
| Pairs masked / both / reverse / not comparable | 0 / 371 / 0 / 0 |
| Baseline kill kinds of masked pairs | step 0, assertion 0 |

