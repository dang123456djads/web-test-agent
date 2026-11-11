# Planner / Orchestrator – design note (no code)

- **Status:** proposal, 2026-11-11. Nothing is implemented by this note.
- **Sources:** `docs/IMPLEMENTATION-STATUS.md` and the files named below.

## 1. Current state

The pipeline is named Planner > Explorer > Test Generator > Grounding > Executor > Observer > Evaluator > Self-Healing > Reporter. Today it runs as separate entry points, not as one agent loop.

| Piece | State | Where |
|---|---|---|
| Orchestrator | **skeleton** (10 lines, `// TODO M1: Wire full pipeline`) | `src/orchestrator/orchestrator.ts` |
| Planner (named in the pipeline) | **skeleton** (8 lines, `// TODO M2`) | `src/planner/planner.ts` |
| LLM step planner of the autonomous agent | implemented (221 lines), used by `Agent` (475 lines) | `src/agent/planner.ts`, `src/agent/agent.ts` |
| Dashboard flow: command → plan → run → report | implemented: keyword planner + library, optional LLM generation, `runTestCase` with grounding fallback, report v2 | `src/server/command-planner.ts`, `src/server/runner.ts` (`planTestCases`, `executeRun`, `runTestCase`) |
| Explore → design → validate → run | implemented as separate steps: site-map crawl, deterministic test design (`generateProductTests`), the existing validator, then a dashboard run | `src/explorer/sitemap/crawler.ts`, `src/product-gen/generate.ts`, `src/server/product-gen-api.ts` |
| Semantic evaluator | **TODO** | `src/evaluator/semantic-evaluator.ts` |
| Self-healing | implemented; used by the experiment runner (RQ2) | `src/healing/`, `src/experiment/experiment-runner.ts` |

**Gap.** No single component takes a URL and runs explore → plan → generate → execute → heal → report under one budget. The thesis title and pipeline diagram suggest one.

## 2. Options

### A. Minimal deterministic orchestrator (state machine over existing modules)

```
INIT → EXPLORE → PLAN → GENERATE → VALIDATE → EXECUTE (heal on failure) → EVALUATE → REPORT → DONE
          ↑ budget check (SafetyGuard) before every state; any state can go to HALT(reason)
```

- **EXPLORE:** `crawlSiteMap` (existing budgets, allowlist, read-only network).
- **PLAN:** deterministic. Choose target forms and pages from the site map with the existing target planner (`src/explorer/sitemap/planner.ts`). Merge the user's command (keyword planner) when given.
- **GENERATE / VALIDATE:** `generateProductTests` in heuristic mode, then the existing validator, unchanged.
- **EXECUTE + heal:** `runTestCase` (grounding fallback, GuardedExecutor, redirect guard).
- **EVALUATE / REPORT:** `TestEvaluator` and report v2. The report gets one new section: the state trace (state, duration, budget used, reason for any HALT).
- **Concrete steps:**
  1. `src/orchestrator/orchestrator.ts`: a state enum, a transition table and a run loop. Each state is a thin adapter calling the existing function, under one `SafetyGuard`.
  2. A trace type, plus a report v2 section for it.
  3. CLI `npm run agent -- --url <url> [--command …] --mode heuristic` and a dashboard button (optional).
  4. Tests: unit tests for transitions and HALT paths with stubbed states; one e2e on `demo-site` and one on a ground-truth fixture (`tests/fixtures/sites/`).
  5. Update `IMPLEMENTATION-STATUS.md`.
- **Effort:** about 2–3 working days for steps 1–4 *(estimate)*.

### B. Keep the pipeline, change the claim

- Leave the code as it is. Describe the system as a **toolkit of pipeline stages** (explorer, generator, grounding/healing, safety, reporting), connected by the dashboard and the experiment runner, not as one autonomous agent.
- Remove "Orchestrator" from diagrams, or mark it as future work.
- **Concrete steps:**
  1. Edit README, the thesis text and the diagrams.
  2. Delete or mark the two skeleton files as "not implemented".
  3. Update `IMPLEMENTATION-STATUS.md`.
- **Effort:** about half a day *(estimate)*.

### C. Both

- Do A for the deterministic loop. Also state honestly that LLM-driven planning (`src/agent`) is a separate, experimental path, not the default.
- **Effort:** A plus about half a day.

## 3. Where an LLM would and would not be used

- **Not used (default):** the A loop itself (state transitions, budgets, HALT decisions), PLAN, GENERATE in heuristic mode, VALIDATE, EXECUTE and REPORT. All deterministic, so runs are reproducible and cost nothing.
- **Optional, behind the existing switches:**
  - grounding/healing LLM fallback (as in RQ2);
  - product-gen "AI" mode (propose extra cases, one repair call);
  - `src/agent/planner.ts` as an alternative PLAN state.
  All of these go through `BudgetedLlmClient`, and none is on by default.
- **Never:** deciding a verdict. Verdicts stay rule-based; the semantic evaluator is still TODO.

## 4. Effect on frozen files

- **None.** Option A only **calls** `requirement-generator.ts`, `requirement-validator.ts` and `gemini-client.ts`, never edits them. The same holds for `src/rq3/*`, the specs and the defect catalog. The 22-hash check stays at 22/22.
- RQ1–RQ3 runs do not go through the new orchestrator, so their pre-registered procedures are unaffected.

## 5. Risks

- **Scope creep before March 2027.** A new component needs tests, docs and a thesis section. RQ3/RQ4 work could be delayed.
- **Claim inflation.** A state machine that only calls existing functions must not be presented as "planning" in the AI sense.
- **Budget interaction.** One `SafetyGuard` across explore and run changes the budgets that past runs used. Past results are unaffected, but new runs are not directly comparable.
- **Evaluation gap.** If A is built, it needs its own measure (e.g. end-to-end success on the ground-truth fixtures). Otherwise it adds code without evidence.

## 6. Recommendation

**C, in two stages.**
1. **Do B now.** It is half a day, fixes the claim/code mismatch in the README and thesis immediately, and costs no RQ time.
2. **Do A only if the advisor wants a single "agent" entry point for the thesis demo or for RQ4.** If so, build the deterministic version (no LLM in the loop) within about 3 days, after the RQ3 run, with the end-to-end check on the ground-truth fixtures as its acceptance test.

## 7. Open questions for the advisor

1. Does the thesis need one autonomous agent entry point, or is a toolkit plus dashboard acceptable?
2. If A is built, should RQ4 measure the A loop or the existing runner?
3. Should `src/agent` (the LLM step planner) be kept as an experimental path or removed from the thesis scope?
