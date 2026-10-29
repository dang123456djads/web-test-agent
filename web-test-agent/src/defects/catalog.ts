import { z } from 'zod';

// ============================================================
// Seeded Defect Catalog – web-test-agent / src/defects/catalog.ts
// Phase 5 (RQ3): functional defects deliberately injected into
// demo-site/index.html via window.applyDefect(id).
//
// Design rules:
//  - One defect active at a time (first-order, like mutation testing).
//  - A defect changes BEHAVIOUR only, never selectors/DOM identity,
//    so it stays orthogonal to the UI/DOM mutation set (RQ2).
//  - Every defect must be observable with the existing assertion
//    language (url_contains | element_visible | element_text | no_error)
//    or as a step failure; otherwise RQ3 would measure the oracle
//    language instead of the agent.
//  - Every defect lists >= 1 hand-written reference scenario
//    (experiments/defects/reference-suite.json) that kills it,
//    proving the defect is detectable (no "equivalent mutants").
// ============================================================

export const DefectCategorySchema = z.enum([
  'validation', // input validation / authentication rules
  'feedback',   // messages shown to the user are wrong or missing
  'action',     // a control does not perform its action
  'state',      // application state is computed or kept wrongly
  'navigation', // routing / section switching is wrong
]);
export type DefectCategory = z.infer<typeof DefectCategorySchema>;

export const DefectFeatureSchema = z.enum(['login', 'counter', 'role', 'navigation', 'logout']);
export type DefectFeature = z.infer<typeof DefectFeatureSchema>;

/**
 * What kind of test is needed to expose the defect.
 * Used in RQ3 analysis to explain WHICH defects an agent misses.
 */
export const DefectTriggerSchema = z.enum([
  'happy_path',     // the main success flow of the feature exposes it
  'negative_input', // needs an invalid / empty input case
  'specific_data',  // needs a particular data value (e.g. a prefix of the password)
  'alternate_path', // needs a non-default interaction (e.g. Enter key)
  'multi_step',     // needs a longer sequence across features
]);
export type DefectTrigger = z.infer<typeof DefectTriggerSchema>;

export const DefectObservableSchema = z.enum([
  'url_contains',
  'element_visible',
  'element_text',
  'no_error',
  'step_failure',
]);
export type DefectObservable = z.infer<typeof DefectObservableSchema>;

export const SeededDefectSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]+$/),
  category: DefectCategorySchema,
  feature: DefectFeatureSchema,
  trigger: DefectTriggerSchema,
  title: z.string().min(1),
  /** Correct behaviour (the requirement the defect violates) */
  expectedBehavior: z.string().min(1),
  /** Behaviour of the site while the defect is active */
  defectiveBehavior: z.string().min(1),
  observableVia: z.array(DefectObservableSchema).min(1),
  /** Scenario ids in experiments/defects/reference-suite.json that kill this defect */
  referenceScenarios: z.array(z.string()).min(1),
});
export type SeededDefect = z.infer<typeof SeededDefectSchema>;

