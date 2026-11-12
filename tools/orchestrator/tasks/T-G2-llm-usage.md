---
id: T-G2-llm-usage
title: Stub-based unit tests for src/report-v2/llm-usage.ts (LLM usage in report v2; tests only)
goal: >
  A new unit test file web-test-agent/tests/unit/llm-usage.test.ts pins down LlmUsageRecorder of
  web-test-agent/src/report-v2/llm-usage.ts with a hand-written stub LLMClient (no real LLM, no network):
  call counting, requested vs served model lists, token sums, error propagation and snapshot isolation.
  No other file changes.
context_files:
  - web-test-agent/src/report-v2/llm-usage.ts
  - web-test-agent/src/report-v2/model.ts
  - web-test-agent/src/llm/types.ts
  - web-test-agent/tests/unit/report-v2.test.ts
  - tools/orchestrator/smoke/check-test-quality.js
  - tools/orchestrator/smoke/check-coverage.js
  - tools/orchestrator/smoke/check-mutant.js
allowed_paths:
  - web-test-agent/tests/unit/llm-usage.test.ts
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
  - node tools/orchestrator/smoke/check-test-quality.js --base-ref main --new web-test-agent/tests/unit/llm-usage.test.ts --target src/report-v2/llm-usage.ts --min-tests 5
  - node tools/orchestrator/smoke/check-coverage.js --test tests/unit/llm-usage.test.ts --target src/report-v2/llm-usage.ts --min-lines 100 --min-branches 90
  - node tools/orchestrator/smoke/check-mutant.js --file src/report-v2/llm-usage.ts --find "res.servedModelVersion ?? res.model" --replace "res.model ?? res.servedModelVersion" --test tests/unit/llm-usage.test.ts
  - cd web-test-agent && npx jest tests/unit/llm-usage.test.ts tests/unit/report-v2.test.ts
setup:
  - npm ci --prefix web-test-agent
max_minutes: 10
max_attempts: 1
model: gemini-4-argon-high
---
Write ONE new file: web-test-agent/tests/unit/llm-usage.test.ts (Jest + ts-jest, TypeScript, same style as
tests/unit/report-v2.test.ts). Import { LlmUsageRecorder } from '../../src/report-v2/llm-usage'. Build a stub
LLMClient by hand (an object with complete() and optionally getEffectiveModel()) that returns canned LLMResponse
objects; read src/llm/types.ts for the exact field names. No real LLM, no network, no API key, no env vars.

At least 5 tests with real assertions on wrapper.complete(...) results and recorder.snapshot():
- calls are counted; input/output/total tokens are summed over several calls; a response without usage adds 0;
- requested model: request.model when set, else inner.getEffectiveModel(), else 'unknown-model'; each listed once;
- served model: servedModelVersion is preferred over model when both are present (the mutant swaps them and
  your file must FAIL on it); model is used when servedModelVersion is absent; nothing is added when both are
  absent; each served model listed once;
- the wrapped complete() returns the inner response unchanged; getEffectiveModel() of the wrapper delegates,
  with 'unknown-model' when the inner client has none;
- when inner.complete rejects, the error propagates, the call is still counted and tokens do not change;
- snapshot() returns copies: mutating a returned snapshot (or its arrays) does not change the next snapshot.
Rules: no .skip/.only/.todo, no empty tests, no expect(true). Assert what the code ACTUALLY does. You cannot run
commands; the orchestrator runs jest and the checkers in tools/orchestrator/smoke/.
