# Implementation status (read-only facts, 2026-11-08)

Each entry gives:
- the status;
- where the code lives;
- which tests cover it;
- which research question it serves;
- known limits.

Statuses: **implemented** = working code exercised by tests; **partial** = works for part of the scope; **TODO** = skeleton only. Claims marked *(unverified)* were not checked against code or a run while writing this page. Paths are relative to `web-test-agent/`.

## Components

### Planner
- **Status:** **TODO** in `src/planner/planner.ts` (`// TODO M2: Implement LLM-based test planning`).
- **Where planning really happens:**
  - `src/agent/planner.ts`, the LLM step planner of the autonomous agent;
  - `src/server/command-planner.ts`, the dashboard command planner (see below).
- **Tests:** `tests/unit/planner.test.ts` (imports `src/agent/planner`), `tests/e2e/agent-e2e.test.ts`.
- **RQ:** support for RQ1/RQ3 runs *(unverified which runs use the agent planner)*.
- **Limits:** `src/orchestrator/orchestrator.ts` is also a skeleton (`// TODO M1: Wire full pipeline`).

### Explorer
- **Status:** **implemented.**
- **Files:**
  - BFS state explorer: `src/explorer/bfs-explorer.ts`, `explorer.ts`, `state-hash.ts`, `frontier.ts`;
  - site-map crawler: `src/explorer/sitemap/crawler.ts`, `extract.ts`, `classify.ts`, `planner.ts`;
  - ground-truth scoring: `ground-truth.ts`.
- **Tests:** `tests/unit/explorer.test.ts`, `explore-sitemap.test.ts`, `tests/e2e/explorer-e2e.test.ts`, `explore-sitemap-e2e.test.ts`, `explore-ground-truth-e2e.test.ts`, `nonuser-fields-e2e.test.ts`.
- **RQ:** product feature; feeds the product generator.
- **Limits:**
  - It keys states by URL plus content, so `products.html` and `products.html?page=1` are counted as two pages (`docs/explore-ground-truth/RESULTS.md`).
  - Exploration behind a login is not implemented.

### Test Generator
- **Status:** **implemented.**
- **Files:**
  - requirement-based LLM generator `src/generator/requirement-generator.ts` and validator `requirement-validator.ts` (both frozen);
  - `test-generator.ts`, which turns agent run results into test cases;
  - replay `replay.ts`, formatter `formatter.ts`;
  - product generator `src/product-gen/`.
- **Tests:** `tests/unit/test-generator.test.ts`, `formatter.test.ts` *(on `auto/20261108`)*, `product-gen*.test.ts`, `tests/e2e/generator-e2e.test.ts`, `positive-case-e2e.test.ts`.
- **RQ:** **RQ1** (requirement-based generation), **RQ3** (generated tests vs seeded defects).
- **Limits:**
  - It does not generate from a state graph.
  - Positive cases need user-supplied test data and an expected outcome (validator rule).

### Grounding
- **Status:** **implemented.**
- **Files:** `src/grounding/grounding-engine.ts`, `candidate-gen.ts`, `ranking.ts`, `llm-fallback.ts`. Score = 0.7 match + 0.3 stability, threshold 0.75, ambiguity gap 0.15.
- **Tests:** `tests/unit/grounding.test.ts`, `grounding-constants.test.ts`, `tests/e2e/grounding-e2e.test.ts`.
- **RQ:** **RQ2.**
- **Limits:** the LLM fallback needs a key; library mode never calls it.

### Executor
- **Status:** **implemented.**
- **Files:** `src/executor/executor.ts`; `src/safety/guarded-executor.ts` wraps it with the safety guard.
- **Tests:** `tests/unit/executor.test.ts`, `tests/e2e/executor-e2e.test.ts`.
- **RQ:** all.
- **Limits:** none recorded here.

### Observer
- **Status:** **implemented.**
- **Files:** `src/observer/observer.ts`, `dom-observer.ts`, `console-observer.ts`, `network-observer.ts`.
- **Tests:** `tests/unit/observer.test.ts`, `tests/e2e/observer-e2e.test.ts`.
- **RQ:** all.
- **Limits:**
  - DOM-based only, with no screenshot/vision analysis.
  - Its coverage cannot be measured with Jest coverage: Istanbul breaks `page.evaluate` functions.

### Evaluator / oracle
- **Status:** **partial.**
- **Rule-based part, implemented:**
  - `src/evaluator/evaluator.ts` (`TestEvaluator`);
  - `rule-evaluator.ts`;
  - `src/evaluator/flakiness.ts`.
- **Semantic part, TODO:** `src/evaluator/semantic-evaluator.ts` (`// TODO M5: Implement LLM-based semantic evaluation`).
- **Tests:** `tests/unit/evaluator.test.ts`, `tests/e2e/evaluator-e2e.test.ts`.
- **RQ:** **RQ3.**

### Self-Healing
- **Status:** **implemented.** Memory, then semantic grounding, then LLM.
- **Files:** `src/healing/self-healing-engine.ts`, `healing-strategy.ts`, `healing-memory.ts`, `healing-validator.ts`.
- **Tests:** `tests/unit/healing.test.ts`, `healing-strategy.test.ts`, `healing-candidates.test.ts`, `tests/e2e/self-healing-e2e.test.ts`.
- **RQ:** **RQ2.**

### Locator Memory
- **Status:** **implemented.** Successful locators are persisted in SQLite.
- **Files:** `src/memory/locator-memory.ts`. It is used by grounding, healing and `src/experiment/experiment-runner.ts`.
- **Tests:** `tests/unit/grounding.test.ts`, `healing.test.ts`, `smoke.test.ts` *(unverified: which assertions target the memory itself)*.
- **RQ:** **RQ2.**

