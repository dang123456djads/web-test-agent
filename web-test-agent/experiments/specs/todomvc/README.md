# TodoMVC spec set (todomvc-v1) — DRAFT, NOT FROZEN

- Version: `todomvc-v1` · drafted 2026-12-03 · five files: add-complete, filter, edit-delete, toggle-all-counter, persistence.
- Target: the vendored TodoMVC (vanilla JS, ES5) served locally by `apps/serve-todomvc.js` on http://127.0.0.1:8282/ (see `apps/README.md`). No login.
- Drafted by an AI assistant (Claude Code) from the public TodoMVC specification and wording given by the author; to be reviewed by the author. Not derived from the app source; the selectors in `verification` were taken from the rendered DOM of the clean app. The defect catalog was not used.
- **Not frozen.** No generation run has used this set. It may still change before the author freezes it (rules 1–2 of `../README.md` apply from the freeze on).
- Clean-app check: `node tools/research/check-todomvc-specs.js` (from the repo root; starts the server itself). Result on 2026-12-03: 21/24 outcomes PASS; the three `persistence` outcomes FAIL because the upstream javascript-es5 example keeps todos in memory only (`store.js`: `MemoryStorage`), so the list is empty after a reload.
- `verification` uses three actions the frozen checker `src/rq3/check-specs.ts` does not know (`dblclick`, `hover`, `reload`: edit-delete #1–3, persistence #1–3); `--official` runs that checker on this folder for comparison.
