# Provenance addenda

Notes on changes made AFTER a recorded experiment to files that its provenance names. The original records (`reports/**`, `data/**`, `experiments/generated*`) are not edited; each addendum says what changed and why the recorded results still hold.

## 2026-11-08 – demo-site start URL placeholder (task T-004-paths)

- **What changed.** The RQ2 inputs below no longer contain the machine path `file:///D:/NCKH_TestWeb/web-test-agent/demo-site`:
  - `src/mutations/suite-builder.ts`;
  - `experiments/mutations/mutation-suite.json`;
  - `experiments/scenarios/login.json`;
  - `experiments/scenarios/mutation.json`.
  They now use the repository's existing placeholder `{{DEMO_SITE}}`, which `src/experiment/scenario-loader.ts` resolves with `src/experiment/project-paths.ts`.
  - `suite-builder.ts` still builds every scenario with a real file URL (`DEMO_SITE_URL`), because the schema rejects the placeholder. It writes the placeholder only when rendering the suite file.
  - `reports/mutations/PROVENANCE.md` lists `suite-builder.ts` and `mutation-suite.json` as inputs of the recorded RQ2 runs (2026-10-29). That file is not edited; this addendum records the change.
- **Why the recorded RQ2 results still hold.**
  - On the original checkout (`D:\NCKH_TestWeb`), `{{DEMO_SITE}}` resolves to exactly the old literal. Every JSON file is deep-equal to its previous version once the placeholder is resolved (`tools/orchestrator/smoke/check-t004.js`). The mutation runner therefore loads the same start URLs as before.
  - Only the start-URL text changed: 33 lines (25 + 3 + 5), each differing from the old line by that literal alone (line-by-line check), with no other key or value changed.
- **Verification (2026-11-08).**
  - `npm run mutations:build` on `task/T-004-paths` regenerated `experiments/mutations/mutation-suite.json` **byte-identical** to the committed blob: 56 451 bytes, SHA-256 `cce661f7f217a7de…`.
  - `npx tsc --noEmit`: 0 errors.
  - jest `tests/unit/mutation-catalog.test.ts`, `tests/unit/project-paths.test.ts`, `tests/unit/scenario-loader-rq3.test.ts`, `tests/e2e/mutation-e2e.test.ts`: 21/21.
- **Not re-run:** the full RQ2 mutation matrix (`npm run mutations`). The equivalence above is shown on the inputs, not by repeating the experiment.
- **Delegation.** Made by the Antigravity agent (agy, gemini-3.8-flash-high) through `tools/orchestrator`. The verdict was PASS on attempt 1 (167 321 tokens), and Claude Code reviewed the diff independently.

## 2026-11-08 – RQ2 non-LLM re-run after the tooling merges

- 2026-11-08, main at `3914081` (code; only `CLAUDE.md` changed in `14dba12` during the run): `npm run mutations -- --config all --repeat 3 --no-llm` → baseline 0/23, grounding-only 14/23, full-agent 14/23, controls 2/2, 0 LLM calls (`reports/mutations/mutation-matrix-2026-11-08T02-09-24-352Z.*`).
- Compared per mutation × configuration × repeat (225 records: verdict, failureKind, healingStatus, healingStrategy) with the 2026-10-29T10-43 re-run: **0 differences**; full npm test on main 685/685.

## 2026-11-22 – RQ3 plan addendum v1.4 registered (hand-written baseline and RQ4)

- File: `docs/rq3-analysis-plan-v1.4-addendum.md`, copied byte for byte from the author's export (`Phụ lục kế hoạch v1.4 (nháp) baseline viết tay và RQ4.md`).
- SHA-256 (content with CRLF -> LF, as in plan section 8): `963ec9b6e1338693aa5ea90695d96caa94983b1d2f2354cd9a4d68b7d231214d`.
- Commit `d8ff9910d47ea129fd4b01b1dc1bb18168921087` on branch `docs/rq3-v1.4`, tag `rq3-plan-v1.4-registered`; date 2026-11-22.
- Registered before any hand-written baseline was run.
- The v1.3 plan and its 22 frozen rows are unchanged. `tools/check-frozen.js` now also reports the future freeze table `docs/rq3-baseline-freeze-v1.md` on a separate line (commit `cb8cdef`); until that file exists it prints `addendum rows: 0 (no freeze file yet)`.

