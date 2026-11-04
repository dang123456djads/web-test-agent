# Test specifications for RQ3

One JSON file per feature of a target site, under `experiments/specs/<site>/`. A spec is
the shared input of every generation run for RQ3, so that differences between runs come
from the agent and not from how the requirement was worded.

## Rules

1. **Frozen before generation.** A spec version is fixed before any generation run uses
   it. After a generation or defect result has been seen, a spec of that version must not
   be edited, not even to fix wording.
2. **Changes need a new version.** Any change creates a new `specVersion` (for example
   `demo-site-v2`), with the reason recorded below. Old versions stay as they were, so
   every result can name the exact spec it was generated from (the driver also records a
   hash of each spec file).
3. **Written from the clean build only.** Requirements, test data and expected outcomes
   describe what a user sees on the site without any seeded defect. They are written
   without looking at the defect catalog and never name a defect.
4. **No selectors in what the generator sees.** `requirement`, `testData` and
   `expectedOutcomes` use the words a tester would use. Selectors appear only in the
   `verification` block, which `scripts/check-specs.ts` uses to check the expected
   outcomes against the clean build; it is never sent to the generator.
5. **Expected text is copied, not invented.** Every quoted message in `expectedOutcomes`
   was observed on the clean build.

## Fields

| Field | Sent to the generator | Meaning |
|---|---|---|
| `specVersion` | no | Version of the spec set, the same in every file of a set |
| `id` | no | Feature id, also the folder name of its generated scenarios |
| `feature` | no | Human-readable name |
| `startUrl` | as the target URL | `{{DEMO_SITE}}` resolves to this checkout's demo-site folder |
| `requirement` | yes | Natural-language requirement (Vietnamese) |
| `testData` | yes | Data the generator may use for positive cases |
| `expectedOutcomes` | yes, joined with new lines | What the user observes after each action |
| `notes` | no | Observations and deliberate omissions |
| `verification` | no | Clean-build checks for `scripts/check-specs.ts` |

## Versions

| specVersion | Date | Reason |
|---|---|---|
| demo-site-v1 | 2026-11-04 | First version: login, logout, counter, role selection, navigation; checked against the clean build (see CHECK.md) |
| demo-site-vague-v1 | 2026-11-04 | Separate set (folder `demo-site-vague/`), not a change of demo-site-v1: the same five features as one generic sentence each, testData only, `expectedOutcomes: ""`. Measures the generator without detailed outcomes; checked only for testData (the account logs in) |

A spec file of a minimal set may leave out `feature`, `startUrl` and `verification`; the
start page then defaults to `{{DEMO_SITE}}/index.html`. `npm run rq3:generate -- --spec-set
detailed|vague|both` chooses the set (default `detailed`). See PROVENANCE.md for who wrote
each set and what the author had seen.
