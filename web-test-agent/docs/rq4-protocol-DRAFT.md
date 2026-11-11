# RQ4 measurement protocol – DRAFT for discussion with the advisor

> **DRAFT. NOT pre-registered.** Written 2026-11-11 by Claude Code for the author, to be discussed with the advisor.
> Nothing here is binding until it is frozen in a pre-registration document, as was done for RQ3 (`docs/rq3-analysis-plan.md`).
> Every number below already exists in the repository, with its file named. No new result is claimed.

## 1. Research question

**RQ4:** Does the agent reduce maintenance effort, i.e. the time spent and the number of manual interventions needed to keep tests working?

## 2. Definitions (proposed)

- **Maintenance event.** A UI/DOM change that breaks at least one test step of a suite that passed before the change. The unit is one *(mutation, test)* pair. In the existing data, this is one of the 23 breaking mutations of `experiments/mutations/mutation-suite.json`; the 2 controls are not maintenance events.
- **Manual intervention.** Any human edit needed to make a broken test pass again on the mutated page:
  - edit a locator;
  - edit a step;
  - edit an assertion;
  - re-record a step.
  The count is per maintenance event: 0 = the test passed without a human, ≥ 1 = the number of distinct edits.
- **Unsafe repair.** A test that passes or "heals" by acting on the wrong element. It counts as a failure, not a saving. The existing reports count it as "unsafe heals".
- **Repair time.** The wall-clock time from "the repairer is shown the failing test and the report" to "the test passes again on the mutated page and still passes on the original page". Measured with a stopwatch log, in seconds. Reading time is included; waiting for runs is recorded separately.
- **Residual manual interventions (agent arm).** The maintenance events the agent does not recover, which still need a human.

## 3. Two arms on the same mutation set

| Arm | What it is | How a break is handled |
|---|---|---|
| **H: hand-written Playwright suite** | The same scenarios as fixed locators, without grounding or healing. The existing `baseline` configuration is the closest proxy in the repo. A real hand-written `.spec.ts` suite does not exist yet. | Every break needs a human. |
| **A: agent** | The same scenarios run through grounding and self-healing (`grounding-only` / `full-agent`, with or without the LLM fallback). | Breaks it recovers need 0 interventions; the rest are residual and go to a human. |

Both arms use the same 25 mutations (23 breaking + 2 controls) on the same demo page.

## 4. What can be measured automatically from existing data

Intervention **counts** follow directly from the recovery counts. Time does not (§5).

| Source (in `web-test-agent/`) | Arm | LLM | Recovered / 23 | Residual interventions (lower bound) | Unsafe heals | Repeats |
|---|---|---|---|---|---|---|
| `reports/mutations/mutation-matrix-2026-10-29T10-43-22-631Z.md` | baseline (proxy for H) | no | 0/23 | 23 | 0 | 3 |
| same file | grounding-only | no | 14/23 | 9 | 0 | 3 |
| same file | full-agent | no | 14/23 | 9 | 0 | 3 |
| `reports/mutations/mutation-matrix-2026-11-08T02-09-24-352Z.md` (re-run on main) | baseline / grounding-only / full-agent | no | 0 / 14 / 14 | 23 / 9 / 9 | 0 | 3 |
| `reports/mutations/mutation-matrix-2026-10-29T07-20-04-866Z.md` | grounding-only / full-agent | gemini-3.6-flash | 20/23 / 20/23 | 3 / 3 | 0 | **1 (N=1)** |

- The 2026-11-08 re-run is identical, record for record, to the 2026-10-29 baseline. That is 225 records with 0 differences (`docs/PROVENANCE-ADDENDA.md`).
- **The three residual cases with the LLM** are `inputs_reordered`, `nav_links_reordered` and `decoy_takes_old_id`. All are `wrong_element` breakages, which no configuration recovers (`reports/mutations/PROVENANCE-rerun.md`).
- **Sensitivity.** The full-agent no-LLM sweep is in `reports/sensitivity/SENSITIVITY.md`. Recovery ranges from 12 to 14 out of 23, and some settings produce one unsafe heal. The grounding-only sweep is in `reports/sensitivity-grounding/SENSITIVITY-GROUNDING.md`.
- **"Lower bound" means one intervention per residual event.** A real repair may need more than one edit; §5 measures that.

