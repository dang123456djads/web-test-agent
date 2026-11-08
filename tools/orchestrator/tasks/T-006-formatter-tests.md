---
id: T-006-formatter-tests
title: Unit tests for src/generator/formatter.ts (tests only)
goal: >
  A new unit test file web-test-agent/tests/unit/formatter.test.ts covers formatTestCase and
  formatReplayResult of web-test-agent/src/generator/formatter.ts, including every branch
  (with and without preconditions, steps, assertions, locators, errors), with assertions on
  the exact output text. No other file changes.
context_files:
  - web-test-agent/src/generator/formatter.ts
  - web-test-agent/src/generator/types.ts
  - web-test-agent/tests/unit/test-generator.test.ts
  - tools/orchestrator/smoke/check-test-quality.js
  - tools/orchestrator/smoke/check-coverage.js
allowed_paths:
  - web-test-agent/tests/unit/formatter.test.ts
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
  - node tools/orchestrator/smoke/check-test-quality.js --base-ref auto/20261108 --new web-test-agent/tests/unit/formatter.test.ts --target src/generator/formatter.ts --min-tests 6
  - node tools/orchestrator/smoke/check-coverage.js --test tests/unit/formatter.test.ts --target src/generator/formatter.ts --min-lines 95 --min-branches 85
  - cd web-test-agent && npx jest tests/unit/formatter.test.ts tests/unit/test-generator.test.ts
setup:
  - npm ci --prefix web-test-agent
max_minutes: 8
max_attempts: 2
model: gemini-3.8-flash-high
---
Write ONE new file: web-test-agent/tests/unit/formatter.test.ts (Jest + ts-jest, TypeScript, same style as
tests/unit/test-generator.test.ts). Import from '../../src/generator/formatter'. Do not change any other file.

Cover, with at least 6 tests:
- formatTestCase: a test case WITH preconditions, steps (one step with expectedOutcome, one without
  expectedOutcome using locator, one without locator using targetDescription) and assertions;
  and one WITHOUT preconditions, with zero steps ("(no steps)") and zero assertions ("(none)").
  Check the exact lines that the function produces (header, sections, numbering, metadata lines).
- formatReplayResult: passed and failed steps (✓ / ✗), with and without locator and error, a result with
  assertions (passed and failed, with and without error), one with no assertions (no "ASSERTION RESULTS:"
  section), and one with result.error set ("Error: …").
Rules:
- Every test has real expect(...) assertions on the returned string (toContain / toBe / line arrays).
- No .skip, .only, .todo, no empty tests, no expect(true)-style assertions.
- Build the input objects to satisfy the TypeScript types in src/generator/types.ts (cast with `as`
  only where a field is irrelevant).
- Assert what the code ACTUALLY does (read formatter.ts); do not change the code to fit a test.
- You cannot run commands. The orchestrator runs: the two checkers in tools/orchestrator/smoke/ (read them),
  then jest. Required: lines >= 95% and branches >= 85% of formatter.ts from this file alone.

End your response with: files changed; what you could NOT verify; risks.
