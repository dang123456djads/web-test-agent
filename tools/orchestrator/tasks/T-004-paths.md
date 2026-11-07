---
id: T-004-paths
title: Replace the hard-coded D:/NCKH_TestWeb demo-site URL with the {{DEMO_SITE}} placeholder
goal: >
  The four files below no longer contain the machine path file:///D:/NCKH_TestWeb/web-test-agent/demo-site.
  They use the repository's existing placeholder "{{DEMO_SITE}}" (resolved by the scenario loader to this
  checkout's demo-site folder), so the behaviour is unchanged on this machine and works from any checkout.
context_files:
  - web-test-agent/src/experiment/project-paths.ts
  - web-test-agent/src/experiment/scenario-loader.ts
  - web-test-agent/src/rq3/specs.ts
  - web-test-agent/src/mutations/suite-builder.ts
  - web-test-agent/tests/unit/mutation-catalog.test.ts
  - web-test-agent/tests/unit/project-paths.test.ts
  - web-test-agent/experiments/defects/reference-suite.json
allowed_paths:
  - web-test-agent/src/mutations/suite-builder.ts
  - web-test-agent/experiments/mutations/mutation-suite.json
  - web-test-agent/experiments/scenarios/login.json
  - web-test-agent/experiments/scenarios/mutation.json
forbidden_paths:
  - tools/**
  - CLAUDE.md
  - web-test-agent/docs/**
  - web-test-agent/data/**
  - web-test-agent/reports/**
  - web-test-agent/tests/**
  - web-test-agent/scratch/**
  - web-test-agent/experiments/specs/**
  - web-test-agent/experiments/defects/**
  - web-test-agent/experiments/generated/**
  - web-test-agent/experiments/generated-product/**
  - web-test-agent/package.json
  - web-test-agent/package-lock.json
acceptance:
  - node -e "process.exit(require('child_process').spawnSync('git',['grep','-n','D:/NCKH_TestWeb','--','web-test-agent/src/mutations/suite-builder.ts','web-test-agent/experiments/mutations/mutation-suite.json','web-test-agent/experiments/scenarios/login.json','web-test-agent/experiments/scenarios/mutation.json'],{stdio:'inherit'}).status===1?0:1)"
  - node tools/orchestrator/smoke/check-t004.js
  - cd web-test-agent && npx ts-node -T -P tsconfig.json ../tools/orchestrator/smoke/check-t004-load.ts
  - cd web-test-agent && npx tsc --noEmit
  - cd web-test-agent && npx jest tests/unit/mutation-catalog.test.ts tests/unit/project-paths.test.ts
setup:
  - npm ci --prefix web-test-agent
max_minutes: 8
max_attempts: 2
model: gemini-3.8-flash-high
---
Exactly this change, nothing else:

1. web-test-agent/src/mutations/suite-builder.ts. The scenario schema REJECTS "{{DEMO_SITE}}/index.html"
   as a startUrl (it must be a valid file/http URL), so do not pass the placeholder to the builders.
   Instead, keep building with a real URL and substitute the placeholder only when rendering:
   - import { DEMO_SITE_URL, DEMO_SITE_PLACEHOLDER, demoSiteBaseUrl } from '../experiment/project-paths';
   - export const DEFAULT_START_URL = DEMO_SITE_URL;   (this checkout's demo site, computed via __dirname
     in project-paths.ts; no machine path in the source)
   - renderSuiteJson(): JSON.stringify(buildMutationSuite(DEFAULT_START_URL), null, 2) + '\n', then replace
     every occurrence of demoSiteBaseUrl() in that string with DEMO_SITE_PLACEHOLDER, and return it.
   Do not change buildMutationScenario, buildMutationSuite or anything above `export const SUITE_PATH`
   except the import lines. The unit test requires the suite file to equal renderSuiteJson() exactly.
2. In each of these three JSON files, replace every occurrence of the exact text
   file:///D:/NCKH_TestWeb/web-test-agent/demo-site
   with
   {{DEMO_SITE}}
   (so "startUrl" becomes "{{DEMO_SITE}}/index.html"). Change nothing else: no reformatting, no key order
   change, keep 2-space indentation and the trailing newline.
   - web-test-agent/experiments/mutations/mutation-suite.json (25 occurrences)
   - web-test-agent/experiments/scenarios/login.json (3 occurrences)
   - web-test-agent/experiments/scenarios/mutation.json (5 occurrences)

Why this is behaviour-preserving: src/experiment/scenario-loader.ts resolves "{{DEMO_SITE}}" with
src/experiment/project-paths.ts (pathToFileURL of <checkout>/web-test-agent/demo-site), which on this machine
is exactly file:///D:/NCKH_TestWeb/web-test-agent/demo-site. experiments/defects/reference-suite.json already
uses the placeholder; use it as the example.

The acceptance checks (read them: tools/orchestrator/smoke/check-t004.js and check-t004-load.ts) compare the
new JSON with the old one and allow only this literal to change.
