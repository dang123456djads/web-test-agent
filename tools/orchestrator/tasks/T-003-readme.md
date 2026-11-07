---
id: T-003-readme
title: Rewrite web-test-agent/README.md to match the repository
goal: >
  web-test-agent/README.md describes the project as it is in the repository: Gemini (not
  Claude/Anthropic) as the LLM, the real pipeline, how to install, run and test, the real npm
  scripts, the dashboard, the safety layer and origin allowlist, and where the research docs
  live. Every statement is backed by a file in the repository; nothing is invented.
context_files:
  - web-test-agent/package.json
  - CLAUDE.md
  - web-test-agent/src/llm/gemini-client.ts
  - web-test-agent/docs/origin-allowlist.json
  - web-test-agent/docs/seeded_defects.md
  - web-test-agent/docs/ui_mutations.md
  - web-test-agent/docs/prompts/README.md
  - tools/orchestrator/SAFETY.md
allowed_paths:
  - web-test-agent/README.md
forbidden_paths:
  - tools/**
  - CLAUDE.md
  - web-test-agent/src/**
  - web-test-agent/docs/**
  - web-test-agent/experiments/**
  - web-test-agent/data/**
  - web-test-agent/reports/**
  - web-test-agent/tests/**
  - web-test-agent/web/**
  - web-test-agent/package.json
  - web-test-agent/package-lock.json
acceptance:
  - node tools/orchestrator/smoke/check-readme.js
setup: []
max_minutes: 8
max_attempts: 2
model: gemini-3.8-flash-high
---
Rewrite web-test-agent/README.md completely (it is outdated: it still says Claude/Anthropic and has an old milestone table).

Rules:
- Use ONLY facts present in repository files. Read the context files; open other repository files if you need a fact. If you cannot find a fact in a file, leave it out.
- The LLM is Gemini: `src/llm/gemini-client.ts`, default model and the `GEMINI_MODEL` variable as written in that file. Do not mention Anthropic or the Claude API.
- Do NOT invent milestone dates, results, numbers or percentages. Replace the old milestone/roadmap table with a short line: "Status: see docs/ and CLAUDE.md" (link `../CLAUDE.md` and `docs/`).
- Mention only npm scripts that exist in web-test-agent/package.json ("scripts"), written as `npm run <name>` (or `npm test`).
- Every relative path or markdown link must point to a file or folder that exists in the repository. Paths are relative to web-test-agent/ (use `../` for files at the repository root, such as `../CLAUDE.md` and `../tools/orchestrator/SAFETY.md`).
- Cover: what the project is (the research title from the current README), the pipeline (Planner > Explorer > Test Generator > Grounding > Executor > Observer > Evaluator > Self-Healing > Reporter, with their src/ folders), install / build / test / run commands, the dashboard (API + web UI), the safety layer (docs/safety.md, src/safety) and the origin allowlist (docs/origin-allowlist.json), and where the research docs live (docs/rq3-analysis-plan.md, docs/seeded_defects.md, docs/ui_mutations.md, docs/prompts/README.md).
- Never describe or print the content of any .env file. You may say that `.env.example` is the template.
- At most 150 lines. Keep the current language mix (Vietnamese prose is fine; commands and paths unchanged).
- The acceptance check is tools/orchestrator/smoke/check-readme.js; read it to see exactly what is checked. You cannot run it.
