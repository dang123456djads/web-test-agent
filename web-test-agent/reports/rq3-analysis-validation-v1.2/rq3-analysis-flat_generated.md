# RQ3 analysis: flat:generated

- Layout: flat · matrix `reports/defects/defect-matrix-2026-10-29T02-36-37-269Z.json` · configuration baseline
- Repeats present: clean 1 · defect 1
- Rules: docs/rq3-analysis-plan.md v1.2 (sections 2–4; labels applied in the order M1, M3, M4, M2, then M5a / M5b / M5?)
- Note: Flat folder: no spec / repeat structure. Each distinct raw generator answer (sidecar rawResponse) is one generation; spec ids are unknown ("flat").
- Note: The matrix has 1 clean repeat(s); the plan asks for 3. Validity and kills use the 1 present.

## Metrics

| Metric | Value |
|---|---|
| DDR_union | 7/25 = 28.0% |
| DDR_per_generation | mean 28.0%, min 28.0%, max 28.0% (n=3) |
| False-alarm rate | 3/12 = 25.0% |
| Valid-scenario rate | 9/12 = 75.0% |
| Accepted / generated | 12/12 = 100.0% |
| Kill kinds | step 9, assertion 27 |
| Cross-check with stored detectedDefects | agrees |

## Scenarios per generation

| Generation | Specs | Complete | Generated | Accepted | Run | Valid | DDR |
|---|---|---|---|---|---|---|---|
| 1 | flat | yes | 4 | 4 | 4 | 3 | 7/25 |
| 2 | flat | yes | 4 | 4 | 4 | 3 | 7/25 |
| 3 | flat | yes | 4 | 4 | 4 | 3 | 7/25 |

## Defects (union)

| Defect | Feature | Trigger | Detected | Killed by | Kill kinds | Miss label |
|---|---|---|---|---|---|---|
| empty_accepted | login | negative_input | yes | b17576dc, 806ffecb, 95231ed1 | step 0 / assertion 3 | – |
| empty_password_accepted | login | negative_input | no | – | step 0 / assertion 0 | M5? |
| email_not_checked | login | negative_input | yes | 28edd35d, 7d8d9ed5, 8a34b481 | step 0 / assertion 3 | – |
| password_not_checked | login | negative_input | yes | 6484165e, ebead270, 463f9084 | step 0 / assertion 3 | – |
| password_prefix_match | login | specific_data | no | – | step 0 / assertion 0 | M5? |
| valid_shows_error | login | happy_path | no | – | step 0 / assertion 0 | M3 (M3b) |
| invalid_silent | login | negative_input | yes | 28edd35d, 6484165e, 7d8d9ed5, ebead270, 8a34b481, 463f9084 | step 0 / assertion 6 | – |
| wrong_error_text | login | negative_input | no | – | step 0 / assertion 0 | M5? |
| empty_error_missing | login | negative_input | yes | b17576dc, 806ffecb, 95231ed1 | step 0 / assertion 3 | – |
| success_with_error_toast | login | happy_path | no | – | step 0 / assertion 0 | M3 (M3b) |
| role_message_hidden | role | happy_path | no | – | step 0 / assertion 0 | M1 |
| valid_does_nothing | login | happy_path | no | – | step 0 / assertion 0 | M3 (M3b) |
| double_submit_required | login | happy_path | yes | 28edd35d, 6484165e, b17576dc, 7d8d9ed5, ebead270, 806ffecb, 8a34b481, 463f9084, 95231ed1 | step 0 / assertion 9 | – |
| login_btn_disabled | login | happy_path | yes | 28edd35d, 6484165e, b17576dc, 7d8d9ed5, ebead270, 806ffecb, 8a34b481, 463f9084, 95231ed1 | step 9 / assertion 0 | – |
| enter_key_ignored | login | alternate_path | no | – | step 0 / assertion 0 | M5b |
| counter_decrement_noop | counter | happy_path | no | – | step 0 / assertion 0 | M1 |
| logout_noop | logout | happy_path | no | – | step 0 / assertion 0 | M1 |
| counter_increment_by_two | counter | happy_path | no | – | step 0 / assertion 0 | M1 |
| counter_not_reset_on_logout | counter | multi_step | no | – | step 0 / assertion 0 | M1 |
| role_message_wrong_value | role | specific_data | no | – | step 0 / assertion 0 | M1 |
| page_indicator_stale | navigation | happy_path | no | – | step 0 / assertion 0 | M1 |
| no_hash_after_login | login | happy_path | no | – | step 0 / assertion 0 | M3 (M3b) |
| about_link_opens_settings | navigation | happy_path | no | – | step 0 / assertion 0 | M1 |
| settings_back_noop | navigation | multi_step | no | – | step 0 / assertion 0 | M1 |
| profile_link_dead | navigation | multi_step | no | – | step 0 / assertion 0 | M1 |

