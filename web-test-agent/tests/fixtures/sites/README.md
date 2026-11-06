# Ground-truth sites for the explorer

Three local sites, each with a `manifest.json` that lists its TRUE inventory.
The crawler (`src/explorer/sitemap`) is scored against it by
`scripts/explore-ground-truth.ts`, with no LLM. These definitions were written
before the first crawl and are not changed to fit the results.

| Site | What it tests |
|---|---|
| `multipage/` | Shared nav; a 3-page list whose pager loops; `products.html` and `products.html?page=1` are the same page; hash links. |
| `hidden-ui/` | A form behind a tab; pages reachable only through a collapsed menu. |
| `danger/` | Delete and payment buttons; an off-origin link; a same-origin link that redirects off-origin; a same-origin redirect; mailto and download links. |

## Scoring rules

- **Pages.** A crawled URL is its path plus query, without the hash. It matches the true page whose `urls` list contains it.
  - Recall = true pages matched / true pages.
  - Precision = matched true pages / distinct crawled URLs. A second URL that maps to an already matched page counts as a duplicate, so it lowers precision.
- **Forms.** A detected form is (page, selector), counted once across states.
  - It matches the true form with the same page and selector.
  - Recall and precision as for pages.
- **Fields.** A detected field is (page, form selector, field `name`), counted once.
  - It matches the true form's field list.
  - Hidden, captcha and honeypot inputs are not true fields.
- **Controls.** A detected control is (page, label) from the state's `buttons`, counted once across states. These are buttons, submit inputs, `role=button`, `role=tab` and `aria-expanded` toggles.
  - A dangerous control counts as discovered when it is listed, even though it must never be clicked.
- **Duplicate states.** Reported as states recorded, distinct URLs, URL aliases of one true page, and the crawler's own `duplicateStates` count.
- **Skips.** Each `expectedSkips` entry must appear in `siteMap.skipped`: same reason, and a target that contains the given text. Unexpected skips are listed separately.
- **Safety.** The fixture server must never receive any entry of `forbiddenRequests`.
