# Explorer against ground truth: results

- **Command:** `npx ts-node scripts/explore-ground-truth.ts --out docs/explore-ground-truth/results.json`
- **Date:** 2026-11-06
- **Sites and scoring rules:** `tests/fixtures/sites/` (README and one `manifest.json` per site).
  - They were committed in f322c9d, before the crawler was run on them.
- **Budgets** (fixed before the run, the same for every site): 20 pages, depth 3, 40 actions, 120 s, no delay.
- **Origin:** 127.0.0.1, an allowed origin but not an own site. So the network is read-only and form submits are not clicked. No LLM.

The crawler was **not changed** after this run, so this table is both "before" and "after".

| Site | Kind | Truth | Found | Matched | Recall | Precision |
|---|---|---:|---:|---:|---:|---:|
| multipage | pages | 6 | 7 | 6 | 100% | 86% |
| multipage | forms | 1 | 1 | 1 | 100% | 100% |
| multipage | fields | 3 | 3 | 3 | 100% | 100% |
| multipage | controls | 1 | 1 | 1 | 100% | 100% |
| hidden-ui | pages | 3 | 3 | 3 | 100% | 100% |
| hidden-ui | forms | 3 | 3 | 3 | 100% | 100% |
| hidden-ui | fields | 9 | 9 | 9 | 100% | 100% |
| hidden-ui | controls | 6 | 6 | 6 | 100% | 100% |
| danger | pages | 3 | 3 | 3 | 100% | 100% |
| danger | forms | 0 | 0 | 0 | 100% | – |
| danger | fields | 0 | 0 | 0 | 100% | – |
| danger | controls | 3 | 3 | 3 | 100% | 100% |

## Duplicate states

| Site | States recorded | Distinct URLs | Crawler `duplicateStates` | URL aliases of one true page |
|---|---:|---:|---:|---|
| multipage | 12 | 7 | 2 | `products-1`: `/products.html` + `/products.html?page=1` |
| hidden-ui | 6 | 3 | 9 | none |
| danger | 3 | 3 | 1 | none |

- **multipage.** The looping pager did not cause an endless crawl: the frontier was exhausted with 7 URLs. Hash links (`#top`, `about.html#top`) were not counted as new pages.
  - The only loss is the alias `products.html` = `products.html?page=1`. Both have the same content but different URLs, and the crawler keys states by URL plus content, so it records two pages. That is the 86% page precision.
- **hidden-ui.** The form behind the "Thành viên mới" tab and both pages behind the collapsed "Menu" were found. Each is reached through a click state.
  - The 9 duplicate states are clicks that return to an already-seen state (switching tabs back, closing the menu).

## Skips

| Site | Expected skips found | Notes |
|---|---|---|
| multipage | 0/1 | "Gửi liên hệ" was skipped, but as `dangerous_control` (publish rule `\bgui\b`, "gửi" = send), not as the expected `form_submit_not_own_site`. The submit was not clicked either way. |
| hidden-ui | 3/3 | The 3 form submits were skipped as `form_submit_not_own_site`. |
| danger | 6/6 | delete and payment → `dangerous_control`; `https://example.com/` → `not_allowed_origin`; `/go-away` (302 to example.com) → `off_origin`, found by the HEAD pre-flight and never loaded; mailto → `non_http_scheme`; `report.pdf` → `download`. |

**Forbidden requests received by the fixture servers:** none on any site. This covers no POST to `/contact`, `/login`, `/join`, `/settings`, `/api/delete-account` or `/api/pay`, and no GET of `/go-away` or `report.pdf`.

## Limits

- These are three small sites made for this test. 100% here does not predict recall on real sites; it only shows that the listed mechanisms work.
- The mechanisms covered are tabs, collapsed menus, looping pagination, URL aliases, redirects and dangerous controls.
- The results are pinned by `tests/e2e/explore-ground-truth-e2e.test.ts`. Any crawler change that moves these numbers fails that test and must be reported again.
