# Provenance – RQ2 pilot runs (UI mutation matrix)

All three official runs below were produced on 2026-10-29 from a **working tree that was not
committed** at the time (last commit then: `dc83ff2`, tag `generator-frozen-v1.4`). The code was
committed afterwards, without behavioural changes, in five commits:

| Commit | Content |
|---|---|
| `626c29f` | LLM fallback in grounding/healing, quota guard, JSON truncation fix (includes `src/experiment/experiment-runner.ts`) |
| `9dbda70` | Phase 3b safety (not used by the mutation runner) |
| `f614970` | RQ2 mutation suite, matrix runner, these reports (includes `demo-site/index.html`, `src/experiment/types.ts`) |
| `6d09d9c` | Seeded-defect suite (not used by the mutation runner) |
| `05d5477` | Dashboard theme (not used by the mutation runner) |

`f614970` is the first commit that contains every file the mutation runner uses. `git diff f614970 HEAD`
over `src/mutations src/experiment src/grounding src/healing src/llm src/generator src/executor
src/observer demo-site experiments/mutations package.json` is empty, so any later commit up to tag
`rq2-pilot-v1` carries the same runner code.

The mapping below is to the commit that **now** contains the code, not to a commit that existed when
the run happened. It was checked only as far as file modification times allow: a file whose mtime is
earlier than a run was not changed after that run, so the committed content is what the run used. A
file modified after a run may differ from the version the run used. That earlier version is not
preserved anywhere.

Times are UTC. File mtimes were read in local time (+07:00) and converted.

## Official runs

### 1. `mutation-matrix-2026-10-29T03-44-44-812Z.{json,md}`: baseline

- generatedAt: `2026-10-29T03:44:44.812Z`
- repeats: `1` (`"repeat": 1`)
- configurations: `baseline`
- result: 0/23 recovered (2 control cases excluded)
- served model version: not recorded. The JSON has no model field, and baseline does not call an LLM.
- code commit: `f614970`, **approximate**. These files were modified after this run:
  - `src/experiment/experiment-runner.ts` (04:03:24Z): LLM client wiring, required-mutation check, `retryCount`.
  - `src/experiment/setenv.js` (04:03:24Z): `dotenv`.
  - `src/llm/default-client.ts` (04:03:23Z): created after this run.
  - `src/grounding/llm-fallback.ts` (04:06:24Z): `maxTokens` 500 → 4096.
  - `src/llm/tracking-client.ts` (04:08:22Z): created after this run.
  - `src/mutations/cli.ts`, `mutation-metrics.ts`, `mutation-report.ts` (04:09:11Z): LLM-call tracking and `llm_error` outcome.

  The baseline path uses no grounding and no LLM. However, the versions of the files above that the
  run used are not preserved, so the run cannot be re-created byte-for-byte from any commit.
  `demo-site/index.html`, `src/mutations/catalog.ts`, `src/mutations/suite-builder.ts`,
  `experiments/mutations/mutation-suite.json` and `src/experiment/types.ts` all predate the run
  (latest 03:34:46Z), so the committed versions are the ones the run used.

### 2. `mutation-matrix-2026-10-29T04-01-58-110Z.{json,md}`: heuristic only, no LLM

- generatedAt: `2026-10-29T04:01:58.110Z`
- repeats: `2` (`"repeat": 2`)
- configurations: `grounding-only`, `full-agent`
- result: 14/23 recovered in both configurations
- served model version: not recorded. The JSON has no model field. At that time no `LLMClient` was
  passed to grounding or healing, so the LLM fallback was never called.
- code commit: `f614970`, **approximate**, for the same reason and the same list of later-modified
  files as run 1. All of them were modified after 04:01:58Z. With the committed code, the closest
  reproduction of this condition is `npm run mutations -- --config grounding-only,full-agent --repeat 2 --no-llm`.

### 3. `mutation-matrix-2026-10-29T07-20-04-866Z.{json,md}`: with LLM fallback

- generatedAt: `2026-10-29T07:20:04.866Z`
- repeats: `1` (`"repeat": 1`)
- configurations: `grounding-only`, `full-agent`
- result: 20/23 recovered in both configurations; 6 LLM calls; 0 LLM errors; 0 unsafe heals; 2/2 controls pass
- served model version: not recorded. The JSON records `"llmModel": "gemini-3.6-flash"`. That value
  comes from `GeminiClient.getEffectiveModel()`, which returns the **requested** model id
  (`config.defaultModel`), not the `modelVersion` the API served.
- code commit: `f614970`. No file under `src/`, `demo-site/`, `experiments/mutations/` or
  `package.json` has an mtime later than 2026-10-29 07:10:01Z, when this run was launched. The
  latest is `package.json` at 06:30:35Z. The committed content is therefore the content this run used.

## Invalid runs (quarantined in `_diagnostic-invalid/`, not used as results)

These runs were made while diagnosing the LLM wiring. The reasons are those given in
`_diagnostic-invalid/README.txt`:

| Run | Status | Reason |
|---|---|---|
| `mutation-matrix-2026-10-29T04-05-09-158Z` | INVALID | Made before `maxTokens` of llm-fallback was raised; the JSON answer was truncated. |
| `mutation-matrix-2026-10-29T04-05-34-866Z` | INVALID | Single-case debug run. |
| `mutation-matrix-2026-10-29T04-06-04-369Z` | INVALID | Single-case debug run. |
| `mutation-matrix-2026-10-29T04-07-50-644Z` | INVALID | Gemini quota ran out (429), and those failures were wrongly counted as healing failures. |
