# agy-bridge: bounded mailbox bridge to Antigravity (class-G tasks only)

A thin layer over `tools/orchestrator` (worktree, scrubbed env, forbidden paths, frozen hashes, main-checkout
guard, acceptance commands, team-agy adapter). It never merges or pushes. GREEN/RED is the orchestrator's
verdict (PASS/REJECT), never the agent's words. The mailbox (`mailbox/`) is untracked.

- Task: the orchestrator task schema as JSON, plus `"bridge": {"class": "G", "teamTest"?, "fixRounds"?}` (see `examples/`).
- Run tasks: `node tools/agy-bridge/bridge.js serve [--once] [--new-session]`, one task at a time.
- Supervisor side: MCP tools `submit_task`, `get_report`, `list_tasks` (`mcp-server.js`), or the CLI
  `submit | status | next | report <id> | stop`.
- Limits (defaults, can only be lowered): 5 tasks and 1,000,000 tokens per session, at most 300,000 per task,
  2 fix rounds, 20 min wall clock per task.
- Gates: STOP file (checked before every task, agent call and test call), the busy-machine guard, allowed
  paths that touch always-forbidden or frozen paths, non-G tasks, and any `.env`/key text are all refused.
- Report: JSON of at most 60 lines with id, status GREEN|RED|STOPPED, verify, diffStat, deniedActions,
  tokensUsed, roundsUsed, summary (at most 10 lines) and log (the full verdict.json).

## Supervisor protocol

```
rounds = 0
loop while rounds < 5:
  r = get_report()                       # poll; one call returns at once
  if r is empty: wait and poll again
  rounds += 1
  if r.status == GREEN: submit the next planned task, or stop
  if r.status == RED:   at most ONE follow-up task for this id; its goal quotes only lines
                        of r.verify.reasons / r.summary (no new scope); a second RED -> stop
  if r.status == STOPPED or a cap is named: stop and ask the user
end: write a short summary (tasks, statuses, branches to review, tokens used) and stop.
```

Never merge a `task/<id>` branch: show the diff and the report to the user and wait for their explicit message.
Remove `mailbox/STOP` by hand to resume after a stop.
