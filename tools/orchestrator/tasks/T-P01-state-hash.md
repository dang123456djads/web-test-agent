---
id: T-P01-state-hash
title: Pilot - unit tests for src/explorer/state-hash.ts (tests only)
goal: >
  A new unit test file web-test-agent/tests/unit/state-hash.test.ts pins down computeStateHash of
  web-test-agent/src/explorer/state-hash.ts: URL normalization (trim + lower case), title trim and default,
  string content trimmed, array content sorted and joined with '|', and the exact SHA-256 payload format.
  No other file changes.
context_files:
  - web-test-agent/src/explorer/state-hash.ts
  - web-test-agent/tests/unit/explorer.test.ts
  - tools/orchestrator/smoke/check-test-quality.js
  - tools/orchestrator/smoke/check-coverage.js
  - tools/orchestrator/smoke/check-mutant.js
allowed_paths:
  - web-test-agent/tests/unit/state-hash.test.ts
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
  - node tools/orchestrator/smoke/check-test-quality.js --base-ref main --new web-test-agent/tests/unit/state-hash.test.ts --target src/explorer/state-hash.ts --min-tests 5
  - node tools/orchestrator/smoke/check-coverage.js --test tests/unit/state-hash.test.ts --target src/explorer/state-hash.ts --min-lines 100 --min-branches 100
  - node tools/orchestrator/smoke/check-mutant.js --file src/explorer/state-hash.ts --find "url.trim().toLowerCase()" --replace "url.trim()" --test tests/unit/state-hash.test.ts
  - cd web-test-agent && npx jest tests/unit/state-hash.test.ts tests/unit/explorer.test.ts
setup:
  - npm ci --prefix web-test-agent
max_minutes: 10
max_attempts: 1
model: gemini-4-argon-high
---
Write ONE new file: web-test-agent/tests/unit/state-hash.test.ts (Jest + ts-jest, TypeScript, same style as
tests/unit/explorer.test.ts). Import { computeStateHash } from '../../src/explorer/state-hash'. Import createHash
from 'crypto' to compute expected values. Do not change any other file and do not change src/.

At least 5 tests with real assertions:
- the result is a 64-character lower-case hex string and equals sha256 of the exact payload
  `url:<normalized url>#title:<trimmed title>#body:<body>` (compute the expected hash in the test);
- URL is trimmed and lower-cased: '  HTTPS://App.Test/Page ' and 'https://app.test/page' give the same hash;
- title is trimmed and defaults to '' (omitting it equals passing '');
- string content is trimmed; array content is sorted and joined with '|' (order of the array does not matter,
  and ['a','b'] equals the string 'a|b');
- different content, title or URL path gives a different hash.
Rules: no .skip/.only/.todo, no empty tests, no expect(true). Assert what the code ACTUALLY does. You cannot run
commands; the orchestrator runs jest and the checkers in tools/orchestrator/smoke/. Required: 100% lines and
branches of state-hash.ts from this file alone, and the file must FAIL if `.toLowerCase()` is removed from the URL
normalization.
