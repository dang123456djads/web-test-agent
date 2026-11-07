# Backlog

Seeded on 2026-11-08 from items that exist in this repository (checked with `git grep`, `git log`
and the frozen-hash table). None of the files listed for Antigravity is frozen: `node tools/check-frozen.js`
lists 22 files, and none of `web-test-agent/README.md`, `src/mutations/suite-builder.ts`,
`experiments/mutations/mutation-suite.json`, `experiments/scenarios/*.json` or a new `docs/` file is
among them.

Owners: **antigravity** = delegated through `tools/orchestrator` (agy, model gemini-3.8-flash-high),
verified independently, never merged without the author's approval. **claude-code** = done here.
**blocked-on-me** = needs the author.

| id | title | owner | acceptance command(s) | depends-on | status |
|---|---|---|---|---|---|
| T-003-readme | Rewrite `web-test-agent/README.md` to match the repo (Gemini, not Claude/Anthropic; real scripts, pipeline, dashboard, safety, docs) | antigravity | `node tools/orchestrator/smoke/check-readme.js` | – | ran once 2026-11-08: PASS (branch `task/T-003-readme`, not merged); review found 5 content errors the check cannot see → send back |
| T-004-paths | Replace the hard-coded `file:///D:/NCKH_TestWeb/...` start URL with the repo's `{{DEMO_SITE}}` placeholder in `src/mutations/suite-builder.ts:128`, `experiments/mutations/mutation-suite.json`, `experiments/scenarios/login.json`, `experiments/scenarios/mutation.json` | antigravity | `node tools/orchestrator/smoke/check-t004.js`; `cd web-test-agent && npx tsc --noEmit`; `cd web-test-agent && npx jest tests/unit/mutation-catalog.test.ts tests/unit/project-paths.test.ts` | T-003-readme (run order only) | todo |
| T-005-audit | `npm audit` triage report: a new `web-test-agent/docs/` file listing each advisory, severity, direct vs transitive, proposed fix. Read-only, no dependency change | antigravity | to define: the doc exists, every advisory id in `npm audit --json` is listed, `package.json` / lockfile unchanged | – | todo (agy cannot run `npm audit` headless: the orchestrator would have to run it and pass the JSON as context) |
| – | Other `D:/NCKH_TestWeb` hits: `data/generation-runs/*`, `experiments/generated/*`, `experiments/generated-product/*` | claude-code | – | – | won't change: recorded experiment data (CLAUDE.md: do not modify) |
| – | Other hits: `reports/mutations/*` (backslash form, `scenariosPath`) | claude-code | – | – | won't change: protected reports |
| – | Other hits: `scratch/backfill-runs.ts`, `scratch/compare-saved.ts`, `scratch/revalidate-saved.ts` | claude-code | – | – | open: one-off scripts outside `tsconfig` (`include: src/**`), tsc cannot check them; author to decide keep / fix / delete |
| – | Redirect hole in the shared SafetyGuard (main-frame re-check, fixture test) | claude-code | `npx jest tests/e2e/redirect-guard-e2e.test.ts` | – | done `51568e8` |
| – | Reproduce command verified for real with a temp DB (`--db`) | claude-code | `npx jest tests/e2e/reproduce-cli-e2e.test.ts` | – | done `89b7541` |
| – | Exclude hidden / captcha / honeypot fields from site-map forms | claude-code | `npx jest tests/e2e/nonuser-fields-e2e.test.ts` | – | done `b37ba3d` |
| – | Dedupe healing top-3 candidates by element | claude-code | `npx jest tests/unit/healing-candidates.test.ts` | – | done `b37ba3d` |
| – | Dashboard testData and expected-outcome inputs for positive cases | claude-code | `npx jest tests/e2e/positive-case-e2e.test.ts` | – | done `e8a3ddc` |
| – | Ground-truth fixtures for exploration | claude-code | `npx jest tests/e2e/explore-ground-truth-e2e.test.ts` | – | done `f322c9d`, `558cd16` |
| – | RQ3 real generation | blocked-on-me | per `docs/rq3-analysis-plan.md` §9 | new Gemini key, billing decision, independent spec set | blocked |
| – | RQ4 measurement protocol | blocked-on-me | – | advisor | blocked |
| – | Advisor questions (RQ4 protocol, baseline choice, independent specs) | blocked-on-me | – | – | blocked |

Acceptance commands of the done items run from `web-test-agent/`.
