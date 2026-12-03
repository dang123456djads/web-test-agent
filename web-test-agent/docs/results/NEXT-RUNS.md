# NEXT-RUNS - pending experiments: exact command, calls, output, resume rule, approver

Written 2026-12-03. **None of these was executed** (no `approve-gemini-run` phrase was given in the session that wrote this file).
Commands run from `web-test-agent/` unless stated. "Approval" = the author's own chat message containing the phrase, plus a unit count; a mailbox file never counts.
Before every live step: `node tools/research/probe-gemini.js` (repo root) must say READY; never print or copy the key (`D:\secrets\.env` is copied for the run only and the copy deleted afterwards).

## (a) Generation resume - 28 v1.3 units (demo-site detailed + vague)

- State now (`--resume --dry-run`, nothing called): detailed 2/15 units done, 13 to do; vague 0/15 done, 15 to do; **total 28 units, 28 LLM calls, 84 HTTP requests worst case** (each call retried up to 2x on 429/503).
- Command (needs **KEY**):
  ```powershell
  npm run rq3:generate -- --spec-set detailed,vague --repeats 3 --order repeat-first --max-calls 28 --resume
  ```
- Dry run (no key, no call): the same command plus `--dry-run`.
- Output: `experiments/generated-rq3-v1.3/<specVersion>/<specId>/r<k>/` and `_runs.jsonl`; run records in `data/generation-runs/`. Records are added, never overwritten.
- Resume rule (plan v1.3 section 7): `--resume` skips completed spec/repeats; a unit appears only when its call finished. HTTP 429 -> recorded `invalid_quota`, stop, resume later; answer cut at the output limit -> `invalid_truncated`, **stop and report** (do not retry); 503/timeout -> `invalid_api`, report. Known history: detailed/logout/r1 failed 5 times (503 / timeout), so expect it to need another window.
- Approval needed: `approve-gemini-run 28` (any smaller count = `--max-calls` of that size, resume later).

## (b) TodoMVC generation - 15 units (5 specs x 3 repeats)

- Prerequisites: branch `tool/todomvc-generator` merged (needs `approve-merge-main tool/todomvc-generator`; it carries the spec set `todomvc-v1`, the vendored app and the readiness tests); the author has reviewed the draft specs (they are NOT frozen: "to be reviewed by the author"); the app served locally.
- Serve: `node apps/serve-todomvc.js` (http://127.0.0.1:8282/, loopback only).
- Command (needs **KEY**): `npm run rq3:generate -- --spec-set todomvc --repeats 3 --order repeat-first --max-calls 15`
- Dry run (no key): add `--dry-run` (tests show 15 units / 15 calls / 45 HTTP worst case).
- Output: `experiments/generated-rq3-v1.3/todomvc-v1/...`; resume: same `--resume` rules as (a).
- Known limit: the observer sees only the initial state of TodoMVC (`states: ["load"]`, 4 elements) because the list, footer and filters are hidden until a todo exists. Changing that means editing frozen `src/rq3/observe-states.ts` (not done). DECISION NEEDED in `GOAL-STATE.md`.
- Approval needed: `approve-gemini-run 15`.

## (c) RQ2 heuristic+LLM - 2 more repeats

- Current LLM data: `reports/mutations/mutation-matrix-2026-10-29T07-20-04-866Z.json`, N=1, 20/23, 6 LLM calls per configuration. The requested model is recorded but not the served model; the newer CLI records `llmServedModels`.
- Cost: about 12 logical Gemini calls per repeat (6 LLM-rescued mutations x 2 configurations), up to 3 HTTP requests each; 2 repeats = about 24 calls, about 72 HTTP worst case. On the free tier (20 requests/day/model) this does **not** fit one day: on 2026-10-31 a `--repeat 2` attempt made 24 requests, hit PerMinute and PerDay quota and wrote no report.
- Command (needs **KEY**), one repeat per day, each in its own output folder: 
  ```powershell
  npm run mutations -- --config grounding-only,full-agent --repeat 1 --output reports/mutations-llm-<yyyymmdd>
  ```
- Output: a new timestamped `mutation-matrix-*.json/.md` in the chosen folder; there is no `--resume` and a quota abort writes no report. `make-results.js` currently reads `reports/mutations/` only: a new folder needs a one-line addition there or a copy into `reports/mutations/` (new file, never overwrite).
- Approval needed: `approve-gemini-run 12` per repeat (24 for both). DECISION NEEDED: billing/quota tier, and whether 3 single-repeat files are acceptable as "3 repeats" (the plan wants the served model recorded per repeat).

## (d) Baseline freeze flow (no Gemini)

- Prerequisites: `baseline-kit/specs/` has 10 modules written by the independent writer; `baseline-kit/ATTESTATION.md` signed (it is blank now); `baseline-kit/time-log.csv` handed in. Today `baseline-kit/specs` holds only `example.js`.
- Steps (the freeze step only prints the git commands; this work does not commit or tag):
  1. `node tools/baseline-runner/run-baseline.js --clean-only --specs baseline-kit/specs --repeat 3 --out <tmp>` (writer's clean check) - 0 failures expected.
  2. `node tools/baseline-runner/freeze.js` - copies to `experiments/baseline-independent/`, writes `docs/rq3-baseline-freeze-v1.md`, prints `git add` / `git commit` / `git tag rq3-baseline-freeze-v1` and `node tools/check-frozen.js`. The author runs those.
  3. `node tools/baseline-runner/run-baseline.js --defects all --mutations all --repeat 3 --out <dir outside reports/>`, then `node tools/baseline-runner/summarize.js --defects ... --mutations ... --out <file>`; then
     `node tools/analysis/make-results.js --baseline-defects <defect matrix> --baseline-mutations <mutation matrix>`.
  4. RQ4 timing: `node tools/baseline-runner/maintenance-timer.js init --summary <summarize output> --seed <N>` (branch `tool/maintenance-timer`), then humans use `start`/`stop`.
- Approval needed: none for Gemini; merging the branches that carry these tools needs `approve-merge-main <branch>`; the writer and the signature are human.
