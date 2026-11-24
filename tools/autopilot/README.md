# tools/autopilot – bounded unattended driver for ai-mailbox (contract: ai-mailbox/PLAN.md)

- `node tools/autopilot/driver.js --once | --watch`: per cycle STOP -> exit; lowest-numbered prompt in
  `ai-mailbox/to-claude-code/` without a report; first line `CLASS: SAFE` runs, `CLASS: APPROVAL:<name>` runs once
  per token `D:\secrets\autopilot-approvals\<name>.token` (deleted on use), anything else gets a `BLOCKED:` report.
- Limits (lower only): $1.5 per run, 3 runs per 24 h, 3 consecutive runs until `node tools/autopilot/ack.js`,
  5 min cooling after a prompt appears (time to delete it or create STOP), 30 min per run, busy-machine guard.
- Isolation: main must be clean; each run works on a new branch `autopilot/NNN` from main HEAD. Afterwards the
  driver checks: not on main, main did not move, `check-frozen` 22/0 with the same addendum line, no protected
  path changed. Any violation -> `FAILED:` report and `ai-mailbox/STOP`; nothing is deleted; back on main.
- Flags (from `claude --help` 2.1.292, which has no `--max-turns`): `-p <fixed instruction> --permission-mode
  acceptEdits --permission-prompts none --max-budget-usd 1.5 --allowedTools … --disallowedTools …` (git push/merge/
  reset/clean, force flags, recursive deletes, node -e/--eval/-p/--input-type, secrets, web).
- Residual risk: Write plus node can still execute arbitrary code at user level (write a .js file, then run node).
  The real controls are a narrow `CLASS: SAFE`, the post-run checks, the branch isolation, the budget, and STOP.
- `node tools/autopilot/probe-job.js`: Gemini READY detector (probe-gemini.js, n=2), one line in
  `ai-mailbox/status/probe-log.txt`, at most 2 probes per 24 h, no Claude involved.
- Tests (fake claude, no model call): `node --test tools/autopilot/test/autopilot.test.js`.

Registration (PowerShell, run by the user; nothing here registers itself):

```
$a = New-ScheduledTaskAction -Execute "powershell.exe" -Argument '-NoProfile -WindowStyle Hidden -Command "Set-Location D:\NCKH_TestWeb; node tools\autopilot\driver.js --watch"'
Register-ScheduledTask -TaskName "NCKH-autopilot-driver" -Action $a -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME) -Settings (New-ScheduledTaskSettingsSet -Hidden -ExecutionTimeLimit (New-TimeSpan -Hours 12))
$p = New-ScheduledTaskAction -Execute "powershell.exe" -Argument '-NoProfile -WindowStyle Hidden -Command "Set-Location D:\NCKH_TestWeb; node tools\autopilot\probe-job.js"'
Register-ScheduledTask -TaskName "NCKH-autopilot-probe" -Action $p -Trigger @((New-ScheduledTaskTrigger -Daily -At 07:00), (New-ScheduledTaskTrigger -Daily -At 15:00)) -Settings (New-ScheduledTaskSettingsSet -Hidden)
```

Stop: create `ai-mailbox/STOP`; remove: `Unregister-ScheduledTask -TaskName NCKH-autopilot-driver` (and `-probe`).
