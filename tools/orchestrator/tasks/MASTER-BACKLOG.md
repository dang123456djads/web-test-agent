# MASTER backlog (supervisor: Claude Code; workers: Gemini via `team-agy`)

- **Written:** 2026-11-12, on branch `auto/20261112`.
- **Worker backend:** `tools/orchestrator` `--agent team-agy`, chosen by the author on 2026-11-12. The `multiagents` tool cannot run Gemini workers here:
  - Gemini CLI login is refused (`IneligibleTierError`);
  - API keys are forbidden for workers;
  - agy needs a global MCP config.
- **State:** `tools/research/runs/MASTER/state.json` and `JOURNAL.md` (git-ignored), written with `tools/orchestrator/master-log.js`.

## Loop per class G task

1. **Agent 1 (Analyst):** agy `--mode plan`, read-only, optional.
2. **Agent 2 (Developer):** agy `accept-edits --sandbox`, in the task worktree.
3. **Agent 3 (Tester):** agy `accept-edits --sandbox`, writes tests in the same worktree. The orchestrator runs `--team-test`.
4. **Fix:** failures go back to the Developer in the same conversation, at most 3 fix rounds.
5. **Supervisor verify (scripts):** the runner checks
   - diff scope and forbidden paths;
   - the 22 hashes;
   - the main-checkout guard;
   - the acceptance commands;
   - a mutation check for every new test. A task that may add tests without `check-mutant.js` is refused before any agent call.
6. **Review:** Claude reads the diff only if every gate passes. I also re-run the acceptance commands myself.
7. **Merge:** `--no-ff` into `auto/20261112` → APPROVED.
8. **BLOCKED:** after the 3rd fix round, or if agents fail to start 5 times, the task is marked BLOCKED with its reason.

## Class G: workers (bounded; allowed paths plus acceptance)

| id | task | allowed paths | acceptance | status |
|---|---|---|---|---|
| T-P01 | Pilot: unit tests for `src/explorer/state-hash.ts` | `tests/unit/state-hash.test.ts` | quality, coverage 100/100, mutant (`toLowerCase` removed), jest | APPROVED, merged into `auto/20261112` |
| G1 | Fact-check `README.md` and `docs/IMPLEMENTATION-STATUS.md` against the code. Report only. | `tools/orchestrator/reports/G1-factcheck.md` | report exists; lists each component heading of IMPLEMENTATION-STATUS with a verdict and a file:line | todo |
| G2 | Stub-based unit tests for LLM usage in report v2 (`src/report-v2/llm-usage.ts`) | `tests/unit/llm-usage.test.ts` | quality, coverage, mutant, jest | todo |
| G3 | Stub-based tests for the dashboard AI paths: AI-advanced generation and exploration with the AI tick. Mocked LLM client, no real call. | one new test file per path, under `tests/unit/` | quality, mutant, jest | todo (scope after G2) |
| G4 | Browser e2e for the dashboard testData UI (Playwright, temp DB, demo-site only) | `tests/e2e/testdata-ui-e2e.test.ts` | jest e2e, mutant on the testData wiring | todo (needs a dev-server fixture) |
| G5 | `npm audit` triage report. The orchestrator runs `npm audit --json` and passes the JSON; agy cannot run commands. | `tools/orchestrator/reports/G5-npm-audit.md` | every advisory id from the JSON is listed; `package.json` and the lockfile are unchanged | todo |
| G6 | `scratch/*.ts`: keep / delete / move proposal (41 files). Report only, no deletion. | `tools/orchestrator/reports/G6-scratch.md` | every `scratch/*.ts` file name is listed with a proposal and a reason | todo |

## Class C: supervisor only (no workers)

| id | task | gate | status |
|---|---|---|---|
| C1 | `tools/research/run-phase1.js`: a resumable Phase-1 wrapper. Stages: preflight → smoke → generate detailed → generate vague → baseline defect matrix `--no-llm --repeat 3` → secondary full-agent `--no-llm --repeat 2` → analyze → secondary analysis. Required flags: `--max-calls`, `--i-confirm-preflight`; LLM stages also need `--approve-llm`. On 429 it stops with the resume command. | Building it needs none. Running its LLM stages needs approve-llm and a new key. | todo |
| C2 | RQ2 LLM repeats (≥ 3, served model recorded) | approve-llm, new key, billing | blocked |
| C3 | RQ4 measurement scripts per `docs/rq4-protocol-DRAFT.md` | the advisor approves the protocol | blocked |
| C4 | Analysis per the pre-registered plan (`docs/rq3-analysis-plan.md`) | Phase-1 data exists | blocked |

## Class H: human only (prepared, never faked)

1. Revoke the leaked Gemini key (`D:\secrets\.env` still starts with the leaked prefix and has not changed since 2026-10-24). Write a new key.
2. An independent spec set, written by someone who has not seen the defect catalog, then frozen.
3. Manual audit of the M5? labels.
4. Advisor decisions:
   - Planner/Orchestrator option A or B (`docs/design/ORCHESTRATOR-DESIGN.md`);
   - a second app (shop-app);
   - defect catalog size;
   - baseline author;
   - RQ4 wording vs the proposal.
   Nothing in Planner, a state-machine orchestrator or shop-app is built until a decision is recorded in `state.json`.
5. RQ4 stopwatch study with human repairers.
6. Merges into `main`, pushes or backups, tags.
7. Interpreting the results for the thesis.
