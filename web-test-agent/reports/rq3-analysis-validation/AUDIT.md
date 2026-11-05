# Validation of the RQ3 analysis on the pilot data

- Date: 2026-11-05 · analysis code: commit `d170f87` (`npm run rq3:analyze`)
- Inputs (read-only): `reports/defects/defect-matrix-2026-10-29T02-36-37-269Z.json` (configuration
  baseline, 1 repeat) and `experiments/generated` (12 accepted scenarios, flat layout)
- Command: `npm run rq3:analyze -- --matrix reports/defects/defect-matrix-2026-10-29T02-36-37-269Z.json --scenarios experiments/generated --out reports/rq3-analysis-validation`
- Outputs in this folder: `rq3-analysis-flat_generated.{json,md}`, `summary.md`
- This pilot is **not** an RQ3 run: a login-only requirement, prompt v1.2, one defect repeat. It
  is used only to check that the code applies the plan's rules correctly.

## Pilot results

| Metric | Value |
|---|---|
| DDR_union | 7/25 = 28.0% (same as the defect runner's stored `detectedDefects`) |
| DDR_per_generation | mean 28.0%, min 28.0%, max 28.0% (n = 3) |
| False-alarm rate | 3/12 = 25.0% (the 3 positive scenarios assert `#message` visible and fail on the clean build) |
| Valid-scenario rate | 9/12 = 75.0% |
| Accepted / generated | 12/12 |
| Kill kinds | step 9, assertion 27 |
| Miss labels (18 undetected) | M1 10 · M2 0 · M3 4 (all M3b) · M4 0 · M5 4 |

Generations: the flat folder has no spec / repeat structure; the 12 scenarios come from 3
generator calls (`call1`, `call2`, `call3` in `data/generation-runs`), 4 scenarios each, grouped by
their identical raw answer. Clean repeats present: 1 (the plan asks for 3).

## Label audit

Each label was checked by hand against the raw scenario files and the matrix records with a
separate script that does not use the analysis code. Facts used by every row: the 12 scenarios
only target `#email`, `#password`, `#login-btn`; categories: 3 positive, 6 negative_invalid_input,
3 negative_empty; the 3 positive scenarios FAIL on the clean build, the 9 negatives PASS; every
negative asserts only `element_visible #error-message`, every positive `element_visible #message`.

| # | Defect (feature, trigger) | Code label | Evidence produced by the code | Independent reading of the raw scenarios | Verdict |
|---|---|---|---|---|---|
| 1 | role_message_hidden (role, happy_path) | M1 | touching = 0, E = 0 | No step targets `#role-select` or "Chọn vai trò". | agree |
| 2 | counter_decrement_noop (counter, happy_path) | M1 | touching = 0, E = 0 | No step targets a counter button. | agree |
| 3 | logout_noop (logout, happy_path) | M1 | touching = 0, E = 0 | No step targets `#logout-btn`. | agree |
| 4 | settings_back_noop (navigation, multi_step) | M1 | touching = 0, E = 0 | No navigation step at all. | agree |
| 5 | valid_shows_error (login, happy_path) | M3 (M3b) | E = A = the 3 positives, clean 0/1 each, V = 0 | The only positive scenarios are false alarms on the clean build. | agree |
| 6 | no_hash_after_login (login, happy_path) | M3 (M3b) | same as #5 | Same: no valid positive scenario. | agree |
| 7 | wrong_error_text (login, negative_input) | M5 | V = 9 negatives, all survived; oracle `element_visible #error-message`, not weak | Under the defect the error box is visible with the wrong text; the oracle checks visibility, not text. Off-target oracle. | agree |
| 8 | empty_password_accepted (login, negative_input) | M5 | V = 9, all survived; oracle not weak | No scenario fills the email and leaves only the password empty (the 3 empty scenarios leave both empty). The oracle would catch it; the cause is **input-level coverage**. | rule applied correctly; **disagree with the meaning** of M5 here |
| 9 | enter_key_ignored (login, alternate_path) | M5 | E = 12 (A1: any category), V = 9 survived, oracle not weak | No scenario presses Enter (no `press` step). Cause: the alternate path is not exercised. | rule applied correctly; **disagree with the meaning** |
| 10 | password_prefix_match (login, specific_data) | M5 | E = 12, V = 9 survived, oracle not weak | Passwords used: `password123`, `wrongpassword`; never a strict prefix of the real one. Cause: the needed value is not used. | rule applied correctly; **disagree with the meaning** |

Labels the pilot cannot exercise: **M2** (no scenario has only `no_error`, a weak flag or low
confidence: all 12 are `high` with no flags) and **M4** (one repeat, so no flaky cell; no LLM
error; every scenario ran under every defect). **M3a** (all touching scenarios rejected) is not
exercised either, since all 12 generated scenarios were accepted. These are covered by the
fixtures in `tests/unit/rq3-analyze.test.ts`.

## Disagreements and ambiguities collected

1. **Trigger table incomplete (blocking).** The catalog has 5 triggers; the plan's table maps
   only `happy_path`, `negative_input`, `specific_data`. `alternate_path` (enter_key_ignored) and
   `multi_step` (counter_not_reset_on_logout, settings_back_noop, profile_link_dead) had no rule:
   the first run stopped with `Defect enter_key_ignored: feature "login" or trigger "alternate_path"
   is not in the plan's tables`. → plan v1.1 amendment A1.
2. **"Reported descriptively" is not computable.** The plan asks to report whether a scenario
   used the needed value for `specific_data`; the catalog stores no machine-readable value (only
   prose). The code does not compute it and says so in the evidence. → A2 (left to the hand audit).
3. **M5 also collects sub-feature coverage gaps.** Rows 8–10: M1 works at feature level, so a
   scenario that touches the feature but never uses the needed input / path / value lands in M5,
   although its oracle would have worked. Not a code error; a limitation of the rule. → A3
   (documented, rule unchanged).
4. **No assertions at all.** "Only no_error assertions" was read as also covering zero
   assertions (vacuously weak). → A4 (clarification).
5. **Incomplete generations and DDR_union.** Section 7 says a generation is analysed only when
   all specs are present; the code therefore leaves incomplete generations out of DDR_union too.
   → A5 (clarification).

No real RQ3 generation has been run: `data/generation-runs` holds only the 6 pilot records from
2026-10-22 and `experiments/generated-rq3` does not exist (listing in the task report).
