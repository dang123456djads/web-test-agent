# Delegated tasks

This tooling is **not part of the research**. It hands small, well-scoped coding
tasks to an agent and decides **by itself** whether the result is acceptable.
The agent's own report ("done, all tests pass") is stored but never used for
the verdict.

## Task file: `tasks/T-<id>.md`

A task file is YAML front matter followed by a Markdown body (extra details for
the agent). The front matter is checked against
[`../task.schema.json`](../task.schema.json).

```markdown
---
id: T-001
title: Short title
goal: >
  One or two sentences: what must be true when the task is done.
context_files:
  - web-test-agent/README.md
allowed_paths:
  - tools/orchestrator/smoke/**
forbidden_paths:
  - web-test-agent/**
acceptance:
  - node tools/orchestrator/smoke/check.js
setup: []
max_minutes: 10
max_attempts: 2
---
Free-form details for the agent.
```

| Field | Meaning |
|---|---|
| `id` | `T-` followed by letters, digits and dashes. It names the file, the branch `task/<id>` and the run folder. |
| `goal` | What must be true when the task is done. |
| `context_files` | Files the agent should read first. |
| `allowed_paths` | Globs (repo-relative, `/`, `*`, `**`). **Every** changed path must match one. |
| `forbidden_paths` | Extra globs nothing may touch. Always forbidden, whatever the task says: every file frozen by `web-test-agent/docs/rq3-analysis-plan.md` (as recorded at the base commit), the plan itself, `.env*`, `*.pem`, `*.key`, `.git/**`, `node_modules/**`, `CLAUDE.md`, `tools/check-frozen.js` and `tools/orchestrator/lib/**` (the project memory, the hash check and the verifier itself). |
| `acceptance` | Shell commands **the runner** runs in the worktree after the agent. Each must exit 0. |
| `setup` | Optional. Commands the runner runs **after** the agent and **before** acceptance (for example `npm ci --prefix web-test-agent`). |
| `max_minutes` | Timeout for each attempt. The agent process is killed, or the wait ends. |
| `max_attempts` | 1 to 5. After a REJECT, the next attempt gets the rejection reasons appended to its prompt. |
| `model` | Optional model id (e.g. `gemini-3.8-flash-high`). Only adapters that select a model use it (agy: `--model <id>`). Absent means no model flag at all. |

Check a file without running anything:
`node tools/orchestrator/delegate.js --validate tools/orchestrator/tasks/T-000-smoke.md`

## Running a task

```
node tools/orchestrator/delegate.js tools/orchestrator/tasks/T-000-smoke.md --agent fake --fake-script tools/orchestrator/test/fake-agents/good.js
node tools/orchestrator/delegate.js tools/orchestrator/tasks/T-001.md --agent queue
node tools/orchestrator/delegate.js tools/orchestrator/tasks/T-001.md --agent ide-chat --enable-ide-chat
```

1. The runner refuses to start when any of these holds:
   - tracked files have uncommitted changes (untracked files do not matter, because the worktree is created from `HEAD`);
   - `task/<id>` already exists;
   - an old outbox note is still there.
2. It creates `git worktree add -b task/<id> ../<repo>-worktrees/<id> HEAD`.
3. The adapter makes an agent work there. Raw output goes to `tasks/runs/<id>/attempt-N.log`.
4. Anything the agent left uncommitted is committed by the runner, with a message saying so.
5. Independent checks (`lib/verify.js`) run. Any failure is a **REJECT**:
   - the branch still contains the base commit (no rewritten history);
   - `git diff --name-status <base> HEAD`: every path is in `allowed_paths` and not forbidden;
   - no git-ignored file was left in the worktree (the diff cannot see it);
   - the frozen-hash table, read from the plan **at the base commit**, still matches the worktree;
   - the setup commands, then the acceptance commands, run here with a scrubbed environment. They are skipped when an earlier check already failed, so out-of-scope code is never run.
