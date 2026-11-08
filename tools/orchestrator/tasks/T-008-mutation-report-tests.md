---
id: T-008-mutation-report-tests
title: Unit tests for src/mutations/mutation-report.ts (tests only)
goal: >
  A new unit test file web-test-agent/tests/unit/mutation-report.test.ts covers buildMutationMarkdown and
  writeMutationReport of web-test-agent/src/mutations/mutation-report.ts, every branch included, with
  assertions on the exact Markdown lines; writeMutationReport is exercised only in an OS temp folder.
  No other file changes.
context_files:
  - web-test-agent/src/mutations/mutation-report.ts
  - web-test-agent/src/mutations/mutation-metrics.ts
  - web-test-agent/src/mutations/catalog.ts
  - web-test-agent/src/experiment/grounding-constants.ts
  - web-test-agent/tests/unit/served-model-version.test.ts
  - tools/orchestrator/smoke/check-test-quality.js
  - tools/orchestrator/smoke/check-coverage.js
  - tools/orchestrator/smoke/check-mutant.js
allowed_paths:
  - web-test-agent/tests/unit/mutation-report.test.ts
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
  - node tools/orchestrator/smoke/check-test-quality.js --base-ref auto/20261108-2 --new web-test-agent/tests/unit/mutation-report.test.ts --target src/mutations/mutation-report.ts --min-tests 6
  - node tools/orchestrator/smoke/check-coverage.js --test tests/unit/mutation-report.test.ts --target src/mutations/mutation-report.ts --min-lines 95 --min-branches 85
  - node tools/orchestrator/smoke/check-mutant.js --file src/mutations/mutation-report.ts --find "if (v.total === 0) continue;" --replace "" --test tests/unit/mutation-report.test.ts
  - cd web-test-agent && npx jest tests/unit/mutation-report.test.ts tests/unit/served-model-version.test.ts tests/unit/grounding-constants.test.ts
setup:
  - npm ci --prefix web-test-agent
max_minutes: 8
max_attempts: 2
model: gemini-3.8-flash-high
---
Write ONE new file: web-test-agent/tests/unit/mutation-report.test.ts (Jest + ts-jest, TypeScript, same style as
tests/unit/served-model-version.test.ts). Import from '../../src/mutations/mutation-report'. Do not change any
other file and do not change src/.

Build small, hand-written inputs (2-3 catalog entries, 1-2 metrics objects) that satisfy the types in
src/mutations/mutation-metrics.ts and src/mutations/catalog.ts (cast with `as` only for irrelevant fields).
Cover, with at least 6 tests, asserting exact Markdown lines (split('\n') and toContain / toEqual on lines):
- header lines: Generated, Scenarios, "Mutations: <n> · Repeats: <r>", and "LLM fallback: <model>" vs
  "LLM fallback: disabled (deterministic grounding/healing only)" when llmModel is null.
- the "Grounding constants:" line appears only when groundingConstants is given, and lists only the
  overridden keys (read describeConstants in src/experiment/grounding-constants.ts for the exact text).
- the "LLM served model versions:" line appears only when llmServedModels is non-empty, and a null entry is
  printed as "not reported".
- the summary table row per configuration (recovered/breakingCases with the percentage to 1 decimal, controls,
  unsafe heals, flaky, LLM calls, LLM-error cases, avg ms).
- bucket tables: a bucket with total 0 is NOT printed; a bucket with total > 0 is printed as
  "| <key> | <recovered>/<total> | <rate%> |". (The orchestrator deletes the line "if (v.total === 0) continue;"
  and requires your file to FAIL on that mutant.)
- per-mutation table: outcome symbols PASS / FAIL / flaky / LLM-ERROR / "–" (not_run), the heal strategies in
  parentheses, " ⚠unsafe" when unsafeHeals > 0, "–" when a metrics object has no case for a mutation, and
  "<id> *(control)*" for a control mutation.
- writeMutationReport(input, dir) with dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mutation-report-')):
  returns jsonPath / mdPath named mutation-matrix-<generatedAt with : and . replaced by ->.json/.md, the JSON
  file parses back to the input, the md file equals buildMutationMarkdown(input). Remove the temp dir in
  afterAll/finally. NEVER write under reports/.
Rules: every test has real expect(...) assertions; no .skip/.only/.todo, empty tests or expect(true)-style checks;
assert what the code ACTUALLY does (read mutation-report.ts); do not change the code to fit a test. You cannot run
commands; the orchestrator runs the checkers in tools/orchestrator/smoke/ (read them) and jest. Required: lines >= 95%
and branches >= 85% of mutation-report.ts from this file alone.

End your response with: files changed; what you could NOT verify; risks.
