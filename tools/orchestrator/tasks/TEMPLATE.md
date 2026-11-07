---
# Copy to tasks/T-<id>.md, fill in every field, delete these comments if you like
# (lines starting with "#" in the front matter are ignored).
# Validate: node tools/orchestrator/delegate.js --validate tools/orchestrator/tasks/T-<id>.md
# Schema: tools/orchestrator/task.schema.json. Rules: tasks/README.md, ../SAFETY.md.

# Required. "T-" + letters/digits/dashes (max 41 chars after "T-"). Names this file
# (must start with the id), the branch task/<id> and the run folder tasks/runs/<id>/.
# The branch must not exist yet.
id: T-000-example

# Required. 3-120 characters, shown in verdict.json.
title: Short imperative title

# Required, at least 10 characters. What must be TRUE when the task is done.
# Use ">" and indented lines for several sentences.
goal: >
  One or two sentences describing the end state, not the steps.

# Required list (may be empty: "context_files: []"). Repo-relative files the agent
# should read first. Forward slashes, no "..", no absolute paths.
context_files:
  - path/to/a/relevant/file.ts

# Required, at least one glob. EVERY changed path must match one of these.
# Globs are repo-relative: "*" stays within one folder, "**" spans folders.
# Keep it as narrow as possible (one file is ideal for a first try).
allowed_paths:
  - path/to/the/only/file/to/change.ts

# Required list (may be empty). Extra globs nothing may touch. Always forbidden anyway:
# the 22 frozen files of web-test-agent/docs/rq3-analysis-plan.md, the plan itself,
# .env*, *.pem, *.key, .git/**, node_modules/**.
forbidden_paths:
  - web-test-agent/src/safety/**
  - web-test-agent/experiments/**
  - web-test-agent/data/**

# Required, at least one. Shell commands the RUNNER runs in the worktree after the
# agent (never trusted from the agent). Each must exit 0. They run with a scrubbed
# environment (no keys) and are skipped when the scope check already failed.
acceptance:
  - node path/to/a/check.js

# Optional (default: none). Commands the runner runs AFTER the agent and BEFORE
# acceptance, e.g. "npm ci --prefix web-test-agent" when acceptance needs packages.
# npm ci rebuilds node_modules from the lockfile, so the agent cannot tamper with it.
setup: []

# Required, > 0 and <= 240. Timeout of ONE attempt; the agent's whole process tree is
# killed when it expires (agy: this limit + 30 s grace).
max_minutes: 10

# Required, 1-5. Use 1 for a first try. After a REJECT the next attempt gets the
# rejection reasons appended to its prompt. No retry after a main-checkout escape.
max_attempts: 1

# Optional. Model id for adapters that select one (agy: passed as --model <id>).
# Ids come from "agy models". Absent = no model flag, the agent's default model.
# verdict.json records the requested model and the one the agent output reports.
model: gemini-3.8-flash-high
---
Free-form details for the agent (English): constraints, examples, what NOT to do.
Everything below the front matter is appended to the prompt under "## Details".
