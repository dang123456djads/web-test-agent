---
id: T-007-log-stream-tests-r1
title: Revise test 7 of tests/unit/log-stream.test.ts so it really checks the hook guard
goal: >
  In web-test-agent/tests/unit/log-stream.test.ts, the test named "covers re-hooking idempotent guard and
  completeRun without active clients" proves that calling hookStdout() a second time does NOT install a
  second stdout wrapper: one JSON log line written after the second call is buffered exactly ONCE. The
  file's tests then fail when the guard line "if (this.hooked) return;" is removed from log-stream.ts.
context_files:
  - web-test-agent/tests/unit/log-stream.test.ts
  - web-test-agent/src/server/log-stream.ts
  - tools/orchestrator/smoke/check-mutant.js
  - tools/orchestrator/smoke/check-test-quality.js
allowed_paths:
  - web-test-agent/tests/unit/log-stream.test.ts
forbidden_paths:
  - web-test-agent/src/**
  - tools/**
  - CLAUDE.md
  - web-test-agent/experiments/**
  - web-test-agent/data/**
  - web-test-agent/reports/**
  - web-test-agent/docs/**
  - web-test-agent/package.json
  - web-test-agent/package-lock.json
acceptance:
  - node tools/orchestrator/smoke/check-test-quality.js --base-ref rev/T-007-r1-base --existing web-test-agent/tests/unit/log-stream.test.ts --target src/server/log-stream.ts
  - node tools/orchestrator/smoke/check-mutant.js --file src/server/log-stream.ts --find "if (this.hooked) return;" --replace "" --test tests/unit/log-stream.test.ts
  - node tools/orchestrator/smoke/check-coverage.js --test tests/unit/log-stream.test.ts --target src/server/log-stream.ts --min-lines 90 --min-branches 75
  - cd web-test-agent && npx jest tests/unit/log-stream.test.ts tests/unit/dashboard-report-api.test.ts
setup:
  - npm ci --prefix web-test-agent
max_minutes: 8
max_attempts: 2
model: gemini-3.8-flash-high
---
This is a revision. The review of the previous attempt found ONE problem, in the last test of
web-test-agent/tests/unit/log-stream.test.ts ("covers re-hooking idempotent guard and completeRun without
active clients"): it calls (logStreamManager as any).hookStdout() again and only asserts
(logStreamManager as any).hooked === true. That is true whether or not the guard works, so the test passes
even when "if (this.hooked) return;" is deleted from src/server/log-stream.ts (verified: 7/7 pass with the
guard removed).

Change ONLY that test (keep its exact name, keep every other test unchanged):
- after calling hookStdout() a second time, set an active run with a fresh runId, write ONE JSON line with a
  "module" field via process.stdout.write, then register a fake client for that runId and assert that the
  replay contains that entry exactly once (e.g. count the replayed frames whose msg equals the line's msg is 1).
  Without the guard, a second wrapper would buffer the same line twice, and this assertion must catch it.
- set the active run back to null at the end of the test.
- keep the existing completeRun-without-clients assertions of that test.
- you may drop the assertion on the private `hooked` field.

Rules: no .skip/.only/.todo, no empty tests, no expect(true)-style checks, no fewer assertions in the file than
before, no test removed or renamed, do not change src/. You cannot run commands; the orchestrator runs the
checkers in tools/orchestrator/smoke/ (read check-mutant.js: it deletes the guard line and requires this test
file to FAIL), then jest.

End your response with: files changed; what you could NOT verify; risks.
