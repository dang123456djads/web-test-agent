# Implementation status (read-only facts, 2026-11-08; corrections 2026-11-18)

Each entry gives:
- the status;
- where the code lives;
- which tests cover it;
- which research question it serves;
- known limits.

Statuses: **implemented** = working code exercised by tests; **partial** = works for part of the scope; **TODO** = skeleton only. Claims marked *(unverified)* were not checked against code or a run while writing this page. Paths are relative to `web-test-agent/`.

## Components

### Planner
- **Status:** **implemented** in two places. The empty skeleton `src/planner/planner.ts` was removed on 2026-12-24.
- **Where planning happens:**
  - `src/agent/planner.ts`, the LLM step planner of the autonomous agent;
  - `src/server/command-planner.ts`, the dashboard command planner (see below).
- **Tests:** `tests/unit/planner.test.ts` (imports `src/agent/planner`), `tests/e2e/agent-e2e.test.ts`.
- **RQ:** support for RQ1/RQ3 runs (only `Agent`, `src/agent/agent.ts`, imports `src/agent/planner.ts`; the RQ1 generator and the RQ3 generate / defects / experiment drivers do not — checked 2026-11-18).
- **Limits:** there is no single orchestrator for the whole pipeline (**not implemented**; the empty skeleton `src/orchestrator/orchestrator.ts` was removed on 2026-12-24). The dashboard and the experiment runners connect the stages themselves. Options: `docs/design/ORCHESTRATOR-DESIGN.md`.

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
  - `evaluateTestAssertion` (`src/generator/replay.ts`);
  - `src/evaluator/flakiness.ts`.
- **Semantic part: not implemented.** Test verdicts are rule-based. (The autonomous agent in `src/agent` is different: it stops when the LLM planner reports `goalAchieved`; that is not a test verdict.) The empty skeletons `semantic-evaluator.ts` and `rule-evaluator.ts` were removed on 2026-12-24.
- **Tests:** `tests/unit/evaluator.test.ts`, `tests/e2e/evaluator-e2e.test.ts`.
- **RQ:** **RQ3.**

### Self-Healing
- **Status:** **implemented.** Memory, then semantic grounding, then LLM.
- **Files:** `src/healing/self-healing-engine.ts`, `healing-strategy.ts`, `healing-memory.ts`, `healing-validator.ts`.
- **Tests:** `tests/unit/healing.test.ts`, `healing-strategy.test.ts`, `tests/e2e/self-healing-e2e.test.ts`. (`healing-candidates.test.ts` imports only `src/report-v2/*`: it is a Reporter v2 test.)
- **RQ:** **RQ2.**

### Self-healing masking experiment (registered and run 2026-12-24)
- **Status:** complete, 7,212 runs, no LLM. Rule-based healing hid defects in both scenario sets. Plan: `docs/rq3-addendum-v1.11-masking.md`; result: `docs/results/RQ3-MASKING.md`; data: `reports/masking-v1.11/`.
- **Files:** `src/masking/operators.ts` (removes, replaces or renames a control from outside the page), `src/masking/analyze.ts`, `scripts/masking-matrix.ts`. `ExperimentRunner` has two optional hooks for it (`RunContext.prepare` / `inspect`); without them it behaves as before.
- **Tests:** `tests/unit/masking-analyze.test.ts`, `tests/e2e/masking-operators-e2e.test.ts` (self-healing is not run on a defect there).
- **Limits:** 13 controls of one small site; rule-based healing only, no LLM.

### Locator Memory
- **Status:** **implemented.** Successful locators are persisted in SQLite.
- **Files:** `src/memory/locator-memory.ts`. It is imported by grounding (`src/grounding/grounding-engine.ts`) and healing (`src/healing/healing-memory.ts`). `src/experiment/experiment-runner.ts` does not import it: `clearLocatorMemory()` empties the `locator_memory` table directly (`DELETE FROM locator_memory`) *(corrected 2026-11-18, G1 fact-check)*.
- **Tests:** `tests/unit/grounding.test.ts`, `healing.test.ts`, `smoke.test.ts` *(unverified: which assertions target the memory itself)*.
- **RQ:** **RQ2.**

### Reporter v2
- **Status:** **implemented.**
- **Files:** `src/report-v2/` (builder, html, junit, evidence, compare, healing, writer). The v1 reporter `src/reporter/` is kept.
- **Tests:** `tests/unit/report-v2.test.ts`, `healing-candidates.test.ts`, `llm-usage.test.ts`, `tests/e2e/report-v2-e2e.test.ts`. `report-builder.test.ts`, `reporter.test.ts`, `html-reporter.test.ts` and `console-reporter.test.ts` import only `src/reporter/` (v1). The experiment and defects CLIs (`src/experiment/cli.ts`, `src/defects/cli.ts`) do not use `src/report-v2/` *(corrected 2026-11-18, G1 fact-check)*.
- **RQ:** reporting for all runs.

