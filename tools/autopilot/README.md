# tools/autopilot – bounded unattended driver for ai-mailbox (contract: ai-mailbox/PLAN.md)

- `node tools/autopilot/driver.js --once | --watch`: per cycle STOP -> exit; lowest-numbered prompt in
  `ai-mailbox/to-claude-code/` without a report; first line `CLASS: SAFE` runs, `CLASS: APPROVAL:<name>` runs once
  per token `D:\secrets\autopilot-approvals\<name>.token` (deleted on use), anything else gets a `BLOCKED:` report.
  `--watch` polls every 60 s; an idle cycle spawns nothing.
- Limits (`ai-mailbox/STATUS.json`): 3 consecutive runs until `node tools/autopilot/ack.js`; 6 runs per 24 h;
  busy-machine guard of `tools/research/run-phase1.js`; 30 min per run (process-tree kill); no report -> fallback report.
- The run gets a FIXED instruction and `claude -p … --permission-mode acceptEdits --permission-prompts none
  --max-budget-usd 5 --allowedTools … --disallowedTools …` (flags from `claude --help` 2.1.292; it has no
  `--max-turns`). Key-like strings are scrubbed from `driver.log`, run logs and fallback reports.
- `node tools/autopilot/probe-job.js`: Gemini READY detector (probe-gemini.js, n=2) -> one line in
  `ai-mailbox/status/probe-log.txt`; at most 2 probes per 24 h; no Claude involved.
- Tests (fake claude, no model call): `node --test tools/autopilot/test/autopilot.test.js`.

Registration (PowerShell, run by the user; nothing here registers itself):

```
$a = New-ScheduledTaskAction -Execute "powershell.exe" -Argument '-NoProfile -WindowStyle Hidden -Command "Set-Location D:\NCKH_TestWeb; node tools\autopilot\driver.js --watch"'
Register-ScheduledTask -TaskName "NCKH-autopilot-driver" -Action $a -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME) -Settings (New-ScheduledTaskSettingsSet -Hidden -ExecutionTimeLimit (New-TimeSpan -Hours 12))

$p = New-ScheduledTaskAction -Execute "powershell.exe" -Argument '-NoProfile -WindowStyle Hidden -Command "Set-Location D:\NCKH_TestWeb; node tools\autopilot\probe-job.js"'
Register-ScheduledTask -TaskName "NCKH-autopilot-probe" -Action $p -Trigger @((New-ScheduledTaskTrigger -Daily -At 07:00), (New-ScheduledTaskTrigger -Daily -At 15:00)) -Settings (New-ScheduledTaskSettingsSet -Hidden)
```

Stop everything: create `ai-mailbox/STOP`; remove with `Unregister-ScheduledTask -TaskName NCKH-autopilot-driver` (and `-probe`).
