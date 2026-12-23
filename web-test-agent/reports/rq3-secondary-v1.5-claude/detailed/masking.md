# RQ3 secondary analysis: self-healing masking (descriptive)

- Plan amendment A6; descriptive only, no causal claim
- Baseline replay: `reports/defects-v1.5-claude/detailed/defect-matrix-2026-12-22T15-29-51-089Z.json` (configuration baseline)
- Full-agent replay: `reports/defects-v1.5-claude/detailed-full-agent/defect-matrix-2026-12-23T04-20-34-984Z.json` (configuration full-agent)
- Scenarios in both: 93
- Valid scenarios: baseline 65/93, full-agent 65/93

| Measure | Value |
|---|---|
| Defects masked (baseline detects, full-agent does not) | 0 |
| Defects reverse (full-agent detects, baseline does not) | 0 |
| Pairs masked / both / reverse / not comparable | 0 / 346 / 0 / 0 |
| Baseline kill kinds of masked pairs | step 0, assertion 0 |