### Dashboard command planner
- **Status:** **implemented.**
- **Files:** `src/server/command-planner.ts` maps Vietnamese/English commands to the library (`experiments/defects/reference-suite.json`, `experiments/external-scenarios`), with optional generation.
- **Tests:** `tests/unit/command-planner.test.ts`.
- **RQ:** product.
- **Several features in one command (fixed 2026-12-24):** a case word applies to the feature it is written with, so "đăng nhập sai mật khẩu, đăng xuất" runs the failing logins and the logout tests. Before, it narrowed every feature and dropped logout without a warning. A case type without a test is reported, e.g. `logout (negative)`.
- **Limits:** keyword matching, not an LLM planner. Parts are split at punctuation and joining words ("và", "rồi", "and", "then"); a piece that names no feature continues the one before it.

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
   - Eight values, checked in this order: `timeout` (first: message contains "timeout" or "timed out"), `navigation_failure`, `grounding_failure`, `assertion_failure`, `locator_failure`, `execution_error`, `unexpected_state`; otherwise `assertion_failure` when `isAssertion`, else `unknown` *(corrected 2026-11-18, G1 fact-check)*.
   - It works by substring rules on the error message *(heuristic; unverified on all error texts)*.

## Supervisor / worker tooling and Phase-1 pipeline (facts, 2026-11-12, branch `auto/20261112`)

Paths in this section are relative to the repository root.