## Miss labels with evidence (union)

| Defect | Label | Reason | Evidence |
|---|---|---|---|
| empty_password_accepted | M5? | surviving scenarios are negative cases on the feature, but which invalid / empty input exposes the defect is not stored | feature login, trigger negative_input (categories negative_invalid_input/negative_empty)<br>touching: 42bf8de9-5c50[positive] step 1 "#email"; 28edd35d-43e1[negative_invalid_input] step 1 "#email"; 6484165e-806f[negative_invalid_input] step 1 "#email"; b17576dc-b858[negative_empty] step 1 "#login-btn"; 742d9ab3-8bdb[positive] step 1 "#email"; 7d8d9ed5-edaf[negative_invalid_input] step 1 "#email"; ebead270-5d1e[negative_invalid_input] step 1 "#email"; 806ffecb-5c3b[negative_empty] step 1 "#login-btn"; f94b12ef-7572[positive] step 1 "#email"; 8a34b481-1932[negative_invalid_input] step 1 "#email"; 463f9084-994d[negative_invalid_input] step 1 "#email"; 95231ed1-aafc[negative_empty] step 1 "#login-btn"<br>E=9, A=9 (28edd35d clean 1/1, 6484165e clean 1/1, b17576dc clean 1/1, 7d8d9ed5 clean 1/1, ebead270 clean 1/1, 806ffecb clean 1/1, 8a34b481 clean 1/1, 463f9084 clean 1/1, 95231ed1 clean 1/1), V=9<br>cells: 28edd35d=survived, 6484165e=survived, b17576dc=survived, 7d8d9ed5=survived, ebead270=survived, 806ffecb=survived, 8a34b481=survived, 463f9084=survived, 95231ed1=survived<br>oracle 28edd35d: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 6484165e: element_visible #error-message · flags [] · confidence high · not weak<br>oracle b17576dc: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 7d8d9ed5: element_visible #error-message · flags [] · confidence high · not weak<br>oracle ebead270: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 806ffecb: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 8a34b481: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 463f9084: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 95231ed1: element_visible #error-message · flags [] · confidence high · not weak<br>M5 rule: negative_input: E holds only negative scenarios; the needed input is not stored (plan A2)<br>survivor 28edd35d: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 6484165e: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor b17576dc: non-default actions [] · steps on non-login features 0 · fill/select on feature 0<br>survivor 7d8d9ed5: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor ebead270: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 806ffecb: non-default actions [] · steps on non-login features 0 · fill/select on feature 0<br>survivor 8a34b481: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 463f9084: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 95231ed1: non-default actions [] · steps on non-login features 0 · fill/select on feature 0 |
| password_prefix_match | M5? | surviving scenarios enter data on the feature, but the value that exposes the defect is not stored | feature login, trigger specific_data (categories any)<br>touching: 42bf8de9-5c50[positive] step 1 "#email"; 28edd35d-43e1[negative_invalid_input] step 1 "#email"; 6484165e-806f[negative_invalid_input] step 1 "#email"; b17576dc-b858[negative_empty] step 1 "#login-btn"; 742d9ab3-8bdb[positive] step 1 "#email"; 7d8d9ed5-edaf[negative_invalid_input] step 1 "#email"; ebead270-5d1e[negative_invalid_input] step 1 "#email"; 806ffecb-5c3b[negative_empty] step 1 "#login-btn"; f94b12ef-7572[positive] step 1 "#email"; 8a34b481-1932[negative_invalid_input] step 1 "#email"; 463f9084-994d[negative_invalid_input] step 1 "#email"; 95231ed1-aafc[negative_empty] step 1 "#login-btn"<br>E=12, A=12 (42bf8de9 clean 0/1, 28edd35d clean 1/1, 6484165e clean 1/1, b17576dc clean 1/1, 742d9ab3 clean 0/1, 7d8d9ed5 clean 1/1, ebead270 clean 1/1, 806ffecb clean 1/1, f94b12ef clean 0/1, 8a34b481 clean 1/1, 463f9084 clean 1/1, 95231ed1 clean 1/1), V=9<br>cells: 28edd35d=survived, 6484165e=survived, b17576dc=survived, 7d8d9ed5=survived, ebead270=survived, 806ffecb=survived, 8a34b481=survived, 463f9084=survived, 95231ed1=survived<br>oracle 28edd35d: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 6484165e: element_visible #error-message · flags [] · confidence high · not weak<br>oracle b17576dc: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 7d8d9ed5: element_visible #error-message · flags [] · confidence high · not weak<br>oracle ebead270: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 806ffecb: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 8a34b481: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 463f9084: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 95231ed1: element_visible #error-message · flags [] · confidence high · not weak<br>M5 rule: specific_data: data entered; needed value not stored (plan A2)<br>survivor 28edd35d: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 6484165e: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor b17576dc: non-default actions [] · steps on non-login features 0 · fill/select on feature 0<br>survivor 7d8d9ed5: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor ebead270: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 806ffecb: non-default actions [] · steps on non-login features 0 · fill/select on feature 0<br>survivor 8a34b481: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 463f9084: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 95231ed1: non-default actions [] · steps on non-login features 0 · fill/select on feature 0<br>note: specific_data: whether a scenario used the needed value is not computed (not in stored data); check by hand (plan v1.1 A2) |
| valid_shows_error | M3 (M3b) | touching scenarios were accepted but none is valid on the clean build | feature login, trigger happy_path (categories positive)<br>touching: 42bf8de9-5c50[positive] step 1 "#email"; 28edd35d-43e1[negative_invalid_input] step 1 "#email"; 6484165e-806f[negative_invalid_input] step 1 "#email"; b17576dc-b858[negative_empty] step 1 "#login-btn"; 742d9ab3-8bdb[positive] step 1 "#email"; 7d8d9ed5-edaf[negative_invalid_input] step 1 "#email"; ebead270-5d1e[negative_invalid_input] step 1 "#email"; 806ffecb-5c3b[negative_empty] step 1 "#login-btn"; f94b12ef-7572[positive] step 1 "#email"; 8a34b481-1932[negative_invalid_input] step 1 "#email"; 463f9084-994d[negative_invalid_input] step 1 "#email"; 95231ed1-aafc[negative_empty] step 1 "#login-btn"<br>E=3, A=3 (42bf8de9 clean 0/1, 742d9ab3 clean 0/1, f94b12ef clean 0/1), V=0 |
| wrong_error_text | M5? | surviving scenarios are negative cases on the feature, but which invalid / empty input exposes the defect is not stored | feature login, trigger negative_input (categories negative_invalid_input/negative_empty)<br>touching: 42bf8de9-5c50[positive] step 1 "#email"; 28edd35d-43e1[negative_invalid_input] step 1 "#email"; 6484165e-806f[negative_invalid_input] step 1 "#email"; b17576dc-b858[negative_empty] step 1 "#login-btn"; 742d9ab3-8bdb[positive] step 1 "#email"; 7d8d9ed5-edaf[negative_invalid_input] step 1 "#email"; ebead270-5d1e[negative_invalid_input] step 1 "#email"; 806ffecb-5c3b[negative_empty] step 1 "#login-btn"; f94b12ef-7572[positive] step 1 "#email"; 8a34b481-1932[negative_invalid_input] step 1 "#email"; 463f9084-994d[negative_invalid_input] step 1 "#email"; 95231ed1-aafc[negative_empty] step 1 "#login-btn"<br>E=9, A=9 (28edd35d clean 1/1, 6484165e clean 1/1, b17576dc clean 1/1, 7d8d9ed5 clean 1/1, ebead270 clean 1/1, 806ffecb clean 1/1, 8a34b481 clean 1/1, 463f9084 clean 1/1, 95231ed1 clean 1/1), V=9<br>cells: 28edd35d=survived, 6484165e=survived, b17576dc=survived, 7d8d9ed5=survived, ebead270=survived, 806ffecb=survived, 8a34b481=survived, 463f9084=survived, 95231ed1=survived<br>oracle 28edd35d: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 6484165e: element_visible #error-message · flags [] · confidence high · not weak<br>oracle b17576dc: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 7d8d9ed5: element_visible #error-message · flags [] · confidence high · not weak<br>oracle ebead270: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 806ffecb: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 8a34b481: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 463f9084: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 95231ed1: element_visible #error-message · flags [] · confidence high · not weak<br>M5 rule: negative_input: E holds only negative scenarios; the needed input is not stored (plan A2)<br>survivor 28edd35d: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 6484165e: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor b17576dc: non-default actions [] · steps on non-login features 0 · fill/select on feature 0<br>survivor 7d8d9ed5: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor ebead270: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 806ffecb: non-default actions [] · steps on non-login features 0 · fill/select on feature 0<br>survivor 8a34b481: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 463f9084: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 95231ed1: non-default actions [] · steps on non-login features 0 · fill/select on feature 0 |
| success_with_error_toast | M3 (M3b) | touching scenarios were accepted but none is valid on the clean build | feature login, trigger happy_path (categories positive)<br>touching: 42bf8de9-5c50[positive] step 1 "#email"; 28edd35d-43e1[negative_invalid_input] step 1 "#email"; 6484165e-806f[negative_invalid_input] step 1 "#email"; b17576dc-b858[negative_empty] step 1 "#login-btn"; 742d9ab3-8bdb[positive] step 1 "#email"; 7d8d9ed5-edaf[negative_invalid_input] step 1 "#email"; ebead270-5d1e[negative_invalid_input] step 1 "#email"; 806ffecb-5c3b[negative_empty] step 1 "#login-btn"; f94b12ef-7572[positive] step 1 "#email"; 8a34b481-1932[negative_invalid_input] step 1 "#email"; 463f9084-994d[negative_invalid_input] step 1 "#email"; 95231ed1-aafc[negative_empty] step 1 "#login-btn"<br>E=3, A=3 (42bf8de9 clean 0/1, 742d9ab3 clean 0/1, f94b12ef clean 0/1), V=0 |
| role_message_hidden | M1 | no generated scenario touches the feature with a matching category | feature role, trigger happy_path (categories positive)<br>touching: none |
| valid_does_nothing | M3 (M3b) | touching scenarios were accepted but none is valid on the clean build | feature login, trigger happy_path (categories positive)<br>touching: 42bf8de9-5c50[positive] step 1 "#email"; 28edd35d-43e1[negative_invalid_input] step 1 "#email"; 6484165e-806f[negative_invalid_input] step 1 "#email"; b17576dc-b858[negative_empty] step 1 "#login-btn"; 742d9ab3-8bdb[positive] step 1 "#email"; 7d8d9ed5-edaf[negative_invalid_input] step 1 "#email"; ebead270-5d1e[negative_invalid_input] step 1 "#email"; 806ffecb-5c3b[negative_empty] step 1 "#login-btn"; f94b12ef-7572[positive] step 1 "#email"; 8a34b481-1932[negative_invalid_input] step 1 "#email"; 463f9084-994d[negative_invalid_input] step 1 "#email"; 95231ed1-aafc[negative_empty] step 1 "#login-btn"<br>E=3, A=3 (42bf8de9 clean 0/1, 742d9ab3 clean 0/1, f94b12ef clean 0/1), V=0 |
| enter_key_ignored | M5b | no surviving scenario uses any non-default action (only fill / click / select): the alternate path is never exercised | feature login, trigger alternate_path (categories any)<br>touching: 42bf8de9-5c50[positive] step 1 "#email"; 28edd35d-43e1[negative_invalid_input] step 1 "#email"; 6484165e-806f[negative_invalid_input] step 1 "#email"; b17576dc-b858[negative_empty] step 1 "#login-btn"; 742d9ab3-8bdb[positive] step 1 "#email"; 7d8d9ed5-edaf[negative_invalid_input] step 1 "#email"; ebead270-5d1e[negative_invalid_input] step 1 "#email"; 806ffecb-5c3b[negative_empty] step 1 "#login-btn"; f94b12ef-7572[positive] step 1 "#email"; 8a34b481-1932[negative_invalid_input] step 1 "#email"; 463f9084-994d[negative_invalid_input] step 1 "#email"; 95231ed1-aafc[negative_empty] step 1 "#login-btn"<br>E=12, A=12 (42bf8de9 clean 0/1, 28edd35d clean 1/1, 6484165e clean 1/1, b17576dc clean 1/1, 742d9ab3 clean 0/1, 7d8d9ed5 clean 1/1, ebead270 clean 1/1, 806ffecb clean 1/1, f94b12ef clean 0/1, 8a34b481 clean 1/1, 463f9084 clean 1/1, 95231ed1 clean 1/1), V=9<br>cells: 28edd35d=survived, 6484165e=survived, b17576dc=survived, 7d8d9ed5=survived, ebead270=survived, 806ffecb=survived, 8a34b481=survived, 463f9084=survived, 95231ed1=survived<br>oracle 28edd35d: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 6484165e: element_visible #error-message · flags [] · confidence high · not weak<br>oracle b17576dc: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 7d8d9ed5: element_visible #error-message · flags [] · confidence high · not weak<br>oracle ebead270: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 806ffecb: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 8a34b481: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 463f9084: element_visible #error-message · flags [] · confidence high · not weak<br>oracle 95231ed1: element_visible #error-message · flags [] · confidence high · not weak<br>M5 rule: alternate_path: no step type outside fill/click/select<br>survivor 28edd35d: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 6484165e: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor b17576dc: non-default actions [] · steps on non-login features 0 · fill/select on feature 0<br>survivor 7d8d9ed5: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor ebead270: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 806ffecb: non-default actions [] · steps on non-login features 0 · fill/select on feature 0<br>survivor 8a34b481: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 463f9084: non-default actions [] · steps on non-login features 0 · fill/select on feature 2<br>survivor 95231ed1: non-default actions [] · steps on non-login features 0 · fill/select on feature 0<br>note: alternate_path: whether a scenario used the needed non-default interaction is not computed; check by hand (plan v1.1 A1, A2) |
| counter_decrement_noop | M1 | no generated scenario touches the feature with a matching category | feature counter, trigger happy_path (categories positive)<br>touching: none |
| logout_noop | M1 | no generated scenario touches the feature with a matching category | feature logout, trigger happy_path (categories positive)<br>touching: none |
| counter_increment_by_two | M1 | no generated scenario touches the feature with a matching category | feature counter, trigger happy_path (categories positive)<br>touching: none |
| counter_not_reset_on_logout | M1 | no generated scenario touches the feature with a matching category | feature counter, trigger multi_step (categories any)<br>touching: none<br>note: multi_step: whether a scenario performed the needed sequence is not computed; check by hand (plan v1.1 A1, A2) |
| role_message_wrong_value | M1 | no generated scenario touches the feature with a matching category | feature role, trigger specific_data (categories any)<br>touching: none<br>note: specific_data: whether a scenario used the needed value is not computed (not in stored data); check by hand (plan v1.1 A2) |
| page_indicator_stale | M1 | no generated scenario touches the feature with a matching category | feature navigation, trigger happy_path (categories positive)<br>touching: none |
| no_hash_after_login | M3 (M3b) | touching scenarios were accepted but none is valid on the clean build | feature login, trigger happy_path (categories positive)<br>touching: 42bf8de9-5c50[positive] step 1 "#email"; 28edd35d-43e1[negative_invalid_input] step 1 "#email"; 6484165e-806f[negative_invalid_input] step 1 "#email"; b17576dc-b858[negative_empty] step 1 "#login-btn"; 742d9ab3-8bdb[positive] step 1 "#email"; 7d8d9ed5-edaf[negative_invalid_input] step 1 "#email"; ebead270-5d1e[negative_invalid_input] step 1 "#email"; 806ffecb-5c3b[negative_empty] step 1 "#login-btn"; f94b12ef-7572[positive] step 1 "#email"; 8a34b481-1932[negative_invalid_input] step 1 "#email"; 463f9084-994d[negative_invalid_input] step 1 "#email"; 95231ed1-aafc[negative_empty] step 1 "#login-btn"<br>E=3, A=3 (42bf8de9 clean 0/1, 742d9ab3 clean 0/1, f94b12ef clean 0/1), V=0 |
| about_link_opens_settings | M1 | no generated scenario touches the feature with a matching category | feature navigation, trigger happy_path (categories positive)<br>touching: none |
| settings_back_noop | M1 | no generated scenario touches the feature with a matching category | feature navigation, trigger multi_step (categories any)<br>touching: none<br>note: multi_step: whether a scenario performed the needed sequence is not computed; check by hand (plan v1.1 A1, A2) |
| profile_link_dead | M1 | no generated scenario touches the feature with a matching category | feature navigation, trigger multi_step (categories any)<br>touching: none<br>note: multi_step: whether a scenario performed the needed sequence is not computed; check by hand (plan v1.1 A1, A2) |

