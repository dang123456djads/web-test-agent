# Template: independent spec set `demo-site-independent-v1`

## Instructions for the author

- Write from **using the demo site as a user**: open `demo-site/index.html` in a browser,
  log in, try every feature, and write down what you see.
- **Do not open** the defect catalog (`src/defects/catalog.ts`, `docs/seeded_defects.md`),
  the reference suite (`experiments/defects/`), any defect report (`reports/defects/`), the
  page source, or the other spec sets (`experiments/specs/demo-site/`,
  `experiments/specs/demo-site-vague/`, `PROVENANCE.md`).
- Use your own words. Quote a message only if you saw it on the screen.
- **Freeze the set before any generation run:** once a generation or defect result exists,
  do not edit it; a change needs a new version (`demo-site-independent-v2`) and a reason in
  `experiments/specs/README.md`.
- When finished, the files are converted to JSON under `experiments/specs/demo-site-independent/`
  (one file per feature, `specVersion: "demo-site-independent-v1"`) and checked with
  `npm run specs:check`. Every file must carry the authorship block below;
  `npm run rq3:generate -- --spec-set independent` refuses a file without `author`, `date` or
  `hasSeenDefectCatalog`.

```json
{
  "specVersion": "demo-site-independent-v1",
  "id": "login",
  "requirement": "…",
  "testData": "valid: <email> / <password>",
  "expectedOutcomes": ["…", "…"],
  "authorship": {
    "author": "<name>",
    "date": "YYYY-MM-DD",
    "hasSeenDefectCatalog": false,
    "hasSeenReferenceSuite": false,
    "hasSeenOtherSpecSets": false,
    "howTheSiteWasUsed": "<browser, how long>"
  }
}
```

## Authorship (fill in once for the whole set)

| Field | Value |
|---|---|
| Name | |
| Date | |
| Has seen the defect catalog? (yes / no) | |
| Has seen the reference suite or any defect report? (yes / no) | |
| Has seen the other spec sets? (yes / no) | |
| How the site was used (browser, how long) | |

## Feature specs

Fill in one block per feature. Feature ids stay as given so results line up across sets.

### login

- **Requirement** (your own words):
- **Test data** (valid account; format `valid: <email> / <password>`):
- **Expected outcomes** (what you saw after each action, one per line):
  -

### logout

- **Requirement**:
- **Test data**:
- **Expected outcomes**:
  -

### counter

- **Requirement**:
- **Test data**:
- **Expected outcomes**:
  -

### role-selection

- **Requirement**:
- **Test data**:
- **Expected outcomes**:
  -

### navigation

- **Requirement**:
- **Test data**:
- **Expected outcomes**:
  -
