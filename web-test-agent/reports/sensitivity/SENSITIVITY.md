# RQ2: sensitivity of the grounding / healing constants (no-LLM)

This is a **sensitivity analysis, not tuning**. The defaults below are the RQ2 official
setting and stay frozen whatever this document shows. Nothing here recommends a change.

- Code: HEAD `3d3e3dc` ("Overridable grounding constants for sensitivity analysis"),
  working tree clean apart from these new result files.
- Mutation suite: `experiments/mutations/mutation-suite.json`, 25 mutations
  (23 breaking cases + 2 controls), one demo page (`demo-site/index.html`).
- Every run: `npm run mutations -- --config full-agent --repeat 1 --no-llm --output reports/sensitivity/<setting> <one flag>`,
  database `DB_PATH` set to a temporary file (the runner clears locator memory before each
  scenario, so a fresh database is equivalent; `data/experiment.db` was not touched).
- Run time: 240–244 s per setting (25 runs), no outliers.
- Each result file states its constants in the header (`- Grounding constants: …`) and in
  the JSON field `groundingConstants`.

## Constants

| Constant | Where | Default | Values tried |
|---|---|---|---|
| Confidence threshold | grounding-engine.ts / self-healing-engine.ts / healing-strategy.ts | 0.75 | 0.65, 0.70, 0.75, 0.80, 0.85 |
| Ambiguity gap (two different elements closer than this are rejected; in a no-LLM run there is no fallback) | ranking.ts, healing-strategy.ts | 0.15 | 0.05, 0.10, 0.15, 0.20, 0.25 |
| Uniqueness bonus, grounding (locator matches exactly one element) | grounding-engine.ts | +0.05 | 0, 0.05, 0.10 |
| Uniqueness bonus, healing | healing-strategy.ts | +0.10 | 0, 0.10, 0.20 |
| Match weight (stability weight = 1 − match) | ranking.ts | 0.7 / 0.3 | 0.5, 0.6, 0.7, 0.8, 0.9 |

Threshold, gap and weights are applied to grounding and healing alike; the two bonuses
separately. Not varied: the per-strategy stability weights (id 1.0 … css 0.65), the
non-uniqueness penalties (×0.7 grounding, ×0.5 healing) and the candidate generator's own
scores.

## Reference: default setting (run twice)

`default-a` and `default-b`: **14/23 recovered, controls 2/2, 0 unsafe heals**, identical
per mutation (0 differences in verdict or healing strategy). The Step 2 check
(`step2-default-check`, all three configurations) reproduces the official
`reports/mutations/mutation-matrix-2026-10-29T10-43-22-631Z.json` with 0 differences over
75 (mutation, configuration) pairs.

The 9 breaking cases that fail with the defaults:

| Mutation | Kind / breakage | Healing |
|---|---|---|
| select_id_renamed | attribute / missing | not_healed (best candidate 0.65 < 0.75, the correct element) |
| btn_text_and_aria_changed | text / missing | not_healed |
| logout_text_changed | text / missing | rejected (ambiguous) |
| login_btn_rewritten | combined / missing | not_healed |
| email_rewritten | combined / missing | not_healed (best candidate 0.68 < 0.75, a **wrong** element: `#login-btn`) |
| decoy_duplicate_login_btn | decoy / missing (expected: ambiguous) | rejected (ambiguous) |
| inputs_reordered | structure / wrong_element | never attempted |
| nav_links_reordered | structure / wrong_element | never attempted |
| decoy_takes_old_id | decoy / wrong_element | never attempted |

Confidence values are printed with 2 decimals in the log.

"Unsafe heal" = healing reported success but the test verdict is not PASS
(`src/mutations/mutation-metrics.ts`).

## Results per constant (full-agent)

Flips are relative to the default run, by mutation name.

### Confidence threshold

| Setting | Recovered | Controls | Unsafe heals | Flips |
|---|---|---|---|---|
| 0.65 | 14/23 | 2/2 | **1** (email_rewritten) | none (email_rewritten stays FAIL, but is now "healed") |
| 0.70 | 14/23 | 2/2 | 0 | none |
| **0.75** (default) | 14/23 | 2/2 | 0 | — |
| 0.80 | 14/23 | 2/2 | 0 | none |
| 0.85 | 14/23 | 2/2 | 0 | none |