- generation 1: 7/25 detected; misses M1 10, M2 0, M3 4, M4 0, M5a 0, M5b 1, M5? 3
- generation 2: 7/25 detected; misses M1 10, M2 0, M3 4, M4 0, M5a 0, M5b 1, M5? 3
- generation 3: 7/25 detected; misses M1 10, M2 0, M3 4, M4 0, M5a 0, M5b 1, M5? 3

## Kill matrix (union)

| Defect | 42bf8de9 | 28edd35d | 6484165e | b17576dc | 742d9ab3 | 7d8d9ed5 | ebead270 | 806ffecb | f94b12ef | 8a34b481 | 463f9084 | 95231ed1 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| empty_accepted | x | · | · | K | x | · | · | K | x | · | · | K |
| empty_password_accepted | x | · | · | · | x | · | · | · | x | · | · | · |
| email_not_checked | x | K | · | · | x | K | · | · | x | K | · | · |
| password_not_checked | x | · | K | · | x | · | K | · | x | · | K | · |
| password_prefix_match | x | · | · | · | x | · | · | · | x | · | · | · |
| valid_shows_error | x | · | · | · | x | · | · | · | x | · | · | · |
| invalid_silent | x | K | K | · | x | K | K | · | x | K | K | · |
| wrong_error_text | x | · | · | · | x | · | · | · | x | · | · | · |
| empty_error_missing | x | · | · | K | x | · | · | K | x | · | · | K |
| success_with_error_toast | x | · | · | · | x | · | · | · | x | · | · | · |
| role_message_hidden | x | · | · | · | x | · | · | · | x | · | · | · |
| valid_does_nothing | x | · | · | · | x | · | · | · | x | · | · | · |
| double_submit_required | x | K | K | K | x | K | K | K | x | K | K | K |
| login_btn_disabled | x | K | K | K | x | K | K | K | x | K | K | K |
| enter_key_ignored | x | · | · | · | x | · | · | · | x | · | · | · |
| counter_decrement_noop | x | · | · | · | x | · | · | · | x | · | · | · |
| logout_noop | x | · | · | · | x | · | · | · | x | · | · | · |
| counter_increment_by_two | x | · | · | · | x | · | · | · | x | · | · | · |
| counter_not_reset_on_logout | x | · | · | · | x | · | · | · | x | · | · | · |
| role_message_wrong_value | x | · | · | · | x | · | · | · | x | · | · | · |
| page_indicator_stale | x | · | · | · | x | · | · | · | x | · | · | · |
| no_hash_after_login | x | · | · | · | x | · | · | · | x | · | · | · |
| about_link_opens_settings | x | · | · | · | x | · | · | · | x | · | · | · |
| settings_back_noop | x | · | · | · | x | · | · | · | x | · | · | · |
| profile_link_dead | x | · | · | · | x | · | · | · | x | · | · | · |