const CATALOG: SeededDefect[] = [
  // ── validation ────────────────────────────────────────────
  {
    id: 'empty_accepted',
    category: 'validation',
    feature: 'login',
    trigger: 'negative_input',
    title: 'Chấp nhận đăng nhập khi bỏ trống cả hai ô',
    expectedBehavior: 'Bỏ trống email và mật khẩu thì hiện lỗi "Vui lòng nhập đầy đủ email và mật khẩu."',
    defectiveBehavior: 'Vào thẳng Dashboard',
    observableVia: ['element_visible', 'element_text'],
    referenceScenarios: ['ref-login-empty-both'],
  },
  {
    id: 'empty_password_accepted',
    category: 'validation',
    feature: 'login',
    trigger: 'negative_input',
    title: 'Chấp nhận email đúng với mật khẩu trống',
    expectedBehavior: 'Mật khẩu trống thì hiện lỗi yêu cầu nhập đầy đủ',
    defectiveBehavior: 'Email đúng + mật khẩu trống vẫn vào Dashboard',
    observableVia: ['element_visible'],
    referenceScenarios: ['ref-login-empty-password'],
  },
  {
    id: 'email_not_checked',
    category: 'validation',
    feature: 'login',
    trigger: 'negative_input',
    title: 'Không kiểm tra email',
    expectedBehavior: 'Email sai thì hiện "Email hoặc mật khẩu không đúng."',
    defectiveBehavior: 'Email bất kỳ (khác rỗng) + mật khẩu đúng vẫn đăng nhập được',
    observableVia: ['element_visible'],
    referenceScenarios: ['ref-login-wrong-email'],
  },
  {
    id: 'password_not_checked',
    category: 'validation',
    feature: 'login',
    trigger: 'negative_input',
    title: 'Không kiểm tra mật khẩu',
    expectedBehavior: 'Mật khẩu sai thì hiện "Email hoặc mật khẩu không đúng."',
    defectiveBehavior: 'Email đúng + mật khẩu bất kỳ (khác rỗng) vẫn đăng nhập được',
    observableVia: ['element_visible', 'element_text'],
    referenceScenarios: ['ref-login-wrong-password', 'ref-login-password-prefix'],
  },
  {
    id: 'password_prefix_match',
    category: 'validation',
    feature: 'login',
    trigger: 'specific_data',
    title: 'So khớp mật khẩu theo tiền tố',
    expectedBehavior: 'Chỉ đúng mật khẩu "password123" mới đăng nhập được',
    defectiveBehavior: 'Mật khẩu là tiền tố của mật khẩu đúng (vd. "password") cũng được chấp nhận',
    observableVia: ['element_visible'],
    referenceScenarios: ['ref-login-password-prefix'],
  },

  // ── feedback ──────────────────────────────────────────────
  {
    id: 'valid_shows_error',
    category: 'feedback',
    feature: 'login',
    trigger: 'happy_path',
    title: 'Tài khoản đúng nhưng báo lỗi',
    expectedBehavior: 'Tài khoản đúng thì vào Dashboard, không có thông báo lỗi',
    defectiveBehavior: 'Hiện "Đăng nhập thất bại." và ở lại trang Login',
    observableVia: ['element_visible', 'no_error', 'url_contains'],
    referenceScenarios: ['ref-login-valid'],
  },
  {
    id: 'invalid_silent',
    category: 'feedback',
    feature: 'login',
    trigger: 'negative_input',
    title: 'Sai tài khoản nhưng không báo lỗi',
    expectedBehavior: 'Sai email/mật khẩu thì hiện thông báo lỗi',
    defectiveBehavior: 'Không hiện gì, người dùng không biết đã thất bại',
    observableVia: ['element_visible'],
    referenceScenarios: ['ref-login-wrong-password'],
  },
  {
    id: 'wrong_error_text',
    category: 'feedback',
    feature: 'login',
    trigger: 'negative_input',
    title: 'Sai nội dung thông báo lỗi',
    expectedBehavior: 'Sai mật khẩu thì hiện "Email hoặc mật khẩu không đúng."',
    defectiveBehavior: 'Hiện nhầm "Vui lòng nhập đầy đủ email và mật khẩu."',
    observableVia: ['element_text'],
    referenceScenarios: ['ref-login-wrong-password'],
  },
  {
    id: 'empty_error_missing',
    category: 'feedback',
    feature: 'login',
    trigger: 'negative_input',
    title: 'Bỏ trống ô nhưng không báo lỗi',
    expectedBehavior: 'Bỏ trống thì hiện lỗi yêu cầu nhập đầy đủ',
    defectiveBehavior: 'Không hiện gì, vẫn ở trang Login',
    observableVia: ['element_visible', 'element_text'],
    referenceScenarios: ['ref-login-empty-both'],
  },
  {
    id: 'success_with_error_toast',
    category: 'feedback',
    feature: 'login',
    trigger: 'happy_path',
    title: 'Đăng nhập thành công kèm thông báo lỗi giả',
    expectedBehavior: 'Vào Dashboard không có thông báo lỗi nào',
    defectiveBehavior: 'Vào Dashboard nhưng có thêm toast lỗi role="alert"',
    observableVia: ['no_error'],
    referenceScenarios: ['ref-login-valid'],
  },
  {
    id: 'role_message_hidden',
    category: 'feedback',
    feature: 'role',
    trigger: 'happy_path',
    title: 'Chọn vai trò không có xác nhận',
    expectedBehavior: 'Chọn vai trò thì hiện "Đã chọn vai trò: <vai trò>"',
    defectiveBehavior: 'Không hiện thông báo xác nhận',
    observableVia: ['element_visible', 'element_text'],
    referenceScenarios: ['ref-role-select'],
  },

  // ── action ────────────────────────────────────────────────
  {
    id: 'valid_does_nothing',
    category: 'action',
    feature: 'login',
    trigger: 'happy_path',
    title: 'Nút Đăng nhập không phản hồi với tài khoản đúng',
    expectedBehavior: 'Bấm Đăng nhập với tài khoản đúng thì vào Dashboard',
    defectiveBehavior: 'Không có gì xảy ra',
    observableVia: ['element_visible', 'url_contains'],
    referenceScenarios: ['ref-login-valid'],
  },
  {
    id: 'double_submit_required',
    category: 'action',
    feature: 'login',
    trigger: 'happy_path',
    title: 'Phải bấm Đăng nhập hai lần',
    expectedBehavior: 'Một lần bấm là đủ để xử lý đăng nhập',
    defectiveBehavior: 'Lần bấm đầu tiên bị bỏ qua',
    observableVia: ['element_visible', 'url_contains'],
    referenceScenarios: ['ref-login-valid'],
  },
  {
    id: 'login_btn_disabled',
    category: 'action',
    feature: 'login',
    trigger: 'happy_path',
    title: 'Nút Đăng nhập bị vô hiệu hoá',
    expectedBehavior: 'Nút Đăng nhập luôn bấm được',
    defectiveBehavior: 'Nút có thuộc tính disabled, không bấm được',
    observableVia: ['step_failure'],
    referenceScenarios: ['ref-login-valid'],
  },
  {
    id: 'enter_key_ignored',
    category: 'action',
    feature: 'login',
    trigger: 'alternate_path',
    title: 'Phím Enter không gửi form',
    expectedBehavior: 'Nhấn Enter ở form đăng nhập tương đương bấm nút Đăng nhập',
    defectiveBehavior: 'Nhấn Enter không có tác dụng',
    observableVia: ['element_visible'],
    referenceScenarios: ['ref-login-enter-key'],
  },
  {
    id: 'counter_decrement_noop',
    category: 'action',
    feature: 'counter',
    trigger: 'happy_path',
    title: 'Nút giảm counter không hoạt động',
    expectedBehavior: 'Bấm "−" thì counter giảm 1',
    defectiveBehavior: 'Counter giữ nguyên',
    observableVia: ['element_text'],
    referenceScenarios: ['ref-counter-decrement'],
  },
  {
    id: 'logout_noop',
    category: 'action',
    feature: 'logout',
    trigger: 'happy_path',
    title: 'Nút Đăng xuất không hoạt động',
    expectedBehavior: 'Bấm Đăng xuất thì quay về trang Login',
    defectiveBehavior: 'Vẫn ở Dashboard',
    observableVia: ['element_visible', 'step_failure'],
    referenceScenarios: ['ref-logout'],
  },

  // ── state ─────────────────────────────────────────────────
  {
    id: 'counter_increment_by_two',
    category: 'state',
    feature: 'counter',
    trigger: 'happy_path',
    title: 'Counter tăng sai bước',
    expectedBehavior: 'Bấm "+" thì counter tăng 1',
    defectiveBehavior: 'Counter tăng 2',
    observableVia: ['element_text'],
    referenceScenarios: ['ref-counter-increment'],
  },
  {
    id: 'counter_not_reset_on_logout',
    category: 'state',
    feature: 'counter',
    trigger: 'multi_step',
    title: 'Counter không reset khi đăng xuất',
    expectedBehavior: 'Đăng xuất rồi đăng nhập lại thì counter về 0',
    defectiveBehavior: 'Counter giữ giá trị của phiên trước',
    observableVia: ['element_text'],
    referenceScenarios: ['ref-counter-reset-after-logout'],
  },
  {
    id: 'role_message_wrong_value',
    category: 'state',
    feature: 'role',
    trigger: 'specific_data',
    title: 'Hiển thị sai vai trò đã chọn',
    expectedBehavior: 'Thông báo hiện đúng vai trò vừa chọn',
    defectiveBehavior: 'Luôn hiện "admin" bất kể chọn gì',
    observableVia: ['element_text'],
    referenceScenarios: ['ref-role-select'],
  },
  {
    id: 'page_indicator_stale',
    category: 'state',
    feature: 'navigation',
    trigger: 'happy_path',
    title: 'Chỉ báo trang hiện tại không cập nhật',
    expectedBehavior: '"Trang hiện tại" phản ánh đúng trang/section đang mở',
    defectiveBehavior: 'Luôn hiển thị "login"',
    observableVia: ['element_text'],
    referenceScenarios: ['ref-login-valid', 'ref-settings-back'],
  },

  // ── navigation ────────────────────────────────────────────
  {
    id: 'no_hash_after_login',
    category: 'navigation',
    feature: 'login',
    trigger: 'happy_path',
    title: 'URL không chuyển sang #dashboard sau đăng nhập',
    expectedBehavior: 'Đăng nhập thành công thì URL chứa #dashboard',
    defectiveBehavior: 'Dashboard hiện ra nhưng URL không đổi',
    observableVia: ['url_contains'],
    referenceScenarios: ['ref-login-valid'],
  },
  {
    id: 'about_link_opens_settings',
    category: 'navigation',
    feature: 'navigation',
    trigger: 'happy_path',
    title: 'Link About mở nhầm Settings',
    expectedBehavior: 'Bấm About thì hiện section "Về chúng tôi"',
    defectiveBehavior: 'Hiện section Settings',
    observableVia: ['element_visible', 'url_contains'],
    referenceScenarios: ['ref-nav-about'],
  },
  {
    id: 'settings_back_noop',
    category: 'navigation',
    feature: 'navigation',
    trigger: 'multi_step',
    title: 'Nút "Quay lại Dashboard" trong Settings không hoạt động',
    expectedBehavior: 'Bấm quay lại thì về Dashboard (URL #dashboard)',
    defectiveBehavior: 'Vẫn ở Settings',
    observableVia: ['url_contains', 'element_text'],
    referenceScenarios: ['ref-settings-back'],
  },
  {
    id: 'profile_link_dead',
    category: 'navigation',
    feature: 'navigation',
    trigger: 'multi_step',
    title: 'Link Profile không mở được',
    expectedBehavior: 'Bấm "Xem thông tin Profile" thì hiện section Profile',
    defectiveBehavior: 'Section Profile không hiện',
    observableVia: ['element_visible'],
    referenceScenarios: ['ref-nav-profile'],
  },
];

export const SEEDED_DEFECTS: readonly SeededDefect[] = Object.freeze(
  CATALOG.map((d) => SeededDefectSchema.parse(d))
);

export function getDefect(id: string): SeededDefect | undefined {
  return SEEDED_DEFECTS.find((d) => d.id === id);
}

/**
 * Select defects by explicit ids and/or categories. Unknown ids throw,
 * so a typo can never silently shrink the experiment.
 */
export function selectDefects(ids?: string[], categories?: DefectCategory[]): SeededDefect[] {
  let selected = [...SEEDED_DEFECTS];
  if (ids && ids.length > 0) {
    const unknown = ids.filter((id) => !getDefect(id));
    if (unknown.length > 0) {
      throw new Error(`Unknown defect id(s): ${unknown.join(', ')}`);
    }
    selected = selected.filter((d) => ids.includes(d.id));
  }
  if (categories && categories.length > 0) {
    selected = selected.filter((d) => categories.includes(d.category));
  }
  return selected;
}
