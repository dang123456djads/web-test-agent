---
id: T-G6-scratch-report
title: Report - keep / delete / move proposal for web-test-agent/scratch/*.ts (report only, no deletion)
goal: >
  A Markdown table in tools/orchestrator/reports/G6-scratch.md with one row per web-test-agent/scratch/*.ts file and a keep / delete / move proposal with a reason. Nothing is deleted or moved.
context_files:
  - web-test-agent/scratch/
  - web-test-agent/tsconfig.json
  - web-test-agent/package.json
  - web-test-agent/docs/IMPLEMENTATION-STATUS.md
allowed_paths:
  - tools/orchestrator/reports/G6-scratch.md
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
  - node tools/orchestrator/smoke/check-report-items.js --report tools/orchestrator/reports/G6-scratch.md --words keep,delete,move --dir web-test-agent/scratch --ext .ts
max_minutes: 12
max_attempts: 1
model: gemini-4-argon-high
---
Read every file in web-test-agent/scratch/*.ts (they are outside tsconfig "include": src/**, so tsc does not check them).
Write tools/orchestrator/reports/G6-scratch.md: a short intro, then a table | file | proposal | reason |, one row per .ts
file, proposal exactly one of keep / delete / move. "move" means: it should live under scripts/ or tests/ (say where).
Flag every script that makes a real LLM / network call or writes into data/, experiments/ or reports/ (say which) - those
must never be run casually. Do not delete or move anything; this is a proposal for the author.

Rules for every report line: name the item exactly as written in the source, then the verdict word, then a concrete
reason of at least one sentence (what you read, where). Do not invent facts; when you could not check something,
say so on that line. Do not change any other file. You cannot run commands; the orchestrator runs the checker above.
End your response with: files changed; what you could NOT verify.
