---
id: T-009-healing-memory-tests
title: Unit tests for src/healing/healing-memory.ts (tests only)
goal: >
  A new unit test file web-test-agent/tests/unit/healing-memory.test.ts covers HealingMemory of
  web-test-agent/src/healing/healing-memory.ts (lookup, recordHealed with every strategy mapping, clear, and the
  error paths) using an injected fake LocatorMemory, with exact assertions on what is passed to the memory.
  No other file changes.
context_files:
  - web-test-agent/src/healing/healing-memory.ts
  - web-test-agent/src/memory/locator-memory.ts
  - web-test-agent/src/healing/types.ts
  - web-test-agent/tests/unit/healing.test.ts
  - tools/orchestrator/smoke/check-test-quality.js
  - tools/orchestrator/smoke/check-coverage.js
  - tools/orchestrator/smoke/check-mutant.js
allowed_paths:
  - web-test-agent/tests/unit/healing-memory.test.ts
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
  - node tools/orchestrator/smoke/check-test-quality.js --base-ref auto/20261108-2 --new web-test-agent/tests/unit/healing-memory.test.ts --target src/healing/healing-memory.ts --min-tests 6
  - node tools/orchestrator/smoke/check-coverage.js --test tests/unit/healing-memory.test.ts --target src/healing/healing-memory.ts --min-lines 95 --min-branches 90
  - node tools/orchestrator/smoke/check-mutant.js --file src/healing/healing-memory.ts --find "mappedStrategy = 'role';" --replace "mappedStrategy = 'css';" --test tests/unit/healing-memory.test.ts
  - cd web-test-agent && npx jest tests/unit/healing-memory.test.ts tests/unit/healing.test.ts tests/unit/healing-strategy.test.ts
setup:
  - npm ci --prefix web-test-agent
max_minutes: 8
max_attempts: 2
model: gemini-3.8-flash-high
---
Write ONE new file: web-test-agent/tests/unit/healing-memory.test.ts (Jest + ts-jest, TypeScript). Import
{ HealingMemory } from '../../src/healing/healing-memory'. Do not change any other file and do not change src/.

Use a hand-written fake for LocatorMemory, passed to the constructor: an object with lookup(url, target),
recordFailure(url, target, locator), recordSuccess(url, target, locator, strategy) and clear(), recording every
call; cast it with `as unknown as LocatorMemory` (import type { LocatorMemory } from '../../src/memory/locator-memory').
Do NOT use the real SQLite memory and do not touch data/.

Cover, with at least 6 tests and exact assertions on the recorded calls and return values:
- lookup: returns null when the memory has no entry; returns the stored locator; returns null when the stored
  locator equals the failed one (also when they differ only by surrounding whitespace); returns null (does not
  throw) when the memory's lookup throws.
- recordHealed: calls recordFailure with the trimmed failed locator only when it is non-empty (not for '' or
  '   '); calls recordSuccess with the trimmed healed locator and the mapped strategy:
  'llm' for strategy 'llm_fallback' (whatever the locator), 'id' for '#x', 'role' for a locator containing
  'role=', 'text' for 'text=', 'aria_label' for 'aria-label', 'placeholder' for 'placeholder', 'css' otherwise.
  Use one test per mapping or a table-driven test (it.each is fine) with exact expected strategies.
  (The orchestrator turns the 'role' mapping into 'css' and requires your file to FAIL on that mutant.)
- recordHealed does not throw when the memory throws.
- clear() calls the memory's clear().
Read src/healing/types.ts for the HealingStrategy values. Rules: every test has real expect(...) assertions;
no .skip/.only/.todo, empty tests or expect(true)-style checks; assert what the code ACTUALLY does; do not change
the code to fit a test. You cannot run commands; the orchestrator runs the checkers in tools/orchestrator/smoke/
(read them) and jest. Required: lines >= 95% and branches >= 90% of healing-memory.ts from this file alone.

End your response with: files changed; what you could NOT verify; risks.
