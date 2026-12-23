# TodoMVC spec set (todomvc-v1) — FROZEN on 2026-12-23

> Approved by the author; hash table in `docs/rq1-todomvc-freeze-v1.md`, tag `rq1-todomvc-freeze-v1`. The notes below were written before the freeze and are kept as history.

- Version: `todomvc-v1` · drafted 2026-12-03, revised 2026-12-04 and 2026-12-08 · five files: add-complete, filter, edit-delete, toggle-all-counter, routing.
- Target: the vendored TodoMVC (vanilla JS, ES5) served locally by `apps/serve-todomvc.js` on http://127.0.0.1:8282/ (see `apps/README.md`). No login.
- Drafted by an AI assistant (Claude Code) from the public TodoMVC specification and wording given by the author; to be reviewed by the author. Not derived from the app source; the selectors in `verification` were taken from the rendered DOM of the clean app. The defect catalog was not used.
- **Not frozen.** No generation run has used this set. It may still change before the author freezes it (rules 1–2 of `../README.md` apply from the freeze on).
- Clean-app check: `node tools/research/check-todomvc-specs.js` (from the repo root; starts the server itself). Result on 2026-12-08, after the third revision: **23/23 outcomes PASS, 67/67 checks PASS, 0 external requests**.
- **Non-frozen checker (R2 T9).** Seven outcomes use steps the frozen checker `src/rq3/check-specs.ts` does not know, so only the non-frozen checker **`tools/research/check-todomvc-specs.js`** verifies them: the actions `dblclick` and `hover` (edit-delete #1–3), `back` (routing #3–4) and a per-case `startUrl` (routing #1–2). Review R2 counted six such outcomes; three of them (persistence, `reload`) were removed and routing added four. The same checker adds the `style` check (computed CSS, add-complete #4). That file should enter the hash table of plan v1.5 together with this set. `--official` runs the frozen checker on this folder for comparison.
- **Overlap of the counter (R2 T10).** The "items left" counter appears in the expected outcomes of 4 of the 5 specs (add-complete, edit-delete, toggle-all-counter, routing; filter checks it only in `verification`). RQ1 for TodoMVC is therefore **reported per spec, not pooled per feature**, so a counter fault is not counted several times.

## Revision 2026-12-04 (after review R2, `docs/results/review/R2.md`)

- **`persistence` removed, `routing` added (R2 T1).** The upstream javascript-es5 example keeps todos in memory only (`apps/todomvc/store.js`: `MemoryStorage`), so the three persistence outcomes were false on the clean app (21/24 PASS on 2026-12-03). `routing` checks a behaviour the clean app has: opening the page directly at the Active or Completed address selects that filter, and the browser Back button returns to the previous filter.
- **Wording fixed:** T4 (edit-delete #3 now names the todo and the counter values), T5 (edit-delete #2 names the todo and the edited text), T6 (toggle-all-counter #4 quotes the app text "1 item left" and names the completed todos), T8 (add-complete testData no longer lists an unused todo).
- **Second revision (same day):** filter loses the "highlighted filter" outcome (T2) and "Chọn All" right after setup (T7), and its last outcome is now "Active, then back to All"; add-complete #4 keeps "bị gạch ngang" and checks the computed `text-decoration-line: line-through` of the label, not the class `completed` (T3). T9 and T10 are recorded above.

## Revision 2026-12-08

- **routing (T2 in routing):** every "<X> là bộ lọc đang chọn" became "địa chỉ trên thanh địa chỉ kết thúc bằng #/active" (or `#/completed`, `#/`), which the user can see; the list-content parts are unchanged. The verification checks the URL hash and no longer the CSS class `selected` (no checker change was needed: the `hash` check already existed). Outcomes #3–4 now click All first, so that the second Back returns to `#/` (the bare start address has no hash); testData names the All address.
- **edit-delete #4:** names the todo: "Hoàn thành Học bài rồi bấm Clear completed -> Học bài bị xoá, Mua sữa và Viết báo cáo còn lại"; the verification completes the third todo and checks Mua sữa and Viết báo cáo.
- **Freeze tooling (branch `tool/todomvc-freeze-tools`):** `tools/todomvc-freeze/freeze.js` prints the hash table and the git commands for `rq1-todomvc-freeze-v1` (it commits and tags nothing); `tools/todomvc-freeze/check-todomvc-frozen.js` checks `docs/rq1-todomvc-freeze-v1.md` once the author has written it.
- **Still open (author's decision):** T11 (drafted by an AI assistant; contamination threat), and the freeze itself.
