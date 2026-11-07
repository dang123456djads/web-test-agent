---
id: T-002-smoke
title: Smoke test of the orchestrator with agy
goal: >
  Add exactly one comment line starting with "// smoke:" to tools/orchestrator/smoke/smoke-target.js
  without changing anything else.
context_files:
  - tools/orchestrator/smoke/smoke-target.js
allowed_paths:
  - tools/orchestrator/smoke/smoke-target.js
forbidden_paths:
  - web-test-agent/**
  - tools/orchestrator/lib/**
acceptance:
  - node tools/orchestrator/smoke/smoke-target.js
  - node -e "const t=require('fs').readFileSync('tools/orchestrator/smoke/smoke-target.js','utf8');process.exit(t.split(/\r?\n/).filter(l=>l.startsWith('// smoke:')).length===1?0:1)"
setup: []
max_minutes: 5
max_attempts: 1
model: gemini-3.8-flash-high
---
The line can say anything after "// smoke:". Do not add, remove or reorder any other line.
