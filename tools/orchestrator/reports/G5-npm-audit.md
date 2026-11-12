# G5 - npm audit triage (report only, no dependency change)

- **Written by:** the supervisor (Claude Code), 2026-11-12.
- **Inputs:** `npm audit --json`, run by the supervisor in `web-test-agent/` and in `web-test-agent/web/` (files in `tools/orchestrator/tasks/context/`). The prod / dev split comes from `npm audit --omit=dev`, run the same day.
- No `npm audit fix` was run. `package.json` and the lockfiles are unchanged.

## Reconciliation with the earlier count

- **Earlier:** an earlier `npm install` in this session printed `11 vulnerabilities (7 low, 1 moderate, 2 high, 1 critical)` for `web-test-agent`.
- **Now** (2026-11-12): `web-test-agent` 14 = 7 low, **4 moderate**, 2 high, 1 critical. That is +3 moderate.
  - Moderate packages now: glob, minimatch, rimraf (all dev) and qs (prod).
  - Which one was the earlier single moderate cannot be told: no earlier JSON exists.
- **Production only** (`--omit=dev`): **3**, namely body-parser (high), zod (high) and qs (moderate).
  - The other 11 are dev-only, including the critical one (handlebars, through jest / ts-jest).
- **`web/`** (dashboard UI): 1 high (vite), dev-only. Production: 0.

## web-test-agent (npm-audit-web-test-agent-20261112.json)

npm metadata: {"info":0,"low":7,"moderate":4,"high":2,"critical":1,"total":14}

| package | severity | direct / transitive | prod or dev | advisory | fixAvailable | proposal | reason |
|---|---|---|---|---|---|---|---|
| @jest/core | low | transitive | dev | via jest-config | yes | accept | dev-only (absent from `npm audit --omit=dev`): test / build tooling, not shipped or run by the dashboard; revisit on the next tooling upgrade |
| body-parser | high | transitive | prod | body-parser vulnerable to Denial of Service via trailing bytes after a compressed request body (GHSA-27r3-jxmh-p828) | yes | fix | production dependency with a non-major fix: candidate for an update on its own commit, accepted only if the whole suite passes and no frozen file changes |
| create-jest | low | transitive | dev | via jest-config | jest@25.1.0 (semver-major) | accept | dev-only (absent from `npm audit --omit=dev`): test / build tooling, not shipped or run by the dashboard; revisit on the next tooling upgrade |
| deepmerge | low | transitive | dev | deepmerge mergeObject() allows prototype poisoning of returned objects (GHSA-gcqx-w48m-w2h4) | jest@25.1.0 (semver-major) | accept | dev-only (absent from `npm audit --omit=dev`): test / build tooling, not shipped or run by the dashboard; revisit on the next tooling upgrade |
| glob | moderate | transitive | dev | Glob: AbortSignal cancellation bypass allows post-timeout filesystem traversal (GHSA-3g3m-2fjr-6pw4); via minimatch | yes | accept | dev-only (absent from `npm audit --omit=dev`): test / build tooling, not shipped or run by the dashboard; revisit on the next tooling upgrade |
| handlebars | critical | transitive | dev | Handlebars: JavaScript Injection via Unsafe Inline Embedding of Precompiled Templates (GHSA-xw65-4hp5-5hc7); Handlebars: JavaScript Injection via AST Type Confusion in compile (bypass of CVE-2026-33937) (GHSA-8r5x-fm3f-whwj); Handlebars: JavaScript Injection via Own Property Check Bypass (GHSA-p8wg-vrv2-v86f) | yes | accept | dev-only (absent from `npm audit --omit=dev`): test / build tooling, not shipped or run by the dashboard; revisit on the next tooling upgrade |
| jest | low | direct | dev | via @jest/core; via jest-cli | jest@25.1.0 (semver-major) | accept | dev-only (absent from `npm audit --omit=dev`): test / build tooling, not shipped or run by the dashboard; revisit on the next tooling upgrade |
| jest-cli | low | transitive | dev | via @jest/core; via create-jest; via jest-config | jest@25.1.0 (semver-major) | accept | dev-only (absent from `npm audit --omit=dev`): test / build tooling, not shipped or run by the dashboard; revisit on the next tooling upgrade |
| jest-config | low | transitive | dev | via deepmerge | jest@25.1.0 (semver-major) | accept | dev-only (absent from `npm audit --omit=dev`): test / build tooling, not shipped or run by the dashboard; revisit on the next tooling upgrade |
| minimatch | moderate | transitive | dev | minimatch has potential denial of service via globparts amplification (GHSA-g3hv-75wg-m249) | yes | accept | dev-only (absent from `npm audit --omit=dev`): test / build tooling, not shipped or run by the dashboard; revisit on the next tooling upgrade |
| qs | moderate | transitive | prod | qs : qs.stringify with arrayFormat 'comma' throws an uncaught TypeError on array elements carrying a non-callable own toString (DoS) (GHSA-6pq8-jhm2-2vcw) | yes | fix | production dependency with a non-major fix: candidate for an update on its own commit, accepted only if the whole suite passes and no frozen file changes |
| rimraf | moderate | direct | dev | via glob | yes | accept | dev-only (absent from `npm audit --omit=dev`): test / build tooling, not shipped or run by the dashboard; revisit on the next tooling upgrade |
| ts-jest | low | direct | dev | via jest | ts-jest@25.5.1 (semver-major) | accept | dev-only (absent from `npm audit --omit=dev`): test / build tooling, not shipped or run by the dashboard; revisit on the next tooling upgrade |
| zod | high | direct | prod | Zod can exhaust memory while validating oversized constrained collections (GHSA-mrhx-c7xc-m3w5) | zod@4.6.7 (semver-major) | defer | production dependency, but the available fix is semver-major: needs a planned upgrade and the whole suite |

## web (npm-audit-web-20261112.json)

npm metadata: {"info":0,"low":0,"moderate":0,"high":1,"critical":0,"total":1}

| package | severity | direct / transitive | prod or dev | advisory | fixAvailable | proposal | reason |
|---|---|---|---|---|---|---|---|
| vite | high | direct | dev | launch-editor: escapeCmdArgs() omits % escaping on Windows (GHSA-698v-4r3x-3vcv); launch-editor: Editor CLI flag misinterpretation causing arbitrary command execution for some editors (GHSA-r825-w8mm-5pxw); launch-editor: `fs.existsSync()` existence check can be bypassed on Windows (GHSA-587h-7wmj-h5pm); Vite: Cross origin script execution through Vite custom middleware (GHSA-9jrq-w75r-8gcw); Vite: Files outside `server.fs.allow` could be served when project paths match system paths on non-Windows machine (GHSA-rq7h-c2jc-7f22); Vite: First 4 bytes of files outside of `server.fs` setting is exposed by `?vite-wasm-instance` (GHSA-vfpm-58rq-9qcg) | yes | accept | dev-only (absent from `npm audit --omit=dev`): test / build tooling, not shipped or run by the dashboard; revisit on the next tooling upgrade |

**Not verified:** whether each "fix" upgrade passes the suite. No upgrade was tried.