| Item | Status | Where | Tests / evidence |
|---|---|---|---|
| `team-agy` adapter: Analyst (agy `--mode plan`, optional) → Developer (agy `accept-edits --sandbox`) → Tester agent (optional) → orchestrator runs `--team-test` → up to 3 fix rounds, each a NEW agy conversation with a compact brief (spec, last 80 lines of the failing check, changed files); hard cap 300k Gemini tokens per task checked before every call, 100k per fix-round brief (`f91ff83`); a task that may add tests is refused without a `check-mutant.js` acceptance | done | `tools/orchestrator/lib/adapters/team.js`, `delegate.js` | `tools/orchestrator/test/team.test.js` (63/63 orchestrator suite) |
| Supervisor state + append-only journal | done | `tools/orchestrator/master-log.js`; data in `tools/research/runs/MASTER/` (git-ignored) | `tools/orchestrator/test/master-log.test.js` |
| Phase-1 wrapper for RQ3 (plan v1.3 sections 7, 9, 10) | done (not run beyond `plan-check`) | `tools/research/run-phase1.js` | `tools/research/test/run-phase1.test.js` (8 stub tests); `plan-check`: 30 units, 30 expected calls, 90 HTTP worst case |
| Pilot T-P01: `tests/unit/state-hash.test.ts` | APPROVED, merged into `auto/20261112` | worker-written, supervisor-verified | coverage 100/100; mutant detected |
| T-G2: `tests/unit/llm-usage.test.ts` (stub LLM client) | APPROVED, merged into `auto/20261112` | worker-written, supervisor-verified | coverage 100/100; mutant detected |
| T-010: `tests/unit/console-reporter.test.ts` | APPROVED, merged into `auto/20261112` (`0ac9485`, author's decision) | worker-written, supervisor-verified | tsc 0 errors; 3 mutants detected |
| Class G | G1 fact-check (worker, `tools/orchestrator/reports/G1-factcheck.md`) and G3 AI-path tests (worker, `tests/unit/product-gen-ai-path.test.ts`): APPROVED, merged; G5 npm audit and G6 scratch proposal: reports written by the supervisor (`tools/orchestrator/reports/`); G6 worker attempt BLOCKED (cost over cap, before the cap existed); G4 testData UI e2e: TODO | `tools/orchestrator/tasks/MASTER-BACKLOG.md` | G3: mutants at `product-gen-api.ts` 220/225 detected |
| RQ1/RQ3 official generation, RQ2 LLM repeats | blocked | needs the author's "approve-official" and a new key | none run |
| RQ4 measurement scripts | blocked | needs the advisor to approve `docs/rq4-protocol-DRAFT.md` | – |
| `multiagents` tool (local install) | not used | `.mcp.json` renamed to `.mcp.json.disabled` | Gemini CLI login refused (`IneligibleTierError`) |

## Browser e2e of the dashboard testData UI (not in `npm test`)

- **File:** `tests/e2e/testdata-ui-e2e.test.ts` (G4). `jest.config.ts` excludes it from the default suite via `testPathIgnorePatterns`.
- **Run:** from `web-test-agent/`, `npm run test:ui-e2e`. This calls `tools/orchestrator/tasks/context/run-g4-e2e.js`, which:
  1. installs `web/` dependencies if `web/node_modules` is missing;
  2. builds the UI (`npm run web:build`);
  3. runs `jest -c jest.ui-e2e.config.ts --runInBand` (a config that selects only this file) and fails unless jest reports exactly 2 tests, all passed;
  4. always deletes `src/server/public/dist` afterwards;
  5. exits with jest's exit code.
- **Needs:**
  - `web/node_modules` (or network access for `npm ci`);
  - the UI build;
  - Playwright Chromium (`npx playwright install chromium`).
  The test itself uses a temp DB, a random free port and no LLM.
- **Mutation checks of this e2e** pass `--jest-config jest.ui-e2e.config.ts` to `tools/orchestrator/smoke/check-mutant.js`, through the same runner. Two server-side mutants in the complete endpoint of `src/server/product-gen-api.ts` were each detected (1 of 2 tests fails). UI-side regressions are not covered by them.
- **Guard tests:** `tools/orchestrator/test/ui-e2e-config.test.js` (`jest --listTests`) checks that the default config does not list the file and the e2e config lists only it.

## Dashboard UI for the defense (frontend only, 2026-12-23)

Replaces the "Research Lab" design (neon sign, lamp, cat, whiteboard, web fonts).

- **Look:** light theme by default, dark optional; system fonts only, so it works offline; all UI text in Vietnamese.
- **Pages:** Giới thiệu (no hash, the default), Kết quả (`#results/1..3`), Kiểm thử (`#run`), Khám phá (`#explore`), Lịch sử (`#history`).
- **Kết quả** (`web/src/components/Results.tsx`): one square = one real scenario, UI change or seeded defect.
  - The figures come from `web/src/data/research.json`, built from the raw result files by `node scripts/build-research-summary.js`. The file records each source with its SHA-256; `--check` fails when a source changed.
  - The page states the limits: one app, one model, three generations, no human baseline.
- **Kiểm thử** (`RunPage.tsx`, `run-progress.ts`): the stage row and the test list are derived from the run's own log events. A stage that was not used is shown as not used. The run goes on when another page is open.
- **Lịch sử** (`History.tsx`): figures from the detailed reports of the 12 most recent finished runs; the basis is stated on the page.
- **Trình chiếu:** larger type and full screen; keys 1 to 5 switch pages.
- **Contrast:** `node tools/check-contrast.js` checks the token pairs of both themes (4.5:1 text, 3:1 large text and UI elements).
- **Screenshots:** `docs/ui/readme-*.png` show this design (2026-12-24); the other files in `docs/ui/` still show the previous one.

## Displayed values in the dashboard's AI modes (2026-12-24)

Product use of the plan addendum v1.8 finding (`docs/results/RQ3-OBSERVATION.md`). The rule for "an element that only displays a value" is the one of `src/rq3/content-observer.ts`, imported and unchanged.

- **"AI sinh test"** (`src/server/page-observation.ts`): the generator now sees several page states instead of the first one: at load, after login (only with a test account typed by the user), and after in-page `#` links (at most 8, depth 2).
  - Every action goes through the run's SafetyGuard (network guard, action classifier, action budget).
  - With the demo account, the elements and signals equal those of the v1.8 experiment (checked by a test).
  - `POST /api/runs` takes an optional `login: { username, password }`. It is not stored in the runs table. It is sent to the LLM as test data and appears in the generation record and in the report's steps; the form says so.
- **Expected results must be stated in the command** ("bấm + một lần thì bộ đếm hiện 1"). The frozen validator rejects a text the page never showed and the user never stated. The run log and the error message now give the reason for every dropped test.
- **"AI sinh nâng cao"** (`product-v2.0.2`): site-map states carry `displayed`; the LLM gets them per form, and the validator accepts their observed text. The prompt file and its hash did not change. The crawler still never logs in, so values behind a login are not in its map.
- **Tests:** `tests/unit/page-observation.test.ts`, plus cases in `dashboard-runner`, `dashboard-api`, `product-gen` and `explore-sitemap-e2e`.
- **Not measured:** one real call was made (see the next section). The gain of the v1.8 experiment (17 to 23 of 25 with detailed specs) was not measured again in the dashboard, where a short command carries less information than a specification.

## Choice of AI in the dashboard: Gemini or Claude (2026-12-24)

`src/server/dashboard-llm.ts`. The user picks the AI per run ("AI sử dụng"); the server never switches from one to the other by itself.

- **Claude** is called through the Claude Code CLI with the user's own login, no API key: the client of the research runs (`src/llm/claude-cli-client.ts`, unchanged), limited to 3 minutes per call. It is offered when `claude` is on PATH; a missing login shows at the first call, with the command that fixes it.
- **Gemini** needs `GEMINI_API_KEY`, as before. An API request without `llm` still means Gemini.
- **Where the choice applies:** writing tests, "AI sinh nâng cao" (its cases keep the same AI when they run), and the AI fallback that looks for a moved element. Demo mode replaces both AIs.
- **API / CLI:** `GET /api/llm`; optional `llm: "gemini" | "claude"` in `POST /api/runs`, `/api/plan`, `/api/product-gen`; `npm run run:command -- … --llm claude`. The report's reproduce command names the AI. It does not contain the test account.
- **Raw answers of dashboard generations** now go to `tmp/dashboard/generation-runs/` (git-ignored) instead of `data/generation-runs/`: they are not research records and may hold the test account.
- **Tests:** `tests/unit/dashboard-llm.test.ts`, plus cases in `dashboard-api`, `dashboard-runner`, `product-gen-ai-path`, `report-v2`.
- **Real call:** one, approved by the author, on 2026-12-24 from the UI ("AI sinh test", demo site, counter command with the expected values, demo account).
  - `claude-opus-5-6` answered in 14 s (7,047 tokens). It wrote 4 tests; all were accepted and passed on the clean demo site. All four check `#counter-value`.
  - Report `reports/ab3596b6-847a-4144-a450-547266e8eea8` (git-ignored). This is one product check, not research data.
  - Test names came back in English for a Vietnamese command; the RQ1 prompt is frozen and does not set the language.
- **Real call, "AI sinh nâng cao":** one (two were approved), 2026-12-24, from the UI on the demo site without an account.
  - `claude-opus-5-6` answered in 32 s and proposed 8 cases, named in Vietnamese; the validator accepted all 8, so no repair call was made. With the 4 rule-based cases, 12 of 12 passed on the clean demo site (no AI call while running). Report `reports/9bbec5e7-9ccc-4e80-8e8e-53b88518493b` (git-ignored). A product check, not research data.
  - All 8 are failing-login cases checked on `#error-message`; none uses a displayed value, because this mode does not log in.
  - The model noted that the site map lists the observed error text but not the container that showed it; it chose `#error-message` by its name.
- **Not verified:** a real call to find a moved element from the dashboard.

## One-command start (2026-12-24)

- **`npm start`** (`src/server/start.ts`, or `start.cmd` at the repo root): checks the installation, builds the UI, serves UI and API from one process on port 3001 (`PORT` changes it), opens the browser. It listens on 127.0.0.1 only.
- Started twice, it opens the running one. A port used by another program stops it with a message.
- `src/server/app.ts` serves `src/server/public/dist` at `/` when it exists, else a page that says how to build it. `npm run dashboard` does not rebuild the UI, so port 3001 may then show an older build.
- `src/main.ts` and `npm run dev` were removed: they only opened the database and exited.
- **Tests:** `tests/unit/dashboard-start.test.ts` (the checks before starting). The start itself was run by hand on Windows only.

## Phase-1 wrapper: quiet-machine guard ("máy đang rảnh")

`tools/research/run-phase1.js` refuses the `generate`, `defects-baseline` and `defects-full-agent` stages (exit 6, no override flag) when other node, jest, vite or Playwright-browser processes are running, and prints them.
- Not counted: the wrapper itself, its ancestors (npm / shell) and its descendants.
- The desktop Chrome / Edge is not counted.
- Tests: `tools/research/test/run-phase1.test.js`.

## Timeout facts (2026-11-18)

- `tests/e2e/mutation-e2e.test.ts:31` hard-codes `timeoutMs: 1500, retryCount: 1`.
  - On 2026-11-18 its clean-page check failed once in a full `npm test`: a `click('#login-btn')` timed out at 1500 ms while the element was present.
  - It passed 3/3 when run alone, and in the next full run.
- **The RQ2 / RQ3 harnesses use other values:**
  - `npm run mutations` and `npm run defects` default to `timeoutMs` 3000 (`--timeout`);
  - `retryCount` is the `ExperimentRunner` default of 3;
  - the runner's own default timeout is 30 000 ms.
- **Recorded results:**
  - The 46 result JSON files under `reports/mutations`, `reports/defects` and `reports/sensitivity*` contain no "Timeout" / "timed out" text.
  - All 124 RQ2 control records are PASS.
  - Their `failureKind` field is only `'step' | 'assertion' | null` by construction (`src/mutations/mutation-metrics.ts`, `src/defects/defect-metrics.ts`). The records keep no error messages, so a timeout cannot be told apart from another step failure. "0 timeout records" is therefore not evidence of 0 timeouts.
- `TestEvaluator.classifyFailure` (`src/evaluator/evaluator.ts:38`) does classify Playwright messages such as "locator.click: Timeout 3000ms exceeded" as `timeout` (lower-cased `includes('timeout')`; tests in `tests/unit/evaluator.test.ts:123-124`). That classification is not stored in the RQ2 / RQ3 matrix records.
