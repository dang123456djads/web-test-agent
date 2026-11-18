# CLAUDE.md – project memory for D:\NCKH_TestWeb

## 1. Project

- **Research title:** "Nghiên cứu và xây dựng AI Agent hỗ trợ kiểm thử ứng dụng Web" (source: `web-test-agent/README.md`).
  - Vietnamese student research (NCKH). The code lives in `web-test-agent/`.
  - **Paths:** the repo has no root `docs/`. Every `docs/…`, `src/…`, `experiments/…` path below is relative to `web-test-agent/`; `tools/…` and `CLAUDE.md` are at the repo root.
  - **Status map:** `web-test-agent/docs/IMPLEMENTATION-STATUS.md` (status, files, tests and limits of each component). **Provenance notes:** `web-test-agent/docs/PROVENANCE-ADDENDA.md`.
- **Research questions.** Only RQ1–RQ3 are defined in the repo:
  - **RQ1:** requirement-based test-scenario generation by an LLM (`src/generator/requirement-generator.ts`, validated by `requirement-validator.ts`). Prompts and hashes are in `docs/prompts/README.md`.
  - **RQ2:** locator robustness and self-healing under UI/DOM mutations (`docs/ui_mutations.md`, `src/mutations/catalog.ts`). Sensitivity sweeps are in `reports/sensitivity/`.
  - **RQ3:** how well the agent detects seeded functional defects (`docs/seeded_defects.md`, `src/defects/catalog.ts`). Analysis is pre-registered in `docs/rq3-analysis-plan.md` (v1.3).
  - RQ4: does the agent reduce maintenance effort, i.e. time spent and number of manual interventions needed to keep tests working? Measurement protocol: not defined yet.
- **Scope:** controlled web apps only.
  - Targets are the project's `demo-site/` (file://, `allowedFileDirs`) and the origins listed in `docs/origin-allowlist.json`: localhost, 127.0.0.1 and practicetestautomation.com.
  - `allowExternalOverride` stays false.
- **Pipeline:** Planner > Explorer > Test Generator > Grounding > Executor > Observer > Evaluator > Self-Healing > Reporter.
  - Code lives in `src/planner`, `src/explorer` (+ `sitemap/`), `src/generator` and `src/product-gen`, `src/grounding`, `src/executor`, `src/observer`, `src/evaluator`, `src/healing`, `src/reporter` and `src/report-v2`.
  - Supporting code: safety in `src/safety`, dashboard in `src/server` + `web/`.
- **Stack:**
  - TypeScript, Node ≥ 20 (local: v22), Playwright (Chromium), Jest + ts-jest, Zod, better-sqlite3, pino, Express 5 API + React/Vite UI.
  - LLM: **Gemini** via `@google/generative-ai` (`src/llm/gemini-client.ts`, default `gemini-3.6-flash`, env `GEMINI_MODEL`).
  - `web-test-agent/README.md` still says Claude/Anthropic and has an old milestone table. That text is outdated.
- **Run** (from `web-test-agent/`):
  - Setup: `npm ci`, `npx playwright install chromium`.
  - Build and check: `npm run build` · `npm run typecheck`.
  - Tests: `npm test` (Jest; each test file gets its own temp SQLite DB) · one file: `npx jest tests/unit/<file>.test.ts`.
  - Dashboard: `npm run dashboard` (API :3001) + `npm run web` (Vite :5173) → http://localhost:5173.
  - CLI: `npm run run:command -- --url <url> --command "<lệnh>" --mode library [--db <tmp.db>] [--reports <dir>]`.
  - Also: `npm run explore -- --url <url>` · `npm run product:generate -- --url <url>`.
  - Orchestrator tests (repo root): `node --test tools/orchestrator/test/orchestrator.test.js`.

## 2. Hard constraints

- **Frozen files.**
  - Every file whose SHA-256 is recorded in `web-test-agent/docs/rq3-analysis-plan.md` §8 (22 effective rows) is frozen: specs, `src/defects/catalog.ts`, `docs/prompts/*`, requirement generator/validator, scoring code, `src/rq3/*`, `src/llm/gemini-client.ts`.
  - Never modify them or the plan itself.
  - Check from the repo root, at the start and end of every task: `node tools/check-frozen.js` (must print `effective rows: 22, mismatches: 0`).
- **Secrets.** Never open, print, log or copy `.env` or any key.
  - To check that a key exists, print only true/false and its length.
- **Safety layer** (`src/safety`, `docs/safety.md`) stays enforced for every feature:
  - origin allowlist (`docs/origin-allowlist.json`);
  - SafetyGuard budgets (actions / LLM calls / time);
  - the action classifier (destructive, payment, account, publish, download);
  - read-only network on sites that are not the project's own;
  - the redirect guard.
  - Exploration and crawling run only on allowlisted origins.
- **LLM.** No real LLM call without the author's explicit approval in chat. Use stubs and mocks otherwise.
  - **Never mock, fabricate or "reconstruct" Gemini output and present it as real.**
