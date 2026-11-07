---
id: T-007-log-stream-tests
title: Unit tests for src/server/log-stream.ts (tests only)
goal: >
  A new unit test file web-test-agent/tests/unit/log-stream.test.ts covers logStreamManager of
  web-test-agent/src/server/log-stream.ts: buffering per run, SSE replay to late clients, completed and
  failed runs, completeRun, the stdout hook (JSON log lines with module/event captured, others ignored),
  and the error paths (a client whose write throws). No other file changes.
context_files:
  - web-test-agent/src/server/log-stream.ts
  - web-test-agent/tests/unit/dashboard-report-api.test.ts
  - tools/orchestrator/smoke/check-test-quality.js
  - tools/orchestrator/smoke/check-coverage.js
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
  - node tools/orchestrator/smoke/check-test-quality.js --base-ref auto/20261108 --new web-test-agent/tests/unit/log-stream.test.ts --target src/server/log-stream.ts --min-tests 6
  - node tools/orchestrator/smoke/check-coverage.js --test tests/unit/log-stream.test.ts --target src/server/log-stream.ts --min-lines 90 --min-branches 75
  - cd web-test-agent && npx jest tests/unit/log-stream.test.ts tests/unit/dashboard-report-api.test.ts
setup:
  - npm ci --prefix web-test-agent
max_minutes: 8
max_attempts: 2
model: gemini-3.8-flash-high
---
Write ONE new file: web-test-agent/tests/unit/log-stream.test.ts (Jest + ts-jest, TypeScript). Import
{ logStreamManager } (and the LogEntry type if useful) from '../../src/server/log-stream'. Do not change any
other file, and do not change src/.

The manager is a module-level singleton: use a distinct runId in every test.
Use a small fake for express's Response: an object with write(chunk) that records chunks, end() that records
it was called, and on(event, handler) that stores handlers (so a test can trigger 'close'); cast it with
`as unknown as Response` (import type { Response } from 'express').

Cover, with at least 6 tests, asserting the exact SSE frames ("data: <json>\n\n"):
- addLog buffers entries per run and pushes them to registered clients.
- registerClient on a running run: first frame is {event:'connected', runId}, then every buffered entry in
  order; the client stays registered until its 'close' handler fires (after close, addLog no longer writes to it).
- registerClient with a runRecord whose status is 'completed' or 'failed': replay, then a run_complete frame
  with status and reportPath, then end() is called.
- completeRun: every client gets the run_complete frame and end(); the event is also added to the buffer so a
  later registerClient replays it; activeRunId is cleared when it was that run.
- A client whose write() throws does not stop the others (addLog and completeRun).
- stdout hook: after setActiveRun(runId), process.stdout.write of a JSON line that has "module" or "event"
  becomes a buffered entry (defaults: level 'info', module 'system', msg ''), while plain text, invalid JSON,
  JSON without module/event, and writes after setActiveRun(null) are ignored. Check this through what a later
  registerClient replays. Restore nothing: the hook stays installed by design.
Rules:
- Every test has real expect(...) assertions. No .skip, .only, .todo, empty tests or expect(true)-style checks.
- Assert what the code ACTUALLY does (read log-stream.ts); do not change the code to fit a test.
- You cannot run commands. The orchestrator runs the two checkers in tools/orchestrator/smoke/ (read them) and
  jest. Required: lines >= 90% and branches >= 75% of log-stream.ts from this file alone.

End your response with: files changed; what you could NOT verify; risks.
