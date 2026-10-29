# Re-run from committed code

This re-run addresses an open issue in [PROVENANCE.md](PROVENANCE.md): the two official non-LLM pilot
runs (03-44 baseline, 04-01 heuristic-only) were made from uncommitted code and cannot be re-created
byte-for-byte from any commit. This run was produced from committed code with a clean tracked tree,
so its code provenance is exact.

- Files: `mutation-matrix-2026-10-29T10-43-22-631Z.json` and `mutation-matrix-2026-10-29T10-43-22-631Z.md`
- generatedAt: `2026-10-29T10:43:22.631Z` (run started 10:08:21Z)
- Code: HEAD `6bd3ad3ef8d084106c2a816352af26f1c2bd569d`. `git status --short` showed no modified tracked files before the run.
- Command: `npm run mutations -- --config all --repeat 3 --no-llm`
- Configurations: `baseline`, `grounding-only`, `full-agent`, all in one invocation
- Repeats: 3. That is 25 mutations × 3 configurations × 3 = 225 runs.
- LLM: disabled. The CLI printed `LLM fallback   : disabled`, and the JSON has `llmModel: null`. Every
  configuration reports 0 LLM calls. With `--no-llm` the runner builds no `LLMClient` at all.

## Results

| Configuration | Repeat 1 | Repeat 2 | Repeat 3 | Average | Matrix (stable across repeats) | Controls | Unsafe heals | Flaky |
|---|---|---|---|---|---|---|---|---|
| baseline | 0/23 | 0/23 | 0/23 | 0.00/23 | 0/23 (0.0%) | 2/2 | 0 | 0 |
| grounding-only | 14/23 | 14/23 | 14/23 | 14.00/23 | 14/23 (60.9%) | 2/2 | 0 | 0 |
| full-agent | 14/23 | 14/23 | 14/23 | 14.00/23 | 14/23 (60.9%) | 2/2 | 0 | 0 |

## Comparison with the pilot

| Configuration | Pilot run | Pilot repeats | Pilot | Re-run (3 repeats) | Per-mutation differences |
|---|---|---|---|---|---|
| baseline | `03-44-44-812Z` | 1 | 0/23, controls 2/2, unsafe 0, flaky 0 | 0/23, controls 2/2, unsafe 0, flaky 0 | 0 of 25 |
| grounding-only | `04-01-58-110Z` | 2 | 14/23, controls 2/2, unsafe 0, flaky 0 | 14/23, controls 2/2, unsafe 0, flaky 0 | 0 of 25 |
| full-agent | `04-01-58-110Z` | 2 | 14/23, controls 2/2, unsafe 0, flaky 0 | 14/23, controls 2/2, unsafe 0, flaky 0 | 0 of 25 |

The comparison was made at two levels:

- **Per-mutation outcome and healing strategies:** same for all 25 mutations in every configuration.
- **Per-run signature** (verdict, failure kind, healing attempted, healing status, healing strategy):
  the set of signatures for each (configuration, mutation) pair is identical to the pilot's for all 75 pairs.

Durations were not compared. The pilot values are therefore reproduced from committed code.

Per-mutation outcome, the same in the pilot and the re-run:

- **baseline:** all 23 breaking mutations fail, and both controls pass.
- **grounding-only and full-agent:** 14 mutations recover:
  - btn_id_renamed, email_id_renamed, password_name_changed, btn_class_renamed
  - logout_testid_removed, increment_id_renamed, email_type_changed, btn_text_changed
  - about_link_text_changed, email_placeholder_changed, aria_label_changed, btn_wrapped
  - btn_tag_changed, hidden_duplicate_email
- **grounding-only and full-agent:** 9 mutations fail:
  - select_id_renamed, btn_text_and_aria_changed, logout_text_changed
  - inputs_reordered, nav_links_reordered
  - decoy_duplicate_login_btn, decoy_takes_old_id
  - login_btn_rewritten, email_rewritten

  Six of these nine are the cases that the LLM run (`07-20-04-866Z`) recovers. The remaining three
  (inputs_reordered, nav_links_reordered, decoy_takes_old_id) are `wrong_element` breakages, which
  no configuration recovers.

The LLM run `07-20-04-866Z` (20/23) is **not** covered by this re-run. Its provenance is described in
PROVENANCE.md.
