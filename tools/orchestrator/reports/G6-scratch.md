# G6 - proposal for web-test-agent/scratch/*.ts (report only)

- **Written by:** the supervisor (Claude Code), 2026-11-12. The worker attempt (`task/T-G6-scratch-report`) was BLOCKED (cost over cap) and is kept unmerged.
- **Method:** a deterministic scan of every file (`scan-scratch.js` in the supervisor scratchpad), not a reading of each script. Nothing was deleted or moved.
- **Rules, in order:**
  1. referenced from outside `scratch/` → **keep**;
  2. makes or prepares real LLM calls → **move** to `scripts/archive/` with a do-not-run header;
  3. writes near protected data → **move** the same way;
  4. one-off check / inspect / diff script that nothing references → **delete**;
  5. anything else → **move**.
- **Signals:**
  - LLM = it imports or uses a Gemini client or generator;
  - writes = it calls fs write / delete APIs;
  - protected = it names `data/`, `experiments/generated*`, `experiments/specs` or `reports/{mutations,sensitivity,defects}`;
  - hard path = it contains `D:/NCKH_TestWeb`.
- **Caution:** the 8 LLM scripts and the scripts that write protected paths must never be run casually. Some of them wrote recorded experiment data.

Totals: 42 files; keep 3, delete 20, move 19; LLM 8; writes 8; hard path 3; browser 13.

| file | proposal | lines | LLM | writes | protected paths named | hard path | reason |
|---|---|---|---|---|---|---|---|
| analyze-matrix.ts | move | 40 | no | no | - | no | runner script not referenced anywhere: move to scripts/archive/ so tsc-excluded code is not mistaken for maintained code |
| backfill-runs.ts | keep | 189 | no | yes | data/generation-runs experiments/generated | yes | referenced from outside scratch/ (docs or tooling name it) |
| build-prompt-registry.ts | move | 89 | yes | yes | - | no | makes or prepares real LLM calls: move to scripts/archive/ with a do-not-run header (never run casually) |
| check-empty-steps.ts | delete | 9 | no | no | experiments/generated | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| check-sources-deep.ts | delete | 60 | no | no | experiments/generated | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| check-sources.ts | delete | 47 | no | no | experiments/generated | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| check-v14-diffs.ts | delete | 27 | no | no | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| check-v14.ts | delete | 27 | no | no | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| compare-saved.ts | keep | 109 | no | no | experiments/generated | yes | referenced from outside scratch/ (docs or tooling name it) |
| compute-sha.ts | move | 11 | yes | no | - | no | makes or prepares real LLM calls: move to scripts/archive/ with a do-not-run header (never run casually) |
| diff-step4.ts | delete | 30 | no | no | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| execute-call1-scenarios.ts | move | 271 | no | no | experiments/generated | no | runner script not referenced anywhere: move to scripts/archive/ so tsc-excluded code is not mistaken for maintained code |
| extract-prompts.ts | move | 29 | no | no | - | no | runner script not referenced anywhere: move to scripts/archive/ so tsc-excluded code is not mistaken for maintained code |
| find-prompts.ts | delete | 27 | no | no | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| generate-preview.ts | move | 43 | yes | no | - | no | makes or prepares real LLM calls: move to scripts/archive/ with a do-not-run header (never run casually) |
| grep-deletions.ts | delete | 47 | no | yes | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| inspect-experiments.ts | delete | 21 | no | no | experiments/generated | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| list-models.ts | delete | 52 | no | no | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| read-transcript.ts | delete | 16 | no | no | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| revalidate-saved.ts | keep | 130 | no | no | experiments/generated | yes | referenced from outside scratch/ (docs or tooling name it) |
| run-experiment-step-a.ts | move | 44 | no | no | - | no | runner script not referenced anywhere: move to scripts/archive/ so tsc-excluded code is not mistaken for maintained code |
| run-full-regression.ts | move | 58 | no | no | - | no | runner script not referenced anywhere: move to scripts/archive/ so tsc-excluded code is not mistaken for maintained code |
| run-step2-live-calls.ts | move | 167 | yes | yes | - | no | makes or prepares real LLM calls: move to scripts/archive/ with a do-not-run header (never run casually) |
| run-step3-defect-matrix.ts | move | 352 | no | yes | experiments/generated | no | writes near protected data (experiments/generated): move to scripts/archive/ with a do-not-run header |
| run-step3-execution.ts | move | 246 | no | yes | - | no | runner script not referenced anywhere: move to scripts/archive/ so tsc-excluded code is not mistaken for maintained code |
| run-step3-matrix.ts | move | 349 | no | yes | - | no | runner script not referenced anywhere: move to scripts/archive/ so tsc-excluded code is not mistaken for maintained code |
| run-step4-calls.ts | move | 113 | yes | no | experiments/generated | no | makes or prepares real LLM calls: move to scripts/archive/ with a do-not-run header (never run casually) |
| run-steps-b-c-d.ts | move | 217 | no | no | - | no | runner script not referenced anywhere: move to scripts/archive/ so tsc-excluded code is not mistaken for maintained code |
| run-vague-call.ts | move | 100 | yes | no | - | no | makes or prepares real LLM calls: move to scripts/archive/ with a do-not-run header (never run casually) |
| run_dashboard.ts | move | 26 | no | no | - | no | runner script not referenced anywhere: move to scripts/archive/ so tsc-excluded code is not mistaken for maintained code |
| run_deliverable2.ts | move | 74 | yes | no | - | no | makes or prepares real LLM calls: move to scripts/archive/ with a do-not-run header (never run casually) |
| test-compact-observe.ts | delete | 163 | no | no | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| test-diag.ts | delete | 26 | no | no | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| test-grounding-cases.ts | delete | 113 | no | no | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| test-grounding-edge.ts | delete | 78 | no | no | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| test-mutations-smoke.ts | delete | 111 | no | no | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| test-observe.ts | delete | 33 | no | no | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| test-signals.ts | delete | 275 | no | no | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| test-step3.ts | delete | 81 | no | no | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| test-val.ts | delete | 53 | no | no | - | no | one-off inspection/check script, not referenced anywhere; its purpose is covered by git history |
| update-generation-runs.ts | move | 42 | no | yes | data/generation-runs | no | writes near protected data (data/generation-runs): move to scripts/archive/ with a do-not-run header |
| verify-reconstructed-hashes.ts | move | 51 | yes | no | - | no | makes or prepares real LLM calls: move to scripts/archive/ with a do-not-run header (never run casually) |

**Not verified:**
- whether a "delete" script is still needed to reproduce a past journal entry;
- the LLM signal is a text match, not a run.

The author decides; no file was changed.
