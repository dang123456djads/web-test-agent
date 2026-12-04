# RQ4 measurement protocol – DRAFT

> **DRAFT, not registered; consistent with addendum v1.4 as of 2026-12-04.**
> First written 2026-11-11 by Claude Code for the author. Revised 2026-12-04 (second review, task R3) to follow `docs/rq3-analysis-plan-v1.4-addendum.md` (addendum v1.4), which is the registered design for RQ4.
> Where this draft and the addendum differ, the addendum wins. This file is a working aid, not a pre-registration; it is not copied to a registered location.
> Every number below already exists in the repository, with its file named. No new result is claimed.

## 1. Research question

**RQ4:** Does the agent reduce maintenance effort, i.e. the time spent and the number of manual interventions needed to keep tests working?

## 2. Definitions

- **Maintenance event.** One of the 23 breaking mutations of `experiments/mutations/mutation-suite.json`. The 2 controls are not maintenance events; they only confirm that the baseline still passes (addendum §4).
- **Manual intervention (count).** Addendum §4 defines it per arm:
  - **Agent:** the mutations the self-healing does not resolve. Today that is 3 with the LLM (N = 1) and 9 for heuristic healing. The number is updated once there are at least 3 repeats.
  - **Hand-written baseline:** the mutations that make at least one **valid** module fail in **all 3** repeats; there is no self-healing. Flaky cases are recorded separately.
- **Unsafe repair.** A test that passes or "heals" by acting on the wrong element. It counts as a failure, not a saving. The existing reports count it as "unsafe heals".
- **Maintenance time.** Addendum §4:
  - **Agent:** machine time of self-healing plus the manual repair time of the remaining mutations.
  - **Baseline:** the manual repair time per mutation, measured with a stopwatch (§5).

## 3. Two arms on the same mutation set

| Arm | What it is | How a break is handled |
|---|---|---|
| **H: hand-written Playwright baseline** | One CommonJS module per frozen spec (10 modules), written from the 10 frozen specs and the clean app only, frozen with its own hash table (`docs/rq3-baseline-freeze-v1.md`, tag `rq3-baseline-freeze-v1`) **before** any run on defects or mutations (addendum §2–§3). It does not exist yet. The `baseline` configuration of the mutation matrices (stored locators, no healing) is only a proxy until then. | Every break needs a human. |
| **A: agent** | The same specs run through grounding and self-healing (`grounding-only` / `full-agent`, with or without the LLM fallback). | Breaks it recovers need 0 interventions; the rest go to a human. |

Both arms use the same 25 mutations (23 breaking + 2 controls) on the same demo page.

## 4. What can be counted from existing data

Intervention **counts** for the agent follow directly from the recovery counts. Time does not (§5).

| Source (in `web-test-agent/`) | Arm | LLM | Recovered / 23 | Unresolved (lower bound) | Unsafe heals | Repeats |
|---|---|---|---|---|---|---|
| `reports/mutations/mutation-matrix-2026-10-29T10-43-22-631Z.md` | baseline configuration (proxy for H) | no | 0/23 | 23 | 0 | 3 |
| same file | grounding-only | no | 14/23 | 9 | 0 | 3 |
| same file | full-agent | no | 14/23 | 9 | 0 | 3 |
| `reports/mutations/mutation-matrix-2026-11-08T02-09-24-352Z.md` (re-run on main) | baseline / grounding-only / full-agent | no | 0 / 14 / 14 | 23 / 9 / 9 | 0 | 3 |
| `reports/mutations/mutation-matrix-2026-10-29T07-20-04-866Z.md` | grounding-only / full-agent | gemini-3.6-flash | 20/23 / 20/23 | 3 / 3 | 0 | **1 (N=1)** |

- **Re-run.** The 2026-11-08 re-run matches the 2026-10-29 run record for record: 225 records, 0 differences (`docs/PROVENANCE-ADDENDA.md`).
- **The three residual cases with the LLM** are `inputs_reordered`, `nav_links_reordered` and `decoy_takes_old_id`. All are `wrong_element` breakages (`reports/mutations/PROVENANCE-rerun.md`).
- **The ambiguous decoy.** One of the 9 heuristic failures, `decoy_duplicate_login_btn` (`expectation: ambiguous`), is a deliberate safe refusal (`healingStatus: rejected`), not a missed heal (second review R1).
- **Sensitivity.** The full-agent no-LLM sweep is in `reports/sensitivity/SENSITIVITY.md`; the grounding-only sweep is in `reports/sensitivity-grounding/SENSITIVITY-GROUNDING.md`.
- **Baseline counts.** The interventions for the hand-written baseline (arm H) need its frozen mutation matrix. They are "no data yet" until then.