Read as a hypothesis, not a result: on this suite the agent removes 14 of 23 interventions without an LLM (14 of 23 events need no human). With the LLM it removes 20 of 23, in one run only.

## 5. What needs a human repair study (stopwatch)

The data cannot say how long a human needs, nor whether a residual case is faster to fix with the agent's report than without it. Proposed design:

- **Material.**
  - For arm H: the 23 breaking mutations, each as a failing test plus the v1 failure output.
  - For arm A: only the residual events, each with the agent's report v2 (healing candidates, screenshots, reason).
- **Who repairs.** At least 3 repairers, ideally students who did not write the suite or the mutations, never the author. Each repairs events from both arms in a counterbalanced order (half start with H, half with A), so learning effects cancel out.
- **Sample.** All 23 events in arm H, and all residual events in arm A (9 without LLM; 3 with LLM, if the LLM arm is kept).
  - With 3 repairers that is about 3 × (23 + 9) = 96 repairs, around 1.5–2.5 hours each repairer at about 3–5 minutes per repair *(estimate, to be checked in a 2-event pilot)*.
- **Recording.** Per repair:
  - start/stop timestamps;
  - number of edits (from the diff);
  - success on the mutated page;
  - success on the original page (no regression);
  - which element was used.
  A small logging script is enough (no new dependency).
- **Blinding limits.** Repairers cannot be blind to the arm: an agent report looks different. The person timing must not be the author. The scoring of "repair correct" should be automatic (tests pass on both pages).
- **Outcome measures.**
  - Interventions per event (H vs A).
  - Total repair minutes per suite: H = sum over 23 events; A = sum over residual events plus the agent's run time.
  - Unsafe repairs in each arm.

## 6. Threats to validity

- **Single page.** One demo page and 25 mutations designed by the author: high risk of bias and low generality. A second application and externally designed mutations would reduce this.
- **No real hand-written suite yet.** `baseline` is a proxy for arm H (stored locators, no healing), not a hand-written Playwright suite.
- **LLM arm, N=1.** The served model may differ from the requested one, and 503/429 rates were observed earlier. Any LLM claim needs ≥ 3 repeats with the served model recorded.
- **Counts vs effort.** Counting interventions treats a one-character locator edit like a step rewrite; repair time is needed to weigh them.
- **Learning and fatigue** in the human study; mitigated by counterbalancing and breaks, not removed.
- **Ceiling of the scenario set.** The `wrong_element` cases are never recovered. RQ4 must report them as a limit, not hide them.

## 7. Pre-registration plan (before any human study)

1. The advisor and the author settle §2–§5: definitions, arms, sample, outcome measures and analysis (descriptive; paired comparison per event if repairers do both arms).
2. Freeze the plan in `docs/rq4-analysis-plan.md`, with SHA-256 hashes of the mutation suite, the hand-written suite (once it exists) and the logging script, as in `docs/rq3-analysis-plan.md` §8.
3. Run a 2-event pilot. It may change only timing logistics, recorded as an amendment, not the measures.
4. Run the study. Report every repair, including failed and unsafe ones.

## 8. Open questions for the advisor

1. Is `baseline` acceptable as arm H, or must a real hand-written Playwright suite be written, and by whom (blind to the mutations)?
2. Is the intervention **count** from existing data enough for RQ4, or is the stopwatch repair study required?
3. Who can serve as repairers, and how many? Is 3 enough?
4. Should the LLM arm be part of RQ4, given N=1 so far and the need for a paid key?
5. Should RQ4 wait for a second application (e.g. a shop app), or be stated as limited to the demo page?
6. How should the agent's own run time count against the saved human time?