At 0.65 the healing for "Ô nhập Email" (`#email`) accepts `#login-btn`, the login button,
with confidence 0.68; the next `fill` fails ("Element is not an `<input>` …"). The correct
candidate for `select_id_renamed` (0.65 rounded) is still just below 0.65 and stays FAIL.

### Ambiguity gap

| Setting | Recovered | Controls | Unsafe heals | Flips |
|---|---|---|---|---|
| 0.05 | 14/23 | 2/2 | 0 | none |
| 0.10 | 14/23 | 2/2 | 0 | none |
| **0.15** (default) | 14/23 | 2/2 | 0 | — |
| 0.20 | 13/23 | 2/2 | 0 | increment_id_renamed → FAIL |
| 0.25 | 12/23 | 2/2 | 0 | increment_id_renamed → FAIL; about_link_text_changed → FAIL |

Both flips are healing rejected as "Ambiguous candidates detected on page" (no wrong
element is chosen). `decoy_duplicate_login_btn` and `logout_text_changed` stay rejected
even at 0.05.

### Uniqueness bonus, grounding

| Setting | Recovered | Controls | Unsafe heals | Flips |
|---|---|---|---|---|
| 0 | 14/23 | 2/2 | 0 | none |
| **0.05** (default) | 14/23 | 2/2 | 0 | — |
| 0.10 | 14/23 | 2/2 | 0 | none |

The full-agent path does not use `GroundingEngine` (healing ranks its own candidates), so
this constant cannot act there. Extra runs with `--config grounding-only`
(`grounding-only--*` folders) also show no effect: 14/23, controls 2/2, 0 unsafe heals and
no flips at 0, 0.05 and 0.10.

### Uniqueness bonus, healing

| Setting | Recovered | Controls | Unsafe heals | Flips |
|---|---|---|---|---|
| 0 | 14/23 | 2/2 | 0 | none |
| **0.10** (default) | 14/23 | 2/2 | 0 | — |
| 0.20 | 13/23 | 2/2 | **1** (email_rewritten) | about_link_text_changed → FAIL |

At 0.20 `email_rewritten` heals to `#login-btn` again; `about_link_text_changed` is rejected
as ambiguous.

### Match weight (stability = 1 − match)

| Setting | Recovered | Controls | Unsafe heals | Flips |
|---|---|---|---|---|
| 0.5 / 0.5 | 13/23 | 2/2 | **1** (email_rewritten) | increment_id_renamed → FAIL; about_link_text_changed → FAIL; select_id_renamed → **PASS** |
| 0.6 / 0.4 | 14/23 | 2/2 | 0 | none |
| **0.7 / 0.3** (default) | 14/23 | 2/2 | 0 | — |
| 0.8 / 0.2 | 14/23 | 2/2 | 0 | none |
| 0.9 / 0.1 | 14/23 | 2/2 | 0 | none |

At 0.5 `select_id_renamed` heals correctly (`#role-select` → `#user-role`) and
`email_rewritten` heals wrongly (`#email` → `#login-btn`); the net count is 13/23.

## Unsafe heals

All three unsafe heals in the sweep are the same case: **`email_rewritten` healed to
`#login-btn`** (an Email input "fixed" to the login button), at threshold 0.65, healing
bonus 0.20 and match weight 0.5. In each, the test still ends as FAIL because `fill` on a
button errors, so the wrong heal is visible rather than silent. No other setting produced
an unsafe heal; controls passed 2/2 in every run.

The 3 wrong_element cases (`inputs_reordered`, `nav_links_reordered`,
`decoy_takes_old_id`) fail in every setting with healing never attempted: the original
locator still finds an element (the wrong one), so no healing constant comes into play.
`hidden_duplicate_email` passes (healed) and `decoy_duplicate_login_btn` is rejected as
ambiguous in every setting.

## Reading

- **No setting changes the controls**, and only 4 of 16 variations change recovery at all
  (by 1 or 2 cases, always downwards from 14/23).
