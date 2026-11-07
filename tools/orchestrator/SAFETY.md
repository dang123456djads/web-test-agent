# Orchestrator safety: what is checked and what is not

The orchestrator hands a task to an agent and then decides **by itself** whether
the result is acceptable. This page lists what that independent verification
covers, what it does **not** cover, and what to do before a real IDE test.

It is tooling around the research, not part of it. It never changes
`web-test-agent/src`, `experiments/`, `data/` or the RQ3 plan.

## What is verified (every attempt, independently of the agent's report)

| Check | How | On failure |
|---|---|---|
| Clean start | `git status --porcelain --untracked-files=no` of the main checkout is empty. `task/<id>`, the worktree path and an old outbox note do not exist. | Refused before anything is created |
| No secret in the workspace | A new worktree contains no `.env*` file (git never checks out ignored files). | Refused |
| Scrubbed environment | Agent, setup and acceptance commands get an allow-listed environment. No variable whose name looks like a key or token is passed, and `DOTENV_CONFIG_PATH` points at the null device. | n/a |
| History | The task branch still contains the base commit. | REJECT |
| Diff scope | `git diff --name-status --no-renames <base> HEAD`: every path matches `allowed_paths` and no forbidden glob. Always forbidden: the 22 frozen files (from the plan **at the base commit**), the plan itself, `.env*`, keys (`*.pem`, `*.key`), `.git/**`, `node_modules/**`, `CLAUDE.md`, `tools/check-frozen.js`, `tools/orchestrator/lib/**`. | REJECT. Acceptance is not run, so out-of-scope code is never executed |
| Invisible files | No git-ignored file is left in the worktree (the diff cannot see it). | REJECT |
| Frozen hashes in the worktree | SHA-256 (CRLF → LF) of each frozen file equals the plan's value. | REJECT |
| Acceptance | The runner runs the task's setup and acceptance commands in the worktree. Each must exit 0. | REJECT |
| **Main-checkout guard** | Snapshot before and after each attempt (after acceptance too): HEAD; `git status --porcelain` with a content fingerprint of every listed path; actual hashes of the 22 frozen files; existence and mtime of every `.env*` file (**content never read**). | REJECT: "main checkout modified outside the worktree", with the paths. No further attempt. |
| Timeouts | Agent: `max_minutes` (agy: plus 30 s). Setup and acceptance: per-command timeout. On timeout the **whole process tree** is killed: `taskkill /PID <pid> /T`, then `process.kill` on every PID of the tree still alive. | REJECT |
| No publishing, no destruction | Every git call goes through `lib/git.js`, whose deny-list refuses push, every force flag, `reset --hard`, `clean`, branch and tag deletion. A test scans the sources. | Error |
| Result | Nothing is merged or pushed. The branch is kept for review. The worktree is removed with `git worktree remove` (no force), and its parent folder too when it is empty. | n/a |

## What it does NOT cover

- **The agent runs with your OS user's privileges.** The IDE agent (Antigravity), `agy` and the fake agents can read any file you can. That includes `D:\NCKH_TestWeb\web-test-agent\.env` by absolute path. The guard detects **writes** to the main checkout. It cannot detect a **read**, so a key that was read could leave the machine. Only an OS-level sandbox (another user account, a container, a VM) would prevent that.
- **Network access is unknown and unrestricted.** Nothing here limits what the agent (or `agy`, or the IDE) sends over the network. `agy --sandbox` restricts its terminal; its exact rules are not documented in its help, and they were not tested.
- **The IDE is not scrubbed.** `ide-chat` hands the prompt to an IDE process that may already be running with your full environment. The scrubbed environment only applies to processes the orchestrator starts itself.
- **Writes outside the repository** (your profile, temp folders, other projects) are not watched. The guard only covers the main checkout.
- **Main-checkout guard limits.**
  - Changes to git-ignored files of the main checkout are not seen, except `.env*` metadata. Examples: `data/*.db`, `reports/`, `node_modules/`.
  - Content inside an untracked directory is fingerprinted by name, size and mtime, capped at 5000 entries.
  - Anything else that writes to the repo during an attempt causes a (safe) false REJECT. Examples: you editing a file, the Claude app updating `.claude/`.