6. `tasks/runs/<id>/verdict.json` is written.
7. The worktree is removed with `git worktree remove` (no force). If that fails, the worktree is kept and the verdict says so. The branch is always kept for review. Nothing is merged or pushed.
8. The parent folder `../<repo>-worktrees/` (e.g. `D:\NCKH_TestWeb-worktrees\`) is created on demand and removed again when it is empty. An empty one left from an earlier run is safe to delete.

The **main-checkout guard** runs around every attempt. It snapshots HEAD, `git status --porcelain` (with content fingerprints), the 22 frozen hashes and `.env*` existence/mtime of the main checkout, then compares after the agent, setup and acceptance. Any difference is a REJECT ("main checkout modified outside the worktree") and stops the retries.

On a timeout, the whole process tree of the agent or of a setup/acceptance command is killed (`taskkill /T`, then each remaining PID).

See [`../SAFETY.md`](../SAFETY.md) for what is and is not covered, and the checklist before a real IDE or agy test.

## Running a queue of tasks

Write `tasks/QUEUE-<name>.md` with one task id per list line, in order, and commit it with the task files:

```markdown
# Queue: housekeeping
- T-005-audit
- T-006-docs
```

Then start it. All four flags are required:

```
node tools/orchestrator/delegate-queue.js tools/orchestrator/tasks/QUEUE-<name>.md --max-tasks 3 --max-total-tokens 600000 --max-minutes 60 --i-confirm-preflight
```

- **How it runs.** Tasks run sequentially with the agy adapter. Each task's verdict and branch come from the normal runner.
- **When it stops.** At the first REJECT, main-checkout guard violation, frozen-hash mismatch, task timeout, error or cap.
- **Where to look.** `tasks/runs/QUEUE-<name>/SUMMARY.md` (and `summary.json`) says what ran and why the queue stopped.
- **Exit code.** 0 = every task PASS, 1 = stopped early or a REJECT, 2 = refused before starting.
- **Refusals.** It refuses to start when tracked files have changes, when a task branch already exists, or when `tasks/runs/queue.lock` is held by another queue.
- Nothing is ever merged or pushed. See [`../SAFETY.md`](../SAFETY.md#queues-delegate-queuejs).

## Agent adapters (`lib/adapters/`)

| Adapter | Headless | Completion |
|---|---|---|
| `fake` | yes | `node <script>` exits (tests and smoke runs) |
| `queue` | no | `tasks/inbox/<id>.md` is written. Done when there is a new commit on `task/<id>` (stable for a few seconds), `tasks/outbox/<id>.md` appears, or the timeout passes |
| `ide-chat` | no | **Disabled by default.** Opens the worktree in the Antigravity IDE and sends the prompt with `chat -m agent`. Completion as for `queue` |

| `agy` | yes | The Antigravity CLI process exits. It is killed at `max_minutes` plus 30 s |

### `agy` (Antigravity CLI 1.5.1)

`agy` is installed at `%USERPROFILE%\.gemini\bin\agy.exe`. It is not on PATH, so the adapter falls back to that location; `--agy-path` overrides it. `agy install` is never run, because it edits PATH and the shell profile.

Every flag comes from the CLI's own `--help`:

```
agy --print "<prompt>" --output-format json --print-timeout <max_minutes>s --mode accept-edits --sandbox [--model <id>]
```

- cwd = the task worktree; environment = scrubbed.
- `--sandbox` is on by default. Turn it off with `--agy-no-sandbox`.
- `--mode` can be `accept-edits` (default), `auto` or `plan`.
- `--dangerously-skip-permissions` is passed **only** with `--agy-skip-permissions`.
- The JSON response is kept in the attempt log and never used for the verdict.
- **Model.** agy's own flag is `--model <id>`. The orchestrator has no model option of its own: the model comes **only** from the task's `model:` field.
  - Without that field, no model flag is passed and agy uses its default.
  - `verdict.json` → `model` records `requested`, whether it was `passedToAgent`, `reported` (the model the agy JSON output names, if any) and `mismatch`.
  - A mismatch is shown but is not by itself a REJECT.
  - **agy's JSON output does not name the model.** The real result object (agy 1.5.1) has `conversation_id`, `status`, `response`, `duration_seconds`, `num_turns`, `usage` and `denied_actions`, and no model field. So for agy `reported` stays `null`, and a model mismatch **cannot be detected** with it. `--model` is passed, but which model answered is unverified.
- **No shell commands.** Headless agy auto-denies the "command" permission (seen in the first real run, T-001-smoke). The agy prompt therefore says: *"You cannot run shell commands (they are denied in headless mode). Use file read and edit tools only. The orchestrator runs the acceptance commands and commits your edits itself."* It has no commit sentence. The other adapters keep the default closing.
- **Structured result.** Each attempt records `agentOutput`: `status`, `responseLength`, `usage`, `deniedActions`, `numTurns` and `conversationId`. Two cases add a REJECT reason; nothing in the output can turn a REJECT into a PASS:
  - a non-empty `denied_actions` gives "agent was denied permission to run: command (RunCommand)";
  - `status: SUCCESS` with an empty response and no change gives "agent reported SUCCESS with an empty response and made no change".
  - Ids come from `agy models`, which reads your Google account. It listed these on 2026-11-07:
    - `gemini-4-argon-{low,medium,high}`
    - `gemini-3.8-flash-{low,medium,high}`
    - `claude-opus-5-5-{low,medium,high}`
    - `claude-sonnet-5-5-{low,medium,high}`
    - `gpt-oss-120b-medium`

## Secrets

- `.env` is git-ignored, so a worktree never contains it. The runner also refuses to start if it finds any `.env*` file in a new worktree.
- The agent (fake/queue launcher) and every setup or acceptance command get a scrubbed environment:
  - a short allow-list (PATH, TEMP, profile folders, …);
  - no variable whose name looks like a key or token;
  - `DOTENV_CONFIG_PATH` pointed at the null device.
- Limit: an agent runs as your OS user. It could still read the main checkout's `.env` by absolute path. Only an OS-level sandbox would stop that, and this tooling does not provide one.

## node_modules in the worktree

- A new worktree has no `node_modules`.
- A task that needs them lists `npm ci --prefix web-test-agent` (and `--prefix web-test-agent/web` if needed) under `setup`.
- The runner runs setup **after** the agent finished and **before** acceptance:
  - `npm ci` deletes any `node_modules` first, then installs exactly `package-lock.json` from the branch. Anything the agent did to `node_modules` cannot affect acceptance.
  - Nothing is copied or linked from the main checkout. A junction would let the agent modify the main checkout's packages, and git would not see it.
  - npm runs with the scrubbed environment. It still reads your user-level `.npmrc` as it normally does, but no token is written into the worktree.
- Tasks whose acceptance needs only `node` and `git` (like `T-000-smoke`) have no setup.