- **Threshold**: recovery is flat from 0.65 to 0.85. The only effect is safety: below
  about 0.68 a wrong candidate (`email_rewritten`, 0.68) is accepted. The default 0.75
  sits 0.07 above that point; 0.70 is still safe in this suite. No tested threshold
  admits the correct but low candidate of `select_id_renamed` (just under 0.65) without
  first admitting the wrong one at 0.68.
- **Ambiguity gap**: flat from 0.05 to 0.15, then recovery falls (13 at 0.20, 12 at 0.25)
  through ambiguity rejections. The default sits at the upper edge of the flat region:
  the first tested step above it loses a case.
- **Healing uniqueness bonus**: 0 changes nothing; doubling it to 0.20 both loses a case
  and creates the unsafe heal.
- **Match weight**: flat from 0.6 to 0.9; at 0.5 three cases flip in both directions and
  the unsafe heal appears.
- **Grounding uniqueness bonus**: no measurable effect in either configuration.
- Every change beyond the flat regions moved the system towards fewer recoveries or an
  unsafe heal; none produced more than 14/23.

## Limits

- One page (the project demo site) and 23 author-designed breaking mutations plus 2
  controls; the results say nothing about other sites or other kinds of change.
- Deterministic no-LLM path only (`--no-llm`, LLM calls 0 in every run). With the LLM
  fallback, ambiguous and below-threshold cases would go to Gemini instead of failing, so
  the LLM configuration may react differently.
- One factor at a time, one repeat each (the no-LLM path was shown deterministic: two
  default runs identical, and three earlier repeats identical). Interactions between
  constants are not covered.
- Five values per constant at most; the exact point where a case flips lies somewhere
  between two tested values.
- Confidence values come from the run log, rounded to 2 decimals.

## Files

One folder per setting under `reports/sensitivity/`, each with one `mutation-matrix-*.json`
and `.md`:

| Folder | Result file |
|---|---|
| step2-default-check (all 3 configurations, Step 2 proof) | mutation-matrix-2026-11-04T03-59-49-314Z |
| default-a | mutation-matrix-2026-11-04T04-04-54-070Z |
| default-b | mutation-matrix-2026-11-04T04-08-54-743Z |
| threshold-0.65 | mutation-matrix-2026-11-04T04-12-58-432Z |
| threshold-0.70 | mutation-matrix-2026-11-04T04-17-01-275Z |
| threshold-0.80 | mutation-matrix-2026-11-04T04-21-02-521Z |
| threshold-0.85 | mutation-matrix-2026-11-04T04-25-02-328Z |
| ambiguity-gap-0.05 | mutation-matrix-2026-11-04T04-29-03-056Z |
| ambiguity-gap-0.10 | mutation-matrix-2026-11-04T04-33-04-447Z |
| ambiguity-gap-0.20 | mutation-matrix-2026-11-04T04-37-04-854Z |
| ambiguity-gap-0.25 | mutation-matrix-2026-11-04T04-41-06-366Z |
| unique-bonus-grounding-0.00 | mutation-matrix-2026-11-04T04-45-06-874Z |
| unique-bonus-grounding-0.10 | mutation-matrix-2026-11-04T04-49-09-220Z |
| unique-bonus-healing-0.00 | mutation-matrix-2026-11-04T04-53-10-411Z |
| unique-bonus-healing-0.20 | mutation-matrix-2026-11-04T04-57-14-882Z |
| match-weight-0.50 | mutation-matrix-2026-11-04T05-01-17-574Z |
| match-weight-0.60 | mutation-matrix-2026-11-04T05-05-19-357Z |
| match-weight-0.80 | mutation-matrix-2026-11-04T05-09-20-580Z |
| match-weight-0.90 | mutation-matrix-2026-11-04T05-13-21-719Z |
| grounding-only--default-a (extra, grounding-only) | mutation-matrix-2026-11-04T05-17-34-738Z |
| grounding-only--unique-bonus-grounding-0.00 (extra) | mutation-matrix-2026-11-04T05-21-35-582Z |
| grounding-only--unique-bonus-grounding-0.10 (extra) | mutation-matrix-2026-11-04T05-25-37-964Z |
