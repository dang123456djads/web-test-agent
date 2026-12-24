# FINAL STATUS - evidence-readiness (2026-12-03)

> **Superseded on 2026-12-24** by [report/BANG-SO-LIEU.md](results/report/BANG-SO-LIEU.md) and [report/TRUY-VET.md](results/report/TRUY-VET.md). This file dates from 2026-12-03, before the Claude runs; it is kept unchanged below as a record. Do not quote its numbers.

Every number below is produced by `node tools/analysis/make-results.js` (branch `tool/results-builder`) and traced to a raw file and SHA-256 in `docs/results/TRACE.md`. Reproduction checks: 11/11 OK (`docs/results/checks.csv`). Frozen files: 22 rows, 0 mismatches. No Gemini call was made in this work and no tag or merge was created.

## RQ1 - requirement-based scenario generation
Data: `experiments/generated-rq3-v1.3/demo-site-v1/_runs.jsonl`. Official generation (prompt v1.4, plan v1.3) has **2 of 15 units completed** for the detailed set: counter r1 (6 accepted / 6 generated) and login r1 (0 accepted / 1 generated). logout r1 failed five times with `invalid_api` (503 or timeout). The vague set has **0 of 15**. An earlier v1.2 smoke attempt (`experiments/generated-rq3/`) ended in `generation_error` (truncated JSON) and is not an official result. The pilot defect matrix on 12 older scenarios (`reports/defects/defect-matrix-2026-10-29T02-36-37-269Z.json`) shows 9/12 valid. Valid-scenario rate for the official sets: no data yet (needs the generation and a defect matrix). TodoMVC: app and 5 draft specs exist (branch `tool/todomvc-specs`), `--spec-set todomvc` is tested with fakes only; 0 units generated; the specs are not reviewed or frozen.
Missing: 28 units (a 28-call Gemini run), then the clean-build matrix. Who: author approves (`approve-gemini-run 28`); needs Gemini availability. Next: `npm run rq3:generate -- --spec-set detailed,vague --repeats 3 --order repeat-first --max-calls 28 --resume` (see `docs/results/NEXT-RUNS.md`).

## RQ2 - locator robustness and self-healing
Data: `reports/mutations/` (23 breaking mutations + 2 controls). Baseline heals **0/23** (1 and 3 repeats); heuristic grounding/healing without LLM heals **14/23**, identical across 3 repeats (225 records, 0 differences from the pilot; two independent re-runs); with the LLM fallback **20/23 but N=1** (6 LLM calls per configuration, the three unresolved are `wrong_element` cases). **124/124** control records PASS across all matrices and sensitivity runs. The sensitivity sweeps are in `reports/sensitivity*`.
Missing: at least 3 repeats of the LLM arm with the served model recorded (about 12 Gemini calls per repeat; the free tier of 20 requests/day does not fit two repeats in one day). Who: author (quota tier, `approve-gemini-run`), Gemini availability. Next: see (c) in `NEXT-RUNS.md`.

## RQ3 - detection of seeded defects
Data: `reports/defects/`. The reference suite detects **25/25** (15 scenarios, repeat 1). The only run on LLM-generated scenarios is the 2026-10-29 pilot: **7/25** (12 scenarios, 9 valid, repeat 1, pre-plan; not a result under the frozen plan). DDR_union and DDR_per_generation for the official sets: no data yet (generation incomplete, see RQ1). DDR_baseline: no data yet (the hand-written baseline does not exist: `baseline-kit/specs` holds only `example.js`, the attestation is unsigned).
Missing: the generation (RQ1), then `npm run defects -- --config baseline --no-llm --repeat 3` per set (no key), then the secondary full-agent matrix; and the independent baseline suite. Who: the baseline writer (10 modules, signed attestation), the author for approvals and merges. Next: `node tools/research/run-phase1.js --max-calls 28 --i-confirm-preflight` after approval; `node tools/baseline-runner/freeze.js` after the writer hands in.

## RQ4 - maintenance effort
Data: interventions can be counted from RQ2 only for the agent arm: unresolved breaking mutations = **9/23 without LLM, 3/23 with the LLM (N=1)**. Baseline interventions and every minute of repair time: no data yet. The protocol is a DRAFT (`docs/rq4-protocol-DRAFT.md`), not pre-registered, so no RQ4 claim can be made yet. The stopwatch tool exists (branch `tool/maintenance-timer`, 8 tests) but nothing was timed.
Missing: advisor sign-off on the protocol, the frozen baseline and its mutation matrix, and the repair sessions. Addendum v1.4 §5 fixes one repairer, the author, who is also the baseline writer and the measurer (a stated bias in favour of the baseline). Who: advisor, the author. Next: `node tools/baseline-runner/maintenance-timer.js init --summary <summarize output>` once the baseline exists.

## Branches ready for `approve-merge-main <branch>` (nothing merged)
- `tool/results-builder` (make-results.js, docs/results/*, NEXT-RUNS.md, FINAL-STATUS.md; 14 node tests)
- `tool/maintenance-timer` (8 node tests)
- `tool/hygiene` (lockfile after `npm audit fix`, REPRODUCE.md, scratch candidates; full `npm test` 77 suites / 734 tests passed)
- `tool/todomvc-generator` (includes `tool/todomvc-app` and `tool/todomvc-specs` commits; 5 new Jest tests)
- `tool/backup-untracked` (backup script; a backup was made to `D:\backups\NCKH-untracked-20261203`, 4775 files, hashes verified)
Merge order note: `tool/results-builder` and `tool/hygiene` both add files under `web-test-agent/docs/` (no overlapping paths); REPRODUCE.md refers to tools that exist only after `tool/results-builder` and `tool/maintenance-timer` are merged.