- 2026-11-22 – merge into main: `tool/agy-bridge`, `tool/baseline-runner`, `docs/rq3-v1.4` (`--no-ff`), final merge commit `6ef72e2`, pre-merge tag `pre-merge-bridge-v1` (`10a00f7`). Main HEAD changed while the official generation was paused; frozen hashes unchanged (`effective rows: 22, mismatches: 0`); run records carry no git hash.
- 2026-11-24 – merge into main (approve-merge-main): `tool/autopilot` (`dfac222`, includes the prompt-003 hardening `a807401`) and `tool/node-check-mutant` (`955b5c6`), `--no-ff`; pre-merge tag `pre-merge-autopilot-v1` (`dfded58`), bundle `D:\backups\NCKH_TestWeb-before-autopilot-merge.bundle`. Frozen hashes unchanged (22/0, addendum rows 0); nothing registered or started.
- 2026-11-24 – merge into main (approve-merge-main tool/autopilot): `tool/autopilot` guard levels `6bf01a8`, merge commit `7e131e6` (`--no-ff`); pre-merge tag `pre-merge-guard-v1` (`a96e3d8`), bundle `D:\backups\NCKH_TestWeb-before-guard-merge.bundle`. Frozen hashes unchanged (22/0, addendum rows 0).

- 2026-12-03 – merge into main (approve-merge-main tool/todomvc-app): `tool/todomvc-app` (tip `513293b`), merge commit `22523eb` (`--no-ff`); pre-merge tag `pre-merge-todomvc-app-v1` (`95cdba7`), bundle `D:\backups\NCKH_TestWeb-before-tool-todomvc-app.bundle`. No frozen file touched; `node tools/check-frozen.js` after the three merges: 22 rows, 0 mismatches.

- 2026-12-03 – merge into main (approve-merge-main tool/results-builder): `tool/results-builder` (tip `caaad5d`), merge commit `5eb0563` (`--no-ff`); pre-merge tag `pre-merge-results-builder-v1` (`22523eb`), bundle `D:\backups\NCKH_TestWeb-before-tool-results-builder.bundle`. No frozen file touched; `node tools/check-frozen.js` after the three merges: 22 rows, 0 mismatches.

- 2026-12-03 – merge into main (approve-merge-main tool/maintenance-timer): `tool/maintenance-timer` (tip `e771e08`), merge commit `c2e6366` (`--no-ff`); pre-merge tag `pre-merge-maintenance-timer-v1` (`5eb0563`), bundle `D:\backups\NCKH_TestWeb-before-tool-maintenance-timer.bundle`. No frozen file touched; `node tools/check-frozen.js` after the three merges: 22 rows, 0 mismatches.

- 2026-12-04 – merge into main (approve-merge-main tool/maintenance-timer-void): `tool/maintenance-timer-void` (tip `5f71021`), merge commit `42b5e0c` (`--no-ff`); pre-merge tag `pre-merge-maintenance-timer-void-v1` (`9013f8f`), bundle `D:\backups\NCKH_TestWeb-before-tool-maintenance-timer-void.bundle`. No frozen file touched; `node tools/check-frozen.js` after the two merges: 22 rows, 0 mismatches, addendum rows 0.

- 2026-12-04 – merge into main (approve-merge-main tool/self-review): `tool/self-review` (tip `33145b7`), merge commit `df3ea43` (`--no-ff`); pre-merge tag `pre-merge-self-review-v1` (`42b5e0c`), bundle `D:\backups\NCKH_TestWeb-before-tool-self-review.bundle`. No frozen file touched; `node tools/check-frozen.js` after the two merges: 22 rows, 0 mismatches, addendum rows 0.

- 2026-12-04 – merge into main (approve-merge-main tool/spec-fixes): `tool/spec-fixes` (tip `245f7c9`), merge commit `c718d14` (`--no-ff`); pre-merge tag `pre-merge-spec-fixes-v1` (`63b2257`), bundle `D:\backups\NCKH_TestWeb-before-spec-fixes.bundle`. Brings the draft TodoMVC spec set todomvc-v1 (NOT frozen; persistence replaced by routing; R2 T2-T8 fixed; clean-app check 23/23 outcomes PASS) and its non-frozen checker `tools/research/check-todomvc-specs.js`, cherry-picked from `tool/todomvc-specs` (f4897e7, 7645f6d), plus the FINAL-STATUS RQ4 repairer line. No frozen file touched; `node tools/check-frozen.js` after the merge: 22 rows, 0 mismatches, addendum rows 0.

- 2026-12-08 – merge into main (approve-merge-main tool/todomvc-freeze-tools): `tool/todomvc-freeze-tools` (tip `7a2f71c`), merge commit `111533c` (`--no-ff`); pre-merge tag `pre-merge-todomvc-freeze-tools-v1` (`f742256`), bundle `D:\backups\NCKH_TestWeb-before-todomvc-freeze-tools.bundle`. Brings the third revision of the draft TodoMVC spec set todomvc-v1 (NOT frozen; clean-app check 23/23 outcomes PASS, 67/67 checks) and the freeze tools `tools/todomvc-freeze/` (10/10 tests). No freeze was made: `docs/rq1-todomvc-freeze-v1.md` does not exist and no tag `rq1-todomvc-freeze-v1` was created. No frozen file touched; `node tools/check-frozen.js` after the merge: 22 rows, 0 mismatches, addendum rows 0.

