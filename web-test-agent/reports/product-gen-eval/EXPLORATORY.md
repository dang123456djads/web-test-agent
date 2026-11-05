# Product generator – exploratory defect-detection check

**Exploratory, outside the RQ3 pre-registered plan.** This result is not an
RQ3 result, is not fed into `npm run rq3:analyze` / `rq3:secondary`, and is
not recorded in `docs/rq3-analysis-plan.md`. The matrix file below uses the
generic defect-report template, whose title says "(RQ3)"; that title comes
from the shared template, not from the plan.

- Generator: `product-v2.0`, **heuristic mode** (no LLM call), from the
  demo-site site map (`npm run product:generate -- --url demo`).
- Generated cases: `experiments/generated-product/file_demo-site/2026-11-05T16-31-17-129Z_heuristic/` (4 cases, 4 accepted by the existing validator,
  4 runnable). No success-path case: the login form needs credentials and
  none were supplied, so none were invented.
- Replay: `npm run defects -- --scenarios experiments/generated-product/file_demo-site/2026-11-05T16-31-17-129Z_heuristic/scenarios --config baseline --no-llm --repeat 3 --output reports/product-gen-eval`
- Matrix: `reports/product-gen-eval/defect-matrix-2026-11-05T16-38-42-877Z.json` (and the `.md` next to it).

| Measure | Value |
|---|---|
| Defect detection rate | 5/25 (20.0%) |
| Valid scenarios (pass on the clean build, 3/3 repeats) | 4/4 |
| False alarms (fail on the clean build) | 0 (0.0%) |
| Flaky cells | 0 |
| Detected | empty_accepted, invalid_silent, empty_error_missing, double_submit_required, login_btn_disabled |

Why so few: without credentials the crawler sees only the login page, and
the demo-site login fields carry no HTML constraints (no `required`,
`minlength`, `pattern`), so only "all fields empty" and three malformed
e-mails can be designed; nothing behind the login (counter, roles,
navigation) is reachable. The generator does not read the defect catalog,
`docs/seeded_defects.md`, `experiments/defects` or `reports/defects`
(tests/unit/product-gen.test.ts, tests/unit/product-gen-reads.test.ts).
