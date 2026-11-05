# Validation of the M5 split (plan v1.2) on the pilot data

- Date: 2026-11-05 · same inputs as `reports/rq3-analysis-validation/` (pilot defect matrix
  `2026-10-29T02-36-37-269Z`, 12 pilot scenarios), analysis code with the M5 split
- Command: `npm run rq3:analyze -- --matrix reports/defects/defect-matrix-2026-10-29T02-36-37-269Z.json --scenarios experiments/generated --out reports/rq3-analysis-validation-v1.2`
- The rule was written before this run and was **not changed** after it.

## Relabeling of the four former M5 defects

| Defect | Trigger | v1.1 | v1.2 (automatic) | Rule that decided | Hand audit (v1.1 AUDIT.md) | Comparison |
|---|---|---|---|---|---|---|
| enter_key_ignored | alternate_path | M5 | **M5b** | no survivor has a step type outside fill/click/select | coverage gap: nobody presses Enter | agrees |
| wrong_error_text | negative_input | M5 | **M5?** | negative_input: the input that exposes the defect is not stored | off-target oracle (M5a) | undecided (not contradicted) |
| empty_password_accepted | negative_input | M5 | **M5?** | same | coverage gap (M5b) | undecided |
| password_prefix_match | specific_data | M5 | **M5?** | survivors enter data on the feature, the needed value is not stored | coverage gap (M5b) | undecided |

All other 14 labels are unchanged (M1 10, M3 4). The automatic rule decides only where the stored
data can decide; it decides no case against the hand audit.

**Data needed to decide the three M5? cases automatically:** a machine-readable statement of each
defect's exposing condition, which the catalog does not contain (it has only prose):
`wrong_error_text` – any invalid input; `empty_password_accepted` – a valid email with an empty
password; `password_prefix_match` – a password that is a strict prefix of the valid one. Until
such a field exists (it would be a new, versioned input, not an edit of the catalog), these cases
go through the manual audit: `manual-audit-flat_generated.template.json` lists them (union and
each generation) with the defect's expected / defective behaviour and the survivors' steps and
assertions; a filled copy is passed back with `--audit`.

No real RQ3 generation exists: `data/generation-runs` holds only the 6 pilot records of
2026-10-22 and `experiments/generated-rq3` does not exist.
