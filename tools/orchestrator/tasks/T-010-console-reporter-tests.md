---
id: T-010-console-reporter-tests
title: Unit tests for src/reporter/console-reporter.ts (tests only)
goal: >
  A new unit test file web-test-agent/tests/unit/console-reporter.test.ts covers ConsoleReporter.render and
  print of web-test-agent/src/reporter/console-reporter.ts, every optional section and badge included, with
  assertions on the exact output lines. No other file changes.
context_files:
  - web-test-agent/src/reporter/console-reporter.ts
  - web-test-agent/src/reporter/types.ts
  - web-test-agent/tests/unit/reporter.test.ts
  - tools/orchestrator/smoke/check-test-quality.js
  - tools/orchestrator/smoke/check-coverage.js
  - tools/orchestrator/smoke/check-mutant.js
allowed_paths:
  - web-test-agent/tests/unit/console-reporter.test.ts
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
  - node tools/orchestrator/smoke/check-test-quality.js --base-ref auto/20261108-2 --new web-test-agent/tests/unit/console-reporter.test.ts --target src/reporter/console-reporter.ts --min-tests 6
  - node tools/orchestrator/smoke/check-coverage.js --test tests/unit/console-reporter.test.ts --target src/reporter/console-reporter.ts --min-lines 98 --min-branches 90
  - node tools/orchestrator/smoke/check-mutant.js --file src/reporter/console-reporter.ts --find "'[FAIL]' : '[SKIP]'" --replace "'[SKIP]' : '[FAIL]'" --test tests/unit/console-reporter.test.ts
  - cd web-test-agent && npx jest tests/unit/console-reporter.test.ts tests/unit/reporter.test.ts
setup:
  - npm ci --prefix web-test-agent
max_minutes: 8
max_attempts: 2
model: gemini-3.8-flash-high
---
Write ONE new file: web-test-agent/tests/unit/console-reporter.test.ts (Jest + ts-jest, TypeScript, same style as
tests/unit/reporter.test.ts). Import { ConsoleReporter } from '../../src/reporter/console-reporter'. Do not change any
other file and do not change src/.

Build Report objects by hand that satisfy src/reporter/types.ts (cast with `as` only for irrelevant fields).
Cover, with at least 6 tests, asserting exact lines of render(report).split('\n'):
- header: 60 '=' divider, "<PROJECT NAME UPPERCASED> – TEST REPORT", Run ID / Started / Finished / Duration lines.
- SUMMARY: totals, "Pass Rate:" and "Failure Rate:" with one decimal, "Flaky Tests:"; the "Healing Rate:" line
  appears ONLY when healingSummary exists with healingAttempts > 0 (test both: absent, attempts 0, attempts > 0 with
  the exact "x.x% (s/a healed)" text).
- TEST RESULTS: section absent when testResults is empty; badges [PASS] / [FAIL] / [SKIP] for passed / failed /
  any other status; " (<flakinessClassification>)" only when set; the "[steps: n, asserts: m]" suffix.
  (The orchestrator swaps the [FAIL]/[SKIP] badges in the code and requires your file to FAIL on that mutant.)
- FAILURES: absent when empty; "Step:", "Locator:", "Target:" lines only when those fields are present (stepOrder 0
  must still print "Step: 0", since the code checks !== undefined); Classification and Message lines.
- FLAKINESS: absent when empty; "[FLAKY]" for classification 'flaky', "[<CLASSIFICATION UPPERCASED>]" otherwise;
  pass/fail rate with one decimal; the Runs line.
- SELF-HEALING: absent when healingAttempts is missing or empty; [HEALED] / [UNHEALED]; "N/A" when healedLocator is
  null; Strategy line with confidence as a percentage (one decimal) only when strategy is set; Details only when
  reason is set.
- print(report) writes render(report) to console.log once (use jest.spyOn(console, 'log') and restore it).
Rules: every test has real expect(...) assertions; no .skip/.only/.todo, empty tests or expect(true)-style checks;
assert what the code ACTUALLY does; do not change the code to fit a test. You cannot run commands; the orchestrator
runs the checkers in tools/orchestrator/smoke/ (read them) and jest. Required: lines >= 98% and branches >= 90% of
console-reporter.ts from this file alone.

End your response with: files changed; what you could NOT verify; risks.
