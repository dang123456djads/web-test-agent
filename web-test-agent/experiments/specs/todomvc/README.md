# TodoMVC spec set (todomvc-v1) — DRAFT, NOT FROZEN

- Version: `todomvc-v1` · drafted 2026-12-03, revised 2026-12-04 · five files: add-complete, filter, edit-delete, toggle-all-counter, routing.
- Target: the vendored TodoMVC (vanilla JS, ES5) served locally by `apps/serve-todomvc.js` on http://127.0.0.1:8282/ (see `apps/README.md`). No login.
- Drafted by an AI assistant (Claude Code) from the public TodoMVC specification and wording given by the author; to be reviewed by the author. Not derived from the app source; the selectors in `verification` were taken from the rendered DOM of the clean app. The defect catalog was not used.
- **Not frozen.** No generation run has used this set. It may still change before the author freezes it (rules 1–2 of `../README.md` apply from the freeze on).
- Clean-app check: `node tools/research/check-todomvc-specs.js` (from the repo root; starts the server itself). Result on 2026-12-04: **25/25 outcomes PASS, 73/73 checks PASS, 0 external requests**.
- `verification` uses steps the frozen checker `src/rq3/check-specs.ts` does not know: the actions `dblclick`, `hover` (edit-delete #1–3) and `back` (routing #3–4), and a per-case `startUrl` (routing #1–2). `--official` runs that checker on this folder for comparison.

## Revision 2026-12-04 (after review R2, `docs/results/review/R2.md`)

- **`persistence` removed, `routing` added (R2 T1).** The upstream javascript-es5 example keeps todos in memory only (`apps/todomvc/store.js`: `MemoryStorage`), so the three persistence outcomes were false on the clean app (21/24 PASS on 2026-12-03). `routing` checks a behaviour the clean app has: opening the page directly at the Active or Completed address selects that filter, and the browser Back button returns to the previous filter.
- **Wording fixed:** T4 (edit-delete #3 now names the todo and the counter values), T5 (edit-delete #2 names the todo and the edited text), T6 (toggle-all-counter #4 quotes the app text "1 item left" and names the completed todos), T8 (add-complete testData no longer lists an unused todo).
- **Still open (author's decision):** T2 and T3 (the highlight and the strike-through are verified through the classes `selected` and `completed`; routing reuses `selected`), T7 (filter #2 clicks All while All is already selected), T9 (some cases are checked only by this non-frozen checker), T10 (the "items left" counter is asserted in every spec of the set, routing included), T11 (drafted by an AI assistant; contamination threat).