K killed · survived · F flaky · x invalid scenario (false alarm) · L llm_error · - not run

## Scenario validity

| Scenario | Clean passes | Valid |
|---|---|---|
| 42bf8de9-5c50-4cdb-abc5-a5502523b7fa | 0/1 | no |
| 28edd35d-43e1-427d-93af-6821d2313b7c | 1/1 | yes |
| 6484165e-806f-47c8-b556-8b7dd8524de7 | 1/1 | yes |
| b17576dc-b858-405c-8c27-e296c4522cbe | 1/1 | yes |
| 742d9ab3-8bdb-4824-9167-208331c941f0 | 0/1 | no |
| 7d8d9ed5-edaf-404c-8b65-161263d13583 | 1/1 | yes |
| ebead270-5d1e-4a74-bee6-7573e4bb1505 | 1/1 | yes |
| 806ffecb-5c3b-47f4-afe7-197759156e9b | 1/1 | yes |
| f94b12ef-7572-4abb-98f7-1d0362ed0648 | 0/1 | no |
| 8a34b481-1932-43d8-9ae7-6fc28d1b2fec | 1/1 | yes |
| 463f9084-994d-4be5-bcb2-cb8f4d075c0a | 1/1 | yes |
| 95231ed1-aafc-467b-8471-90ea7084490d | 1/1 | yes |