- **Git.** No push. No force flags, no `reset --hard`, no `clean`. Never move or delete tags. Commit only when asked.
  - Commit messages end with the `Co-Authored-By` line.
- **Do not modify:**
  - `web-test-agent/data/*.db`, `data/generation-runs/*`;
  - `experiments/specs/*`, `experiments/generated*`;
  - `reports/mutations`, `reports/sensitivity`, `reports/defects`.
  - Records are added, never overwritten. Superseded ones are marked, not deleted.
- **No defect peeking.** Never use `src/defects`, `docs/seeded_defects.md` or the defect catalog to design or tune a generator.
- **No new npm dependencies** unless unavoidable (ask first). Never run installers that change PATH or profiles.

## 3. Working style

- While developing, run only the relevant test file(s). Run **one** full `npm test` per phase, at the end.
  - When a task asks for it, also do a clean-checkout proof (worktree + `npm ci` + tsc + `npm test`, then remove the worktree).
- Reports show **real command output**. Quote errors verbatim. **Stop at a failing step** and report it; do not paper over it.
- If a bug is found in frozen code or during a frozen run, stop, report it with evidence, and do not fix it.
- **Report format.** Per step:
  - what changed (paths), commit hashes, test counts;
  - the key outputs (tables, verdicts);
  - the frozen-hash result;
  - **what is still unverified**.
  Then STOP and wait.
- Tests that need a DB or reports use temp folders (`--db`, `--reports`, `PRODUCT_GEN_OUT_ROOT`). They never write `data/agent.db`.

## 4. Delegation protocol (tools/orchestrator)

> **State (2026-11-12): delegation RESUMED on branch `auto/20261112` with the `team-agy` adapter (author's decision), Claude Code as supervisor.** Workers (agy, model `gemini-4-argon-high`) run only in worktrees; Claude verifies with scripts, reviews, and merges only into `auto/<date>` (never `main` without approval). State: `tools/research/runs/MASTER/` (git-ignored). Backlog: `tools/orchestrator/tasks/MASTER-BACKLOG.md`. Worker runs are paused until the author resumes them (harness anomaly in T-G2, fixed). The `multiagents` tool is not used. The protocol below (single-agent `--agent agy`) still applies; `--agent team-agy` adds roles and fix rounds.

Read `tools/orchestrator/tasks/README.md` and `tools/orchestrator/SAFETY.md` first.

1. Write `tools/orchestrator/tasks/T-<id>.md` from `tasks/TEMPLATE.md`:
   - a narrow `allowed_paths`;
   - `forbidden_paths` for everything else relevant;
   - `acceptance` commands that prove the goal;
   - `max_attempts: 1` for first tries;
   - default `model: gemini-3.8-flash-high`.
   - Always forbidden, whatever the task says: the 22 frozen files and the plan, `.env*`, keys, `.git/**`, `node_modules/**`, `CLAUDE.md`, `tools/check-frozen.js` and `tools/orchestrator/lib/**`.
2. Validate: `node tools/orchestrator/delegate.js --validate tools/orchestrator/tasks/T-<id>.md`. Commit the task file so the tree is clean.
3. Run the SAFETY.md pre-flight checklist: move `.env` out of the project, close other IDE windows, keep the repo untouched during the run.
4. Run: `node tools/orchestrator/delegate.js tools/orchestrator/tasks/T-<id>.md --agent agy`.
   - agy 1.5.1 is at `%USERPROFILE%\.gemini\bin\agy.exe`. It runs with `--print --output-format json --mode accept-edits --sandbox --model <task model>`.
   - Fallbacks: `--agent queue`, or `--agent ide-chat --enable-ide-chat`.
5. **Never trust the agent's own report.** The verdict comes only from the runner's checks:
   - diff scope, frozen hashes, git-ignored leftovers;
   - the main-checkout guard;
   - acceptance commands the runner runs itself.
   **Run the acceptance commands yourself** as well before reporting.
6. Review `git diff <base>..task/T-<id>`. **Show the diff and `tasks/runs/T-<id>/verdict.json` to the author before any merge.**
   - Merges happen only after the author approves. The runner never merges or pushes.
   - Check `verdict.model` (requested vs reported) for a model mismatch.

## 5. What to delegate vs keep

| Delegate to Antigravity (small, well scoped, checkable by tests) | Keep with Claude Code |
|---|---|
| Housekeeping: hard-coded `D:/NCKH_TestWeb` paths, `npm audit` triage | Anything under `src/safety`, the origin policy or the network guard |
| Docs | Anything that touches frozen files |
| UI polish | Research-design decisions |
| Test additions | Anything needing `.env` or a real LLM call |
| Isolated refactors with a clear acceptance command | Merges |

## 6. Language

- Reply to the author in **Vietnamese**.
- Prompts, task files, code, code comments and commit messages are in **English**.
