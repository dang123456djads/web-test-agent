# RQ2: sensitivity of the grounding constants, GROUNDING-ONLY configuration (no LLM)

This is a companion to `reports/sensitivity/SENSITIVITY.md`, which ran the same one-factor-at-a-time sweep for **full-agent**. That folder is not modified; its numbers are quoted below only for comparison.

## Protocol (identical to SENSITIVITY.md except the configuration)

- **Mutation suite:** `experiments/mutations/mutation-suite.json`, 25 mutations (23 breaking + 2 controls), one demo page.
- **Every run:**
  ```
  npm run mutations -- --config grounding-only --repeat 1 --no-llm --output reports/sensitivity-grounding/<setting> <one flag>
  ```
  - `DB_PATH` is a fresh temporary file per run; `data/*.db` is not touched.
  - Run on 2026-11-11 from main at `f9f962d` (no `src/` change since `tooling-merge-v1`).
- **Factors and values:** the same as SENSITIVITY.md.
  - threshold 0.65 / 0.70 / **0.75** / 0.80 / 0.85;
  - ambiguity gap 0.05 / 0.10 / **0.15** / 0.20 / 0.25;
  - match weight 0.50 / 0.60 / **0.70** / 0.80 / 0.90 (stability = 1 − match).
  - **Bold** = default. One default run serves all three factors.
- **Runs:** 13 × 25 = 325 scenario runs, 238–241 s per setting, all with exit 0 and 0 LLM calls.
- **Reference check:** the default run is identical, mutation by mutation (0 differences), to the earlier grounding-only default in `reports/sensitivity/grounding-only--default-a` (2026-11-04).

Not swept here: the two uniqueness bonuses. SENSITIVITY.md already has `grounding-only--unique-bonus-grounding-0.00` / `-0.10`, and the healing bonus cannot act in grounding-only.

## Results (grounding-only), with full-agent from SENSITIVITY.md for comparison

Flips are per mutation, relative to the grounding-only default (14/23, 0 unsafe heals). Controls were 2/2 in every run.

### Confidence threshold

| Value | Recovered / 23 | Unsafe heals | Flips vs default | full-agent (SENSITIVITY.md) |
|---|---|---|---|---|
| 0.65 | 14 | 0 | none | 14, **1 unsafe** |
| 0.70 | 14 | 0 | none | 14, 0 |
| **0.75** | 14 | 0 | – | 14, 0 |
| 0.80 | 14 | 0 | none | 14, 0 |
| 0.85 | **13** | 0 | `increment_id_renamed`: recovered → failed | 14, 0 |

At 0.85 the grounding fallback finds no candidate for "Nút tăng counter (+)" (`grounding_complete success:false`). Since it is recovered at 0.80, the candidate's score lies in [0.80, 0.85). The exact value is not in the log at this level.

### Ambiguity gap

| Value | Recovered / 23 | Unsafe heals | Flips vs default | full-agent (SENSITIVITY.md) |
|---|---|---|---|---|
| 0.05 | 14 | 0 | none | 14, 0 |
| 0.10 | 14 | 0 | none | 14, 0 |
| **0.15** | 14 | 0 | – | 14, 0 |
| 0.20 | 14 | 0 | none | **13**, 0 |
| 0.25 | 14 | 0 | none | **12**, 0 |

### Match weight

| Value | Recovered / 23 | Unsafe heals | Flips vs default | full-agent (SENSITIVITY.md) |
|---|---|---|---|---|
| 0.50 | 14 | 0 | none | **13, 1 unsafe** |
| 0.60 | 14 | 0 | none | 14, 0 |
| **0.70** | 14 | 0 | – | 14, 0 |
| 0.80 | 14 | 0 | none | 14, 0 |
| 0.90 | 14 | 0 | none | 14, 0 |

## Reading

- **Grounding-only is flat across all 12 non-default settings except one.** It keeps 14/23 everywhere except threshold 0.85 (13/23), and it has **no unsafe heal in any setting**.
- **The full-agent sensitivity comes from the healing path.** In full-agent:
  - the larger ambiguity gaps lose 1–2 cases;
  - threshold 0.65 and match weight 0.50 each produce one unsafe heal (`#email` → `#login-btn`).
  None of this appears in grounding-only.
- **The one grounding-only flip is at the strictest threshold.** It is a recovery lost, not a wrong element chosen.
- **The defaults (0.75 / 0.15 / 0.70) sit inside the flat region for both configurations.** For grounding-only the margin is: threshold up to 0.80, gap 0.05–0.25, and match weight 0.50–0.90.

## Limits

- One factor at a time, one repeat. Earlier runs showed the no-LLM path deterministic (identical default runs, and identical 3-repeat matrices). Interactions between factors were not tested.
- One demo page and 25 author-designed mutations, the same limits as SENSITIVITY.md.
- No LLM: with the fallback enabled, rejected cases would go to Gemini instead of failing.

## Files

Each folder holds one `mutation-matrix-2026-11-11T*.json` / `.md` pair. The header of each records the constants in effect.

`default-a`, `threshold-0.65`, `threshold-0.70`, `threshold-0.80`, `threshold-0.85`, `ambiguity-gap-0.05`, `ambiguity-gap-0.10`, `ambiguity-gap-0.20`, `ambiguity-gap-0.25`, `match-weight-0.50`, `match-weight-0.60`, `match-weight-0.80`, `match-weight-0.90`.
