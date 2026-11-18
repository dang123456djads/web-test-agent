---
id: T-G1-factcheck-report
title: Report - fact-check of README.md and docs/IMPLEMENTATION-STATUS.md against the code (report only)
goal: >
  tools/orchestrator/reports/G1-factcheck.md gives, for every component heading of IMPLEMENTATION-STATUS.md and every section of README.md, a verdict (correct / incorrect / partly / unverifiable) with a file:line reference into the code.
context_files:
  - web-test-agent/docs/IMPLEMENTATION-STATUS.md
  - web-test-agent/README.md
  - web-test-agent/package.json
  - web-test-agent/src/
allowed_paths:
  - tools/orchestrator/reports/G1-factcheck.md
forbidden_paths:
  - web-test-agent/**
  - tools/orchestrator/lib/**
  - tools/orchestrator/smoke/**
  - tools/orchestrator/test/**
  - tools/orchestrator/tasks/**
  - tools/orchestrator/*.js
  - tools/orchestrator/*.md
  - tools/check-frozen.js
  - tools/research/**
  - CLAUDE.md
  - .gitignore
acceptance:
  - node tools/orchestrator/smoke/check-report-items.js --report tools/orchestrator/reports/G1-factcheck.md --words correct,incorrect,partly,unverifiable --headings web-test-agent/docs/IMPLEMENTATION-STATUS.md --level 3 --require-ref
  - node tools/orchestrator/smoke/check-report-items.js --report tools/orchestrator/reports/G1-factcheck.md --words correct,incorrect,partly,unverifiable --headings web-test-agent/README.md --level 2 --require-ref
max_minutes: 12
max_attempts: 1
model: gemini-4-argon-high
---
Check the claims in web-test-agent/docs/IMPLEMENTATION-STATUS.md (every "### " component heading) and in
web-test-agent/README.md (every "## " section heading) against the code under web-test-agent/src and package.json scripts.
Write tools/orchestrator/reports/G1-factcheck.md: one line per heading, starting with the heading text exactly as written
(including any emoji), then the verdict word, then a file:line reference such as src/planner/planner.ts:8 that supports
the verdict, then the reason. Below that, a list of every concrete wrong claim you found (claim, where in the doc, what the
code says, file:line). Report only; do not edit the docs. Result numbers of RQ1-RQ4 are out of scope: do not check or
restate them.

Rules for every report line: name the item exactly as written in the source, then the verdict word, then a concrete
reason of at least one sentence (what you read, where). Do not invent facts; when you could not check something,
say so on that line. Do not change any other file. You cannot run commands; the orchestrator runs the checker above.
End your response with: files changed; what you could NOT verify.