- 2026-12-08 – two FAKE generation records moved out of `data/` (author-permitted move, nothing deleted): during the exploratory Phase 0 path check on branch `tool/exploratory-sites`, a driver outside the repository (`exploratory-sites-20261208/fake-run.ts`, git-excluded) called `executeRun` in generate mode with a FAKE LLM client returning a canned answer; the frozen generator wrote its durable record to the default `<cwd>/data/generation-runs/` because `src/server/runner.ts` passes no `runsDir`. The two files `2026-12-08T02-56-09.172Z_rq1-slice1-v1.4_dashboard.json` (SHA-256 `2ed011cafab5ecdfc1304b224490cd55498ca00164702ab2f600aa68e94d058e`) and `2026-12-08T02-56-12.989Z_rq1-slice1-v1.4_dashboard.json` (SHA-256 `21ceca1a33637e4cb93bb600d4f90f4efc9e21b1021bb37009d2781301afbe49`) carry `requestedModel` and `servedModelVersion` `FAKE-no-model`; **they are not research data and no model produced them**. They were moved to `exploratory-sites-20261208/fake-records/` (hash equal before and after). The other 15 files of `data/generation-runs/` were checked: 9 untracked files match `D:\backups\NCKH-untracked-20261203\MANIFEST.json` (path, size, SHA-256), the 6 tracked files are unchanged against git. No model or API call was made.

- 2026-12-22 – author's decision (chat): the project no longer waits for the advisor's opinion. The generator model change (addendum v1.5) and the reduced RQ4 are the author's own decisions; no advisor review of them is on record, and the report must not claim one.

- 2026-12-22 – RQ3 matrices of the Claude scenarios (`reports/defects-v1.5-claude/`): a first sequential start was stopped by the author's request after 378 of 7254 runs, before any result file was written, to run the two spec sets at the same time (CPU load was about 2%). This departs from the quiet-machine rule of `tools/research/run-phase1.js`. Check: the clean-page verdicts of the matrices are compared with the separate clean run of the same scenarios, and flaky cells are reported.

- 2026-12-23 – secondary RQ3 matrices (plan §10, `full-agent --no-llm --repeat 2`): the first start (2026-12-22 22:57) was cut at 00:16 when the computer went to sleep, after 1754 of 4836 (detailed) and 1964 of 4420 (vague) runs; `npm run defects` writes its result only at the end, so no result file exists. The verdict lines in the console logs were not analysed. All runs are done again with `web-test-agent/scripts/rq3-matrix-resumable.ts`, which calls the same functions with the same settings and saves each (repeat, scenario) unit as it ends; 4 worker processes run at the same time (2 per spec set). A unit during which the computer slept is discarded and run again, whatever its verdicts. Checked before the run on 3 scenarios and 2 defects: same records and metrics as the original command, and as an interrupted then resumed run. After the run, the console verdicts of the cut run are compared with the new ones as a stability check only.

- 2026-12-23 – secondary RQ3 matrices finished (detailed 4836 runs, vague 4420 runs, 0 flaky cells, no unit discarded for sleep). Stability check against the cut run: 1754 of 1754 and 1964 of 1964 console verdicts are the same.

- 2026-12-23 – hand-written baseline, way of delivery (no baseline exists yet): the writer receives only `baseline-kit/goi-nguoi-viet.zip`, built by `tools/baseline-runner/make-writer-pack.js`, not the repository, which holds the fault and mutation lists. Same ten field-stripped specs, same page bytes, same module format, time limits and helpers (source text of `run-baseline.js`) as addendum v1.4; the suite is still checked, frozen and run by `run-baseline.js`. Now written out for the writer: no AI assistance (addendum v1.4 already excludes LLMs) and no Playwright codegen or Inspector. Known difference: the pack serves the page over http on 127.0.0.1, the official runner opens it as a file; three trial tests (not part of any baseline, deleted) gave the same verdicts in both, 9 of 9 runs.

- 2026-12-23 – comparison suite: no writer outside the team was found. The author chose the ten modules they wrote and then had edited by an AI assistant (addendum v1.9, commit `21b1080`, registered before any run on defects or mutations). Which assistant, and which files it read, is not on record. Clean app check 30 of 30 runs passed; frozen in `docs/rq3-baseline-freeze-v1.md`, tag `rq3-baseline-freeze-v1`. The independent baseline of plan v1.3 section 5 still does not exist.
