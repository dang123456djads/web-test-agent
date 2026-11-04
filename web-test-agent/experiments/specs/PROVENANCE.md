# Provenance of the RQ3 spec sets

Who wrote each spec set, from what, and what the author had seen before. Read this before
interpreting any RQ3 detection rate.

## demo-site-v1 (`demo-site/`, detailed)

- **Author:** the coding agent (Claude Code, Claude Opus 5.5) working in this repository,
  on 2026-11-04, committed as `09d2c9b`.
- **Sources used while writing:** the clean demo site (no defect flag) observed in the
  project's Playwright, as a user sees it (visible text and controls, the URL hash, the
  messages after each action), and `docs/prompts/rq1-slice1-v1.4.txt` for the input format.
  The page's source was not opened (it also contains the seeded-defect code), and no file
  under `src/defects/`, `docs/seeded_defects.md`, `experiments/defects/` or
  `reports/defects/` was opened while writing.
- **Prior exposure:** earlier in the same working session, before the specs were written,
  the agent had seen the names of some reference tests of the seeded-defect suite (for
  example `ref-counter-reset-after-logout`, `ref-logout`, `ref-role-select`,
  `ref-nav-about`, `ref-settings-back`, `ref-login-empty-both`, `ref-login-password-prefix`),
  because they appeared in dashboard work in this repository. Test names describe what is
  tested, so this is real exposure to the shape of the defect catalog.
- **Test account:** the page shows no credentials. `admin@example.com / password123` came
  from the RQ1 test data (`tests/unit/requirement-validator.test.ts`), seen earlier in the
  same session, and was confirmed by logging in on the clean build.
- The subject of commit `09d2c9b` presents the set as written without any exposure to the
  defect catalog. Because of the prior exposure above, that overstates it; the set is not
  independent of the catalog.

### Outcomes that parallel seeded defects

After the specs were written and committed, `src/defects/catalog.ts` was read for this
record only (2026-11-04, while writing this file; it was not used to change any spec). Pairing
each detailed outcome with the defects whose broken behavior it checks directly:

| Detailed outcome (spec #) | Seeded defect(s) it checks |
|---|---|
| login #1: valid login with the button → `#dashboard`, greeting shown | `valid_shows_error`, `valid_does_nothing`, `double_submit_required`, `login_btn_disabled`, `no_hash_after_login` |
| login #2: valid login with Enter | `enter_key_ignored` |
| login #3: wrong password → "Email hoặc mật khẩu không đúng." | `password_not_checked`, `invalid_silent`, `wrong_error_text` |
| login #4: wrong email → same message | `email_not_checked` (and `invalid_silent`) |
| login #5: both fields empty → "Vui lòng nhập đầy đủ email và mật khẩu." | `empty_accepted`, `empty_error_missing` |
| login #6: password empty → same message | `empty_password_accepted` (and `empty_error_missing`) |
| login #7: email empty → same message | possibly `empty_error_missing` (depends on how that defect is triggered) |
| logout #1: back on the login page | `logout_noop` |
| logout #4: counter shows 0 after logging in again | `counter_not_reset_on_logout` |
| counter #2, #3: + adds 1 | `counter_increment_by_two` |
| counter #4, #5: − subtracts 1 | `counter_decrement_noop` |
| role-selection #2–#5: "Đã chọn vai trò: <role>" for each role | `role_message_hidden`, `role_message_wrong_value` |
| navigation #1: About opens the About section | `about_link_opens_settings` |
| navigation #1, #3, #4: status line "Trang hiện tại: <page>" | `page_indicator_stale` |
| navigation #4: Profile opens | `profile_link_dead` |
| navigation #6: Settings → back to Dashboard | `settings_back_noop` |

**23 of the 25 seeded defects** have at least one detailed outcome that checks exactly the
behavior they break. Not directly covered: `password_prefix_match` (caught only if a
generated test happens to try a prefix of the real password) and `success_with_error_toast`
(no outcome says "no error is shown after a valid login").

### Threat to validity

With the detailed set, the generator is handed expected outcomes that line up almost one to
one with the seeded defects. A defect detection rate measured from `demo-site-v1` is
therefore **inflated**: it measures, to an unknown degree, how well the specification
anticipates the defects rather than how well the agent finds them. The parallel may come
from the prior exposure, or simply from both being derived from the same small page; the
two cannot be separated after the fact.

### Mitigations

1. **demo-site-vague-v1** (`demo-site-vague/`, below): one generic sentence per feature and
   no expected outcomes, so the generator must decide itself what to check.
2. **demo-site-independent-v1** (planned): a spec set written by a human who has not seen
   the defect catalog or the reference suite, using `INDEPENDENT-SPEC-TEMPLATE.md`, frozen
   before any generation run. Results should be reported per set, side by side.

## demo-site-vague-v1 (`demo-site-vague/`, vague)

- **Author:** the same coding agent, 2026-11-04, committed as `25162da`, after the detailed
  set and before this record was written (the catalog had not been read yet).
- **Content:** per feature only a one-sentence generic requirement (for example "Kiểm thử
  chức năng đăng nhập."), the same test account, and `expectedOutcomes: ""`.
- **Exposure:** the same author and the same prior exposure as above, but the files carry no
  outcome, value or message for that exposure to leak through; a test checks that no outcome
  wording of the detailed set appears in them.

## demo-site-independent-v1 (planned)

Not written yet. To be added under `demo-site-independent/` by a human author following
`INDEPENDENT-SPEC-TEMPLATE.md`, with the authorship fields filled in.