### Reporter v2
- **Status:** **implemented.**
- **Files:** `src/report-v2/` (builder, html, junit, evidence, compare, healing, writer). The v1 reporter `src/reporter/` is kept.
- **Tests:** `tests/unit/report-v2.test.ts`, `healing-candidates.test.ts`, `report-builder.test.ts`, `reporter.test.ts`, `html-reporter.test.ts`, `tests/e2e/report-v2-e2e.test.ts`.
- **RQ:** reporting for all runs.

### Dashboard command planner
- **Status:** **implemented.**
- **Files:** `src/server/command-planner.ts` maps Vietnamese/English commands to the library (`experiments/defects/reference-suite.json`, `experiments/external-scenarios`), with optional generation.
- **Tests:** `tests/unit/command-planner.test.ts`.
- **RQ:** product.
- **Limits:** keyword matching, not an LLM planner.

### Safety layer
- **Status:** **implemented.**
- **Files:**
  - `src/safety/safety-guard.ts` (budgets, network guard, redirect re-check);
  - `action-classifier.ts`;
  - `origin-policy.ts` with `docs/origin-allowlist.json`;
  - `guarded-executor.ts`, `budgeted-llm-client.ts`.
- **Tests:** `tests/unit/safety.test.ts`, `tests/e2e/safety-e2e.test.ts`, `dashboard-safety-e2e.test.ts`, `redirect-guard-e2e.test.ts`.
- **RQ:** precondition for running on real sites.
- **Limits:** an agent process still runs with the user's privileges (`tools/orchestrator/SAFETY.md`).

## Where assertions are evaluated

- **Function:** `evaluateTestAssertion(assertion, page)` in `src/generator/replay.ts`, line 213. The assertion types are `url_contains`, `element_visible`, `element_text` and `no_error`.
- **Dashboard runs:** `runTestCase` in `src/server/runner.ts` calls it after all steps passed. Before that it waits for `load` and re-checks the page location with the safety guard.

## Where a locator failure is told apart from an assertion failure

1. **During the run:** `src/server/runner.ts`, `runTestCase`.
   - A step whose action fails (after the grounding fallback) is recorded as `outcome: 'failed'`. A step refused by the safety guard is recorded as `'blocked'`.
   - The step loop stops there, so the assertions are never evaluated. Assertions only run when every step passed.
2. **Verdict:** `decideVerdict(t)` in `src/report-v2/builder.ts`, line 123. The checks run in this order:
   - run error, then UNKNOWN;
   - a blocked step, then UNKNOWN;
   - a failed step, then FAIL with `failureKind` from the evaluator, default `'locator_failure'`;
   - a failed assertion, then FAIL with `'assertion_failure'`.
3. **Failure classification from error text:** `TestEvaluator.classifyFailure(errorMessage, isAssertion)` in `src/evaluator/evaluator.ts`, line 34.
   - `navigation_failure`, `grounding_failure`, `assertion_failure`, `locator_failure`, `execution_error`, `unexpected_state`, `unknown`.
   - It works by substring rules on the error message *(heuristic; unverified on all error texts)*.

## Supervisor / worker tooling and Phase-1 pipeline (facts, 2026-11-12, branch `auto/20261112`)

Paths in this section are relative to the repository root.

| Item | Status | Where | Tests / evidence |
|---|---|---|---|
| `team-agy` adapter: Analyst (agy `--mode plan`, optional) → Developer (agy `accept-edits --sandbox`) → Tester agent (optional) → orchestrator runs `--team-test` → up to 3 fix rounds in the same agy conversation; a task that may add tests is refused without a `check-mutant.js` acceptance | done | `tools/orchestrator/lib/adapters/team.js`, `delegate.js` | `tools/orchestrator/test/team.test.js` (63/63 orchestrator suite) |
| Supervisor state + append-only journal | done | `tools/orchestrator/master-log.js`; data in `tools/research/runs/MASTER/` (git-ignored) | `tools/orchestrator/test/master-log.test.js` |
| Phase-1 wrapper for RQ3 (plan v1.3 sections 7, 9, 10) | done (not run beyond `plan-check`) | `tools/research/run-phase1.js` | `tools/research/test/run-phase1.test.js` (8 stub tests); `plan-check`: 30 units, 30 expected calls, 90 HTTP worst case |
| Pilot T-P01: `tests/unit/state-hash.test.ts` | APPROVED, merged into `auto/20261112` | worker-written, supervisor-verified | coverage 100/100; mutant detected |
| T-G2: `tests/unit/llm-usage.test.ts` (stub LLM client) | APPROVED, merged into `auto/20261112` | worker-written, supervisor-verified | coverage 100/100; mutant detected |
| T-010: `tests/unit/console-reporter.test.ts` | PASS on `task/T-010-r2-team`; **not merged** (author's decision) | branch only | supervisor re-check: tsc 0 errors, mutant detected |
| Class G: README/status fact-check, testData UI e2e, dashboard AI-path tests, npm audit triage, `scratch/*.ts` proposal | TODO | `tools/orchestrator/tasks/MASTER-BACKLOG.md` | worker runs paused after a harness anomaly (fixed in `71883d5`) |
| RQ1/RQ3 official generation, RQ2 LLM repeats | blocked | needs the author's "approve-official" and a new key | none run |
| RQ4 measurement scripts | blocked | needs the advisor to approve `docs/rq4-protocol-DRAFT.md` | – |
| `multiagents` tool (local install) | not used | `.mcp.json` renamed to `.mcp.json.disabled` | Gemini CLI login refused (`IneligibleTierError`) |
