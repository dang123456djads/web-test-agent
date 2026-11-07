# Controller protocol (autonomous delegation loop)

How Claude Code runs several delegated tasks in one sitting through `tools/orchestrator`, decides on each one, and stops.

Read first:
- `CLAUDE.md`
- `tools/orchestrator/tasks/BACKLOG.md`
- `tools/orchestrator/SAFETY.md`

Everything in SAFETY.md still applies to every task: the verdict comes from the runner's independent checks, never from the agent.

## The loop

```
preflight ─► [ check caps ─► select ─► write task + checker ─► commit ─► run (one agy run) ─► read verdict
               ─► independent review ─► ACCEPT | REVISE | HALT ─► journal ] ─► close
```

1. **Preflight.**
   - Clean tree (no tracked changes); the 22 hashes match (`node tools/check-frozen.js`).
   - No `.env*` except `.env.example` inside the repository; no Antigravity / IDE process.
   - Create `auto/<YYYYMMDD>` from `main` and check it out in the main checkout. The runner bases every worktree on `HEAD`.
   - Create `tools/orchestrator/tasks/runs/CONTROL-<date>/state.json` and `JOURNAL.md`. They are git-ignored, so they may be written at any time. The journal is append-only: every decision, its reason and its evidence.
2. **Check the caps** before every iteration. Stop when any one is reached:
   - iterations;
   - total agy tokens (sum of `agentOutput.usage.total_tokens` over the verdicts);
   - wall-clock minutes;
   - one revision per task at most.
3. **Select** the next **eligible** item from BACKLOG.md. If there is none, derive one from a coverage gap measured by Claude Code itself, and add it to BACKLOG.md with owner `antigravity`.
4. **Write the task and its checker, and commit both on the auto branch.**
   - model `gemini-3.8-flash-high`, `max_attempts: 2`, `max_minutes: 8`;
   - narrow `allowed_paths`;
   - checker scripts live outside the agent's allowed paths (`tools/orchestrator/smoke/`).
5. **Run** `node tools/orchestrator/delegate.js <task> --agent agy`. While it runs, **no tracked file of the main checkout is edited**: the main-checkout guard would reject the task. Journal and state files under `tasks/runs/` are fine.
6. **Read** `verdict.json` only: verdict, reasons, changed files, acceptance exit codes, `mainCheckoutChanges`, frozen result, tokens, duration. Never paste full agent logs.
7. **Review independently.** Use `git diff --stat` and only the relevant parts of the diff. Ask:
   - Does it weaken or fake tests?
   - Does it touch anything unrelated?
   - Does it claim things the code does not do?
   - Do assertions match the real behaviour of the module?
   The agent's closing "files changed / could NOT verify / risks" note is a hint, not evidence.
8. **Decide.**
   - **ACCEPT:** verdict PASS **and** a clean review. Merge the task branch into `auto/<date>` with `git merge --no-ff`, locally only. Never into `main`, never pushed.
   - **REVISE:** concrete, listed corrections in a new task (`T-<id>-r1`), once per task.
   - **HALT:** everything else (see below).
9. **Journal** the decision, its reason, its evidence and the tokens used.
10. **Close.**
   - Run the full orchestrator suite and the repo tests relevant to the merged tasks once.
   - Switch the main checkout back to `main` (clean).
   - Write `CONTROL-<date>/SUMMARY.md`.
   - Run the 22-hash check and `git status --short`.

## Halt conditions (stop the whole loop immediately)

- A REJECT after the task's `max_attempts`, or a REJECT of a revision.
- Any main-checkout guard violation, frozen-hash mismatch (in the verdict or in `node tools/check-frozen.js`, which runs after every iteration), or unexpected tracked change in the main checkout.
- A task outside the eligible classes, or a review that finds the agent changed something unrelated or weakened a test.
- A cap is reached.
- Anything ambiguous: when in doubt, halt and ask the author.

## Eligible task classes

| Class | What | Acceptance must include |
|---|---|---|
| **(a) tests-only additions** | New tests under `web-test-agent/tests/**` for a module with a real coverage gap. Measure the gap with a coverage run first; the agent changes only test files. | `smoke/check-test-quality.js` and `smoke/check-coverage.js`, plus jest on the new file. The quality check rejects: `.skip` / `.only` / `xit` / `.todo`; empty test bodies; tests without assertions; `expect(<literal>)`; fewer assertions or removed tests in an existing file. It requires the new file to be new (so the acceptance **fails before the change**) and to import the target. The coverage check requires a minimum line coverage of the target from that file alone. |
| **(b) mechanical cleanups** | Behaviour-preserving edits whose acceptance is `npx tsc --noEmit` plus the existing tests that cover the touched files (named in the task). | tsc, the named tests, and a checker that pins the behaviour (for example comparing outputs before and after) where meaningful. |

**Not eligible**, whatever the backlog says:
- anything in `src/safety`, the origin policy or the network guard;
- frozen files, `src/rq3`, `src/defects`;
- `experiments/`, `data/`, `reports/`;
- prose or docs tasks;
- anything needing `.env` or a real LLM call;
- research-design decisions.

Such items stay with Claude Code or with the author.

## Every task's Details end with

> End your response with: files changed; what you could NOT verify; risks.

That text is treated as a hint only. It never replaces the runner's checks or the review.
