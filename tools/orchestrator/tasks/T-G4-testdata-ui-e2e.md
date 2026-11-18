---
id: T-G4-testdata-ui-e2e
title: Browser e2e for the dashboard testData UI (complete a positive generated case through the UI; tests only)
goal: >
  A new e2e test web-test-agent/tests/e2e/testdata-ui-e2e.test.ts drives the real dashboard UI in Chromium
  (Playwright library) against the exported Express app on a random free port with a temp DB: heuristic generation
  on an allowlisted fixture site, then the testData / expected-outcome form of a positive case is filled and
  submitted in the UI, and the result is asserted both in the UI and through the API. No real LLM. No other file changes.
context_files:
  - web-test-agent/web/src/components/GeneratePanel.tsx
  - web-test-agent/src/server/app.ts
  - web-test-agent/src/server/product-gen-api.ts
  - web-test-agent/tests/e2e/positive-case-e2e.test.ts
  - web-test-agent/scripts/ui-screenshots.ts
  - web-test-agent/scripts/ui-shots-complete.ts
  - tools/orchestrator/tasks/context/run-g4-e2e.js
  - tools/orchestrator/smoke/check-mutant.js
allowed_paths:
  - web-test-agent/tests/e2e/testdata-ui-e2e.test.ts
forbidden_paths:
  - web-test-agent/src/**
  - web-test-agent/web/**
  - web-test-agent/scripts/**
  - tools/**
  - CLAUDE.md
  - web-test-agent/experiments/**
  - web-test-agent/data/**
  - web-test-agent/reports/**
  - web-test-agent/docs/**
  - web-test-agent/package.json
  - web-test-agent/package-lock.json
acceptance:
  - node tools/orchestrator/smoke/check-test-quality.js --base-ref main --new web-test-agent/tests/e2e/testdata-ui-e2e.test.ts --target src/server/product-gen-api.ts --min-tests 2
  - node tools/orchestrator/tasks/context/run-g4-e2e.js
  - node tools/orchestrator/tasks/context/run-g4-e2e.js --cwd . -- node tools/orchestrator/smoke/check-mutant.js --jest-config jest.ui-e2e.config.ts --file src/server/product-gen-api.ts --find "job.result.cases[idx] = completed;" --replace "void completed;" --test tests/e2e/testdata-ui-e2e.test.ts
  - node tools/orchestrator/tasks/context/run-g4-e2e.js --cwd . -- node tools/orchestrator/smoke/check-mutant.js --jest-config jest.ui-e2e.config.ts --file src/server/product-gen-api.ts --find "testData: req.body?.testData ?? {}" --replace "testData: {}" --test tests/e2e/testdata-ui-e2e.test.ts
  - cd web-test-agent && npx jest tests/unit/product-gen-api.test.ts
setup:
  - npm ci --prefix web-test-agent
  - npm ci --prefix web-test-agent/web
max_minutes: 15
max_attempts: 1
model: gemini-4-argon-high
---
Write ONE new file: web-test-agent/tests/e2e/testdata-ui-e2e.test.ts (Jest + ts-jest, TypeScript, Playwright LIBRARY
`chromium` like the other tests/e2e files and scripts/ui-screenshots.ts; not @playwright/test).

Environment rules (all required):
- Set process.env DB_PATH to a temp file and PRODUCT_GEN_OUT_ROOT to a temp folder BEFORE importing
  '../../src/server/app' (see scripts/ui-screenshots.ts); import { app } and start it with app.listen(0, '127.0.0.1')
  - a random free port, never 3001 or 5173. Close the server, the browser and remove temp files in afterAll.
- The UI is served from web-test-agent/src/server/public/dist. In beforeAll, if dist/index.html is missing, build it by
  spawning `npm run web:build` in web-test-agent (synchronously, generous timeout). The orchestrator's wrapper
  run-g4-e2e.js builds it before and deletes it after every run.
- Target site: an allowlisted local fixture, exactly as tests/e2e/positive-case-e2e.test.ts or scripts/ui-shots-complete.ts
  do it (read them; use the same site and the same positive form). Heuristic mode only: no LLM, no API key, no env key.
- jest.setTimeout large enough for build + crawl + browser (e.g. 240000).

Flow, at least 2 tests with real assertions:
1. In the UI (GeneratePanel): enter the fixture URL, start "Tự sinh (heuristic, không cần AI)", wait for the result,
   open the positive case that needs test data, fill its testData fields and the expected outcome in the form, submit.
   Assert in the UI that the case is now shown as completed / runnable (read GeneratePanel.tsx for the exact text or
   class), AND via GET /api/product-gen/<jobId> that this case is now runnable and carries the entered test data.
2. Submitting the form without test data shows the server's validation error in the UI and the case stays
   not runnable (API check as above).
Mutation checks (run by the orchestrator, both must make your file FAIL): line `job.result.cases[idx] = completed;`
removed in the complete endpoint of src/server/product-gen-api.ts, and `testData: req.body?.testData ?? {}` replaced
by `testData: {}`. These are SERVER-SIDE mutants: regressions inside the UI code (GeneratePanel.tsx) are NOT covered
by them; do not claim otherwise. No .skip/.only/.todo, no empty tests, no expect(true). Assert what the code ACTUALLY
does. You cannot run commands; the orchestrator runs the wrapper, jest and the checkers.
