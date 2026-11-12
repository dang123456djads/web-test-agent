---
id: T-G3-product-gen-ai-path
title: Stub-based tests for the dashboard AI generation path in src/server/product-gen-api.ts (tests only)
goal: >
  A new unit test file web-test-agent/tests/unit/product-gen-ai-path.test.ts covers the "AI sinh nâng cao" path of
  registerProductGenRoutes with injected stubs (crawl, generate, createLlm, startRun): no real LLM, no browser, no
  network. It must pin down how mode 'ai' vs 'heuristic' becomes the run's plan mode, the plan source and the objective.
  No other file changes.
context_files:
  - web-test-agent/src/server/product-gen-api.ts
  - web-test-agent/tests/unit/product-gen-api.test.ts
  - web-test-agent/src/product-gen/generate.ts
  - web-test-agent/src/llm/types.ts
  - tools/orchestrator/smoke/check-test-quality.js
  - tools/orchestrator/smoke/check-mutant.js
allowed_paths:
  - web-test-agent/tests/unit/product-gen-ai-path.test.ts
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
  - node tools/orchestrator/smoke/check-test-quality.js --base-ref main --new web-test-agent/tests/unit/product-gen-ai-path.test.ts --target src/server/product-gen-api.ts --min-tests 4
  - node tools/orchestrator/smoke/check-mutant.js --file src/server/product-gen-api.ts --find "job.mode === 'ai' ? 'generate' : 'library'" --replace "job.mode === 'ai' ? 'library' : 'generate'" --test tests/unit/product-gen-ai-path.test.ts
  - node tools/orchestrator/smoke/check-mutant.js --file src/server/product-gen-api.ts --find "source: job.mode === 'ai' ? 'generate' : 'heuristic'" --replace "source: job.mode === 'ai' ? 'heuristic' : 'generate'" --test tests/unit/product-gen-ai-path.test.ts
  - cd web-test-agent && npx jest tests/unit/product-gen-ai-path.test.ts tests/unit/product-gen-api.test.ts
setup:
  - npm ci --prefix web-test-agent
max_minutes: 12
max_attempts: 1
model: gemini-4-argon-high
---
Write ONE new file: web-test-agent/tests/unit/product-gen-ai-path.test.ts (Jest + ts-jest, TypeScript). Follow how
tests/unit/product-gen-api.test.ts builds an Express app and calls registerProductGenRoutes(app, deps) with injected
deps. Use ONLY stubs: a fake crawl returning a small hand-made site map, a fake generate returning a hand-made result
with accepted cases (read the types in src/product-gen/generate.ts), createLlm returning a stub LLMClient object (or
null), and a startRun spy that records its arguments (runId, url, objective, mode, options) and resolves. No real LLM,
no browser, no network, no API key, no env vars, nothing written outside a temp folder.

At least 4 tests with real assertions:
- POST /api/product-gen with mode 'ai' and createLlm returning null -> HTTP 400 with the "Chưa cấu hình LLM" message;
  startRun is never called;
- mode 'ai' with a stub LLM: the job's generate stub receives that same LLM object in its options; after the job is
  done, POST /api/product-gen/:id/run -> startRun is called with plan mode 'generate', the plan's source 'generate',
  and an objective starting with 'AI sinh nâng cao'; the 202 JSON has mode 'generate';
- the same flow with mode 'heuristic' -> plan mode 'library', source 'heuristic', objective starting with
  'Tự sinh (heuristic)';
- mode other than 'heuristic' / 'ai' -> HTTP 400.
Your file must FAIL if line 220 swaps 'generate'/'library' and if line 225 swaps 'generate'/'heuristic' (the
orchestrator checks both mutants). Assert what the code ACTUALLY does; no .skip/.only/.todo, no empty tests, no
expect(true). You cannot run commands; the orchestrator runs jest and the checkers.