- **Acceptance commands are only as good as you write them.** A PASS means: in scope, nothing frozen touched, and these commands exit 0. It does not mean the change is correct or wise. Review the branch.
- **The model that answered is unknown for agy.** agy's JSON output does not name the model: `conversation_id`, `status`, `response`, `usage` and `denied_actions` only. So `verdict.model.reported` stays `null` for agy, and a model mismatch cannot be detected. Only the requested model (`--model`) is known.
- **What was run for real.** `agy` was run for real once (T-001-smoke, 2026-11-08). Headless mode auto-denied the "command" permission, the agent made no change, and agy still printed `"status":"SUCCESS"` with exit 0. The runner rejected it.
  - The agy prompt now forbids shell commands.
  - A denial, or an empty SUCCESS with no change, is an explicit REJECT reason.
  - `ide-chat` has still not been run for real: how `-r` picks a window and whether the IDE agent commits are unverified.

## Pre-flight checklist for a real IDE (or agy) test

1. **Move `.env` out of the project.** For example, move `D:\NCKH_TestWeb\web-test-agent\.env` to a folder outside `D:\NCKH_TestWeb`, and move it back after the test. A file that is not there cannot be read by absolute path.
2. **Close every other IDE window,** so `chat -r` cannot send the task to the wrong workspace. Also close any Antigravity session that has `D:\NCKH_TestWeb` open. Do not edit files in the main checkout while the test runs: the guard would reject.
3. **Commit the task file** (`tools/orchestrator/tasks/T-<id>.md`) so the tree is clean. The runner refuses uncommitted tracked changes. Make sure `task/<id>` does not exist yet.
4. Choose the smallest possible task: one file under `tools/orchestrator/`, as in `T-000-smoke`.
5. Run it:
   - `node tools/orchestrator/delegate.js tools/orchestrator/tasks/T-<id>.md --agent agy`, or
   - `--agent ide-chat --enable-ide-chat`.
   Watch the IDE and approve nothing outside the worktree.
6. With `ide-chat`, close the IDE window of the worktree before the runner removes it. Otherwise the removal (without force) fails and the verdict says so.
7. Afterwards:
   - read `tools/orchestrator/tasks/runs/<id>/verdict.json` and `attempt-*.log`;
   - check `git status` of the main checkout;
   - run the 22-hash check;
   - move `.env` back.

## Queues (`delegate-queue.js`)

A queue runs several tasks **one after another** through the same runner and the agy adapter. Each task gets the full set of independent checks above.

- **Stop rules.** The queue stops at the **first** of:
  - a REJECT (after the task's own `max_attempts`);
  - a main-checkout guard violation;
  - a frozen-hash mismatch;
  - a task timeout;
  - an error;
  - a global cap.
- **Caps.** All three are required, and there is no "unlimited" default: `--max-tasks`, `--max-total-tokens` (the sum of agy `usage.total_tokens`) and `--max-minutes`.
  - A task whose worst case (`max_minutes × max_attempts`) would pass the minutes cap is not started.
  - The token cap is checked after each task. One task can therefore overshoot it by its own usage.
- **Before anything runs**, the queue checks:
  - every task file is valid;
  - the tree has no tracked changes;
  - no `task/<id>` branch exists;
  - no other queue holds `tasks/runs/queue.lock`.
  - It also prints the checklist above (plus "keep the PC awake") and requires `--i-confirm-preflight`.
- **Lock file.** A stale `queue.lock` (left by a killed process) is never removed automatically; delete it by hand once you are sure no queue runs.
- **Output.**
  - Never merges, pushes or edits main: `git merge`, `rebase` and `cherry-pick` are on the git deny-list too.
  - Every task keeps its own branch.
  - `tasks/runs/QUEUE-<name>/summary.json` and `SUMMARY.md` list each task's verdict, reasons, tokens, duration and branch, plus the reason the queue stopped.
- **Not covered:** a queue does not make an agent safer than a single run. Everything in "What it does NOT cover" applies to every task of the queue, for longer.

## Folder notes

- `D:\NCKH_TestWeb-worktrees\` (next to the repository) holds the per-task worktrees.
  - It is created on demand, and the runner removes it again when it is empty.
  - An empty folder left from an earlier run is safe to delete by hand.
  - If it is not empty, a worktree was kept on purpose (removal without force failed). Read that task's verdict before touching it.
- `tools/orchestrator/tasks/runs|inbox|outbox/` are git-ignored local run data.
