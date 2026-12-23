# TodoMVC spec set: freeze rq1-todomvc-freeze-v1 (2026-12-23)

Paths are relative to the repository root; hashes are SHA-256 of the
content with CRLF -> LF (raw bytes for binary files). For a path listed twice, the last row wins.
Specs (5): add-complete, edit-delete, filter, routing, toggle-all-counter. Files: 21.

- **Approved by the author in chat on 2026-12-23**, all five specs, wording unchanged. No generation run has used this set.
- The specs were drafted by an AI assistant (Claude) from the public TodoMVC specification, not from the app source. The generation runs are planned with a Claude model too; the report must state both.
- Clean app check on 2026-12-23: 23 of 23 outcomes and 67 of 67 checks PASS (`tools/research/check-todomvc-specs.js`).
- **Known before the freeze:** the frozen generator only knows `fill`, `click`, `select` and `press`. Seven of the 23 outcomes need something else: double click (edit-delete 1-2), hover (edit-delete 3), opening a filter address (routing 1-2), browser Back (routing 3-4). They stay in the set on purpose. The addendum for the runs must register both figures: all five specs, and the three specs whose operations are all supported (add-complete, filter, toggle-all-counter).
- Frozen files must not change. A fix becomes a new version with its own freeze file.

| File (repository root) | SHA-256 (CRLF -> LF) |
|---|---|
| `tools/research/check-todomvc-specs.js` | `a5587e28716bbf74a726332a4d024eb8e55498d5909ca4c31031473d67ce4844` |
| `web-test-agent/apps/serve-todomvc.js` | `2fa85be8b4db0604c99f6f6d243ba5b117e0436d1456835277422aca9d75dc72` |
| `web-test-agent/apps/todomvc/.gitattributes` | `97e4ba5f9022097176df06c9dc3fdb8103e6dc94a028ddcfb80b6e968a0af833` |
| `web-test-agent/apps/todomvc/LICENSE.md` | `32238c5c6759b589ea768661b6eb0fcb42449b74d57cdf09928743f2e1eb748d` |
| `web-test-agent/apps/todomvc/SOURCE.md` | `db20acc10852e5748e2d807c648bab87628fb8f14b380baf3c1f895ad3946c56` |
| `web-test-agent/apps/todomvc/app.js` | `9290627e7bdfee646075b232f400a297676ebbcdb7de5dfe315e42d5668fec26` |
| `web-test-agent/apps/todomvc/base.css` | `5c67ddc771b558bc07b58695c9c4b7f663d2ba813edb4810341799c47ba0822d` |
| `web-test-agent/apps/todomvc/base.js` | `84090789021f5f8206800503e18adbc38b5fddbfb0a84bfe36e86e683da60c20` |
| `web-test-agent/apps/todomvc/controller.js` | `96ee4d40995a3fb3d1928eb1d25ab3f66dca64036609bc9f44d9c4f973c205f6` |
| `web-test-agent/apps/todomvc/helpers.js` | `34db108cf9cc1399c83add4c09bd5e51f9978626e7a486d76b98097c59fcc1c8` |
| `web-test-agent/apps/todomvc/index.css` | `9744ab180420e503eaa7e0c69c2a9a283ef68d99f9678cbb8167a7476aa2f04a` |
| `web-test-agent/apps/todomvc/index.html` | `fa135782c7bd9bca4eac3a665759c0698d3829b2f97b99fdc26761ee7084ecd5` |
| `web-test-agent/apps/todomvc/model.js` | `7f3dd8368e8b1aded3c004a8fe86b7594d43495aec2fa4f0a5b3933f98654ff1` |
| `web-test-agent/apps/todomvc/store.js` | `0bc9d37949d094d104a5a0050f68a0b20d2a2b536d5c31fac70c95185ff08303` |
| `web-test-agent/apps/todomvc/template.js` | `bbb8b7acefebb215f23e9d3e1d9e5c3b3197382b5ddf4218e86a83842b3ed447` |
| `web-test-agent/apps/todomvc/view.js` | `0d731d4ef1f4af7a570f82418fd698f26aba516d52c40dc0ca2a6a47dd81a977` |
| `web-test-agent/experiments/specs/todomvc/add-complete.json` | `f81d319d788e125da749e41c7f765b854549b91ff1dc84f702563ebd91b99990` |
| `web-test-agent/experiments/specs/todomvc/edit-delete.json` | `db37a04b1998c020bd64b0433c859799b890a42fc573ada9caa2246c6b72a31c` |
| `web-test-agent/experiments/specs/todomvc/filter.json` | `01227d2e73ec45d4c84d09e4ec63e202aedec5f4996f74c2aa4eaafd3f5dd0b7` |
| `web-test-agent/experiments/specs/todomvc/routing.json` | `b35b13ee483cbb83b9adaf5dc5f66a3df4947b0a77e0c8b948b96922130cd6be` |
| `web-test-agent/experiments/specs/todomvc/toggle-all-counter.json` | `d4b42a9f4abe1117bba4522bc8504fc07554bfea3f7aebb39e89209cdc6c5c6c` |