## 5. Stopwatch protocol (arm H, addendum §4)

- **Repairer: one person, the author.** The author is also the baseline writer and the measurer.
  - Addendum v1.4 fixes a single repairer who is the baseline writer (§5, "Người sửa cũng là người viết").
  - Who the writer is was left open in the addendum (§6: proposal "Một bạn cùng khóa"; §5: "Nếu tác giả tự viết baseline ..."). The choice of the author as writer must be recorded with a date, as §6 requires, before the baseline is written.
  - An earlier version of this draft asked for "at least 3 repairers, never the author". That requirement is withdrawn: it was never registered, and the addendum fixes a single repairer.
- **Material.** Each of the breaking mutations that break the frozen baseline, applied **separately** to the frozen suite.
- **Order.** Randomised, with the seed written in the log.
  - `tools/baseline-runner/maintenance-timer.js init` writes a seeded permutation (mulberry32 + Fisher–Yates) once and never overwrites it.
  - `start` accepts only the mutation that is due.
- **Clock.** Runs from the moment the repairer sees the spec fail to the moment all 10 specs pass again on that mutated build (`start` / `stop`).
- **Restore between mutations.** After each repair the suite is restored to the frozen version. `start` refuses to run while any file of the suite differs from the snapshot taken at `init`, or while an extra file exists.
- **Log.** `baseline-kit/maintenance-log.csv` (header `mutation_id,order,start,stop,minutes,notes`), one row appended per `stop`. The addendum also asks for the files changed and the number of lines changed (§4). The timer has no columns for them yet, so they are written in `notes` until the author decides otherwise (see the review report).
- **Void rule.** A measurement found to be invalid (a wrong build, an interruption) is never deleted or edited.
  - `maintenance-timer.js --void <mutationId> --reason "text"` appends a row whose notes start with `VOID:`. That row cancels the latest earlier row of the same mutation, which becomes due again.
  - Voided rows stay in the file.
  - The void command is on the unmerged branch `tool/maintenance-timer-void`.
- **Agent arm.** The agent's maintenance time is the self-healing run time from the mutation matrix plus the manual repair time of its unresolved mutations, measured the same way.

### Known bias

Addendum v1.4 §5 names this bias itself: "Người sửa cũng là người viết nên sửa nhanh hơn thực tế; đây là thiên lệch có lợi cho baseline." The repairer is also the writer, so repairs are faster than they would be for someone else, which favours the baseline. The author also designed the mutations (addendum §5, "Tác giả biết danh sách lỗi"). Repair times are therefore a lower bound for arm H, and any saving attributed to the agent is conservative. This bias is reported next to every RQ4 number.

### Extra repairers (optional)

If more repairers ever become available, their times are reported as an **optional, separate** report, with its own plan and date. They never replace or average into the main RQ4 numbers, which remain the single-repairer measurement of addendum v1.4.

## 6. Threats to validity

- **Single page.** One demo page and 25 mutations designed by the author: high risk of bias and low generality.
- **One writer, one repairer, one measurer.** The same person writes the baseline, repairs it and times it (§5, Known bias). Blinding is "behavioural" only (addendum §5).
- **No hand-written suite yet.** Until the frozen baseline exists, `baseline` is a proxy for arm H (stored locators, no healing).
- **LLM arm, N=1.** The served model may differ from the requested one, and 503/429 rates were observed earlier. Any LLM claim needs at least 3 repeats with the served model recorded.
- **Counts vs effort.** Counting interventions treats a one-character locator edit like a step rewrite; repair time and the lines changed are needed to weigh them.
- **Learning and fatigue.** The repairer gets faster over the sequence. The random order spreads this effect but does not remove it.
- **Ceiling of the scenario set.** The `wrong_element` cases are never recovered. RQ4 must report them as a limit, not hide them.

## 7. Status

- The registered design is addendum v1.4. This draft adds no new rule.
- Before the first timed repair:
  - the hand-written baseline must be frozen (addendum §3, step 4);
  - its defect and mutation runs must be done once (step 5).
- Every repair is reported, including failed, unsafe and voided ones.

## 8. Open questions

1. Should the timer gain `files_changed` / `lines_changed` columns (addendum §4), or are they kept in `notes`?
2. How should the agent's own run time count against the saved human time? Addendum §4 adds them; the unit (machine seconds vs human minutes) still has to be stated.
3. Should RQ4 be stated as limited to the demo page? TodoMVC is used for RQ1 only, with no mutations (addendum §6).
