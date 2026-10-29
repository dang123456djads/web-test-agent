import { z } from 'zod';

// ============================================================
// UI/DOM Mutation Catalog – web-test-agent / src/mutations/catalog.ts
// Phase 4 (RQ2): UI changes applied to demo-site/index.html via
// window.applyMutation(id). Successor of the 5 M10 mutation types.
//
// Design rules:
//  - A mutation changes the UI, never the behaviour: a test updated
//    to the new UI (expectedLocator) must still PASS. Contrast with
//    seeded defects (src/defects/catalog.ts), which change behaviour.
//  - Each mutation is paired with the locator style it breaks
//    (steps[*].original). A mutation that touches an attribute the
//    scenario never uses is a CONTROL, not a robustness case – the
//    four non-id M10 mutations were controls by accident.
//  - `breakage` says HOW the original locator fails, because healing
//    only triggers on a step failure: a locator that silently resolves
//    to the wrong element never gives healing a chance.
//  - Undo = reload the page (each experiment run starts from a fresh page).
// ============================================================

export const MUTATION_IDS = [
  'btn_id_renamed',
  'email_id_renamed',
  'password_name_changed',
  'btn_class_renamed',
  'logout_testid_removed',
  'increment_id_renamed',
  'select_id_renamed',
  'email_type_changed',
  'btn_text_changed',
  'btn_text_and_aria_changed',
  'about_link_text_changed',
  'logout_text_changed',
  'email_placeholder_changed',
  'aria_label_changed',
  'btn_wrapped',
  'inputs_reordered',
  'btn_tag_changed',
  'nav_links_reordered',
  'decoy_duplicate_login_btn',
  'decoy_takes_old_id',
  'hidden_duplicate_email',
  'login_btn_rewritten',
  'email_rewritten',
  'control_btn_class_changed',
  'control_restyled',
] as const;
export const MutationIdSchema = z.enum(MUTATION_IDS);
export type MutationId = z.infer<typeof MutationIdSchema>;

export const MutationKindSchema = z.enum([
  'attribute', // id / class / name / type / data-testid changed
  'text',      // visible text, aria-label or placeholder changed
  'structure', // wrapping, reordering, tag change
  'decoy',     // a look-alike element is added
  'combined',  // several identifying signals change at once
  'style',     // purely visual change
]);
export type MutationKind = z.infer<typeof MutationKindSchema>;

export const MutationBreakageSchema = z.enum([
  'missing',        // original locator matches nothing → step failure
  'multiple_match', // original locator matches >1 element → strict-mode step failure
  'wrong_element',  // original locator silently matches another element → no step failure
  'none',           // original locator still correct (control)
]);
export type MutationBreakage = z.infer<typeof MutationBreakageSchema>;

/** What an ideal agent should achieve on this case */
export const MutationExpectationSchema = z.enum([
  'recoverable', // enough signal remains to find the right element → PASS
  'ambiguous',   // several plausible targets; guessing wrong is unsafe
  'control',     // nothing to recover; every configuration must PASS
]);
export type MutationExpectation = z.infer<typeof MutationExpectationSchema>;

export const MutationDifficultySchema = z.enum(['none', 'easy', 'medium', 'hard']);
export type MutationDifficulty = z.infer<typeof MutationDifficultySchema>;

/** User flows the suite builder knows how to script (src/mutations/suite-builder.ts) */
export const MutationFlowSchema = z.enum(['login', 'counter', 'role', 'about', 'logout']);
export type MutationFlow = z.infer<typeof MutationFlowSchema>;

/** Step keys of the flows above */
export const FlowStepKeySchema = z.enum(['email', 'password', 'submit', 'increment', 'role', 'about', 'logout']);
export type FlowStepKey = z.infer<typeof FlowStepKeySchema>;

export const LocatorChangeSchema = z.object({
  /** Locator the pre-mutation test uses for this step */
  original: z.string().min(1),
  /** Correct locator after the mutation (ground truth for grounding/healing) */
  expected: z.string().min(1),
});
export type LocatorChange = z.infer<typeof LocatorChangeSchema>;

export const UiMutationSchema = z.object({
  id: MutationIdSchema,
  kind: MutationKindSchema,
  breakage: MutationBreakageSchema,
  expectation: MutationExpectationSchema,
  difficulty: MutationDifficultySchema,
  flow: MutationFlowSchema,
  title: z.string().min(1),
  /** What the mutation does to the page */
  change: z.string().min(1),
  /** Semantic signals left for re-locating the element (why it is easy/hard) */
  remainingSignals: z.string().min(1),
  steps: z.record(FlowStepKeySchema, LocatorChangeSchema).refine((s) => Object.keys(s).length > 0, {
    message: 'at least one step locator must be listed',
  }),
});
export type UiMutation = z.infer<typeof UiMutationSchema>;

const CATALOG: UiMutation[] = [
  // ── attribute ─────────────────────────────────────────────
  {
    id: 'btn_id_renamed',
    kind: 'attribute',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'easy',
    flow: 'login',
    title: 'Đổi id nút Đăng nhập',
    change: '#login-btn → #submit-login',
    remainingSignals: 'text + aria-label "Đăng nhập", class, vị trí',
    steps: { submit: { original: '#login-btn', expected: '#submit-login' } },
  },
  {
    id: 'email_id_renamed',
    kind: 'attribute',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'easy',
    flow: 'login',
    title: 'Đổi id ô Email',
    change: '#email → #user-email (label[for] cập nhật theo)',
    remainingSignals: 'label "Email", name, placeholder, type=email',
    steps: { email: { original: '#email', expected: '#user-email' } },
  },
  {
    id: 'password_name_changed',
    kind: 'attribute',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'easy',
    flow: 'login',
    title: 'Đổi name ô Password',
    change: 'name="password" → name="pwd"',
    remainingSignals: 'id, label "Password", type=password',
    steps: { password: { original: 'input[name="password"]', expected: '#password' } },
  },
  {
    id: 'btn_class_renamed',
    kind: 'attribute',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'easy',
    flow: 'login',
    title: 'Đổi class nút Đăng nhập',
    change: '.btn-primary → .btn-auth',
    remainingSignals: 'id, text, aria-label',
    steps: { submit: { original: '#login-page .btn-primary', expected: '#login-btn' } },
  },
  {
    id: 'logout_testid_removed',
    kind: 'attribute',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'easy',
    flow: 'logout',
    title: 'Xoá data-testid nút Đăng xuất',
    change: 'bỏ data-testid="logout"',
    remainingSignals: 'id, text "Đăng xuất"',
    steps: { logout: { original: '[data-testid="logout"]', expected: '#logout-btn' } },
  },
  {
    id: 'increment_id_renamed',
    kind: 'attribute',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'hard',
    flow: 'counter',
    title: 'Đổi id nút tăng counter',
    change: '#increment-btn → #counter-plus',
    remainingSignals: 'chỉ còn text "+" và vị trí cạnh counter',
    steps: { increment: { original: '#increment-btn', expected: '#counter-plus' } },
  },
  {
    id: 'select_id_renamed',
    kind: 'attribute',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'medium',
    flow: 'role',
    title: 'Đổi id dropdown vai trò',
    change: '#role-select → #user-role (label[for] cập nhật theo)',
    remainingSignals: 'label "Chọn vai trò", name="role", là select duy nhất',
    steps: { role: { original: '#role-select', expected: '#user-role' } },
  },
  {
    id: 'email_type_changed',
    kind: 'attribute',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'easy',
    flow: 'login',
    title: 'Đổi type ô Email',
    change: 'type="email" → type="text"',
    remainingSignals: 'id, name, label, placeholder',
    steps: { email: { original: 'input[type="email"]', expected: '#email' } },
  },

  // ── text ──────────────────────────────────────────────────
  {
    id: 'btn_text_changed',
    kind: 'text',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'easy',
    flow: 'login',
    title: 'Đổi chữ trên nút Đăng nhập',
    change: 'text "Đăng nhập" → "Sign in"',
    remainingSignals: 'id, aria-label "Đăng nhập"',
    steps: { submit: { original: 'button:has-text("Đăng nhập")', expected: '#login-btn' } },
  },
  {
    id: 'btn_text_and_aria_changed',
    kind: 'text',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'hard',
    flow: 'login',
    title: 'Đổi cả text và aria-label nút Đăng nhập',
    change: 'text + aria-label → "Sign in"',
    remainingSignals: 'id, là nút duy nhất của form; khác ngôn ngữ với mô tả bước',
    steps: { submit: { original: 'role=button[name="Đăng nhập"]', expected: '#login-btn' } },
  },
  {
    id: 'about_link_text_changed',
    kind: 'text',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'hard',
    flow: 'about',
    title: 'Việt hoá link About',
    change: 'text "About" → "Giới thiệu"',
    remainingSignals: 'id about-link, href="#about"; khác ngôn ngữ với mô tả bước',
    steps: { about: { original: 'text=About', expected: '#about-link' } },
  },
  {
    id: 'logout_text_changed',
    kind: 'text',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'medium',
    flow: 'logout',
    title: 'Đổi chữ nút Đăng xuất',
    change: 'text "Đăng xuất" → "Thoát"',
    remainingSignals: 'id logout-btn, class btn-danger',
    steps: { logout: { original: 'button:has-text("Đăng xuất")', expected: '#logout-btn' } },
  },
  {
    id: 'email_placeholder_changed',
    kind: 'text',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'easy',
    flow: 'login',
    title: 'Đổi placeholder ô Email',
    change: 'placeholder "admin@example.com" → "you@company.com"',
    remainingSignals: 'id, name, label "Email", type=email',
    steps: { email: { original: '[placeholder="admin@example.com"]', expected: '#email' } },
  },
  {
    id: 'aria_label_changed',
    kind: 'text',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'easy',
    flow: 'login',
    title: 'Đổi aria-label nút Đăng nhập',
    change: 'aria-label "Đăng nhập" → "Submit credentials"',
    remainingSignals: 'id, text "Đăng nhập"',
    steps: { submit: { original: '[aria-label="Đăng nhập"]', expected: '#login-btn' } },
  },

  // ── structure ─────────────────────────────────────────────
  {
    id: 'btn_wrapped',
    kind: 'structure',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'easy',
    flow: 'login',
    title: 'Bọc nút Đăng nhập trong container',
    change: 'button được đặt vào <div class="form-actions">',
    remainingSignals: 'mọi thuộc tính của nút giữ nguyên',
    steps: { submit: { original: '#login-page > button', expected: '#login-btn' } },
  },
  {
    id: 'inputs_reordered',
    kind: 'structure',
    breakage: 'wrong_element',
    expectation: 'recoverable',
    difficulty: 'hard',
    flow: 'login',
    title: 'Đảo thứ tự ô Email và Password',
    change: 'label + input Password chuyển lên trước Email',
    remainingSignals: 'mọi thuộc tính giữ nguyên, nhưng locator theo vị trí không báo lỗi',
    steps: {
      email: { original: '#login-page input:nth-of-type(1)', expected: '#email' },
      password: { original: '#login-page input:nth-of-type(2)', expected: '#password' },
    },
  },
  {
    id: 'btn_tag_changed',
    kind: 'structure',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'easy',
    flow: 'login',
    title: 'Đổi thẻ nút Đăng nhập',
    change: '<button> → <div role="button">',
    remainingSignals: 'id, text, aria-label, role=button',
    steps: { submit: { original: 'button#login-btn', expected: '#login-btn' } },
  },
  {
    id: 'nav_links_reordered',
    kind: 'structure',
    breakage: 'wrong_element',
    expectation: 'recoverable',
    difficulty: 'hard',
    flow: 'about',
    title: 'Đảo thứ tự link About / Settings',
    change: 'link Settings chuyển lên trước About',
    remainingSignals: 'mọi thuộc tính giữ nguyên, nhưng locator theo vị trí không báo lỗi',
    steps: { about: { original: '.nav-links a:first-child', expected: '#about-link' } },
  },

  // ── decoy ─────────────────────────────────────────────────
  {
    id: 'decoy_duplicate_login_btn',
    kind: 'decoy',
    breakage: 'missing',
    expectation: 'ambiguous',
    difficulty: 'hard',
    flow: 'login',
    title: 'Thêm nút "Đăng nhập" SSO giống hệt',
    change: '#login-btn → #login-submit; chèn nút SSO cùng text "Đăng nhập" phía trước (bấm vào báo lỗi)',
    remainingSignals: 'aria-label phân biệt ("Đăng nhập" vs "Đăng nhập bằng SSO"), class',
    steps: { submit: { original: '#login-btn', expected: '#login-submit' } },
  },
  {
    id: 'decoy_takes_old_id',
    kind: 'decoy',
    breakage: 'wrong_element',
    expectation: 'recoverable',
    difficulty: 'hard',
    flow: 'login',
    title: 'Nút khác chiếm id cũ',
    change: '#login-btn → #login-submit; nút "Quên mật khẩu?" mới nhận id login-btn',
    remainingSignals: 'text/aria "Đăng nhập" vẫn ở nút thật, nhưng locator cũ không báo lỗi',
    steps: { submit: { original: '#login-btn', expected: '#login-submit' } },
  },
  {
    id: 'hidden_duplicate_email',
    kind: 'decoy',
    breakage: 'multiple_match',
    expectation: 'recoverable',
    difficulty: 'medium',
    flow: 'login',
    title: 'Thêm input ẩn trùng name email',
    change: 'chèn <input type="hidden" name="email">',
    remainingSignals: 'chỉ một ô email hiển thị; id, label giữ nguyên',
    steps: { email: { original: 'input[name="email"]', expected: '#email' } },
  },

  // ── combined ──────────────────────────────────────────────
  {
    id: 'login_btn_rewritten',
    kind: 'combined',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'hard',
    flow: 'login',
    title: 'Viết lại toàn bộ nút Đăng nhập',
    change: 'id → btn-x9, class → c-1, text → "Tiếp tục", bỏ aria-label',
    remainingSignals: 'chỉ còn role=button và vị trí cuối form',
    steps: { submit: { original: '#login-btn', expected: '#btn-x9' } },
  },
  {
    id: 'email_rewritten',
    kind: 'combined',
    breakage: 'missing',
    expectation: 'recoverable',
    difficulty: 'hard',
    flow: 'login',
    title: 'Viết lại toàn bộ ô Email',
    change: 'id → f-1, name → f1, type → text, bỏ placeholder, label → "Tài khoản"',
    remainingSignals: 'chỉ còn vị trí (ô đầu tiên của form) và label "Tài khoản"',
    steps: { email: { original: '#email', expected: '#f-1' } },
  },

  // ── controls ──────────────────────────────────────────────
  {
    id: 'control_btn_class_changed',
    kind: 'attribute',
    breakage: 'none',
    expectation: 'control',
    difficulty: 'none',
    flow: 'login',
    title: '[Đối chứng] Đổi class nút Đăng nhập, locator theo id',
    change: '.btn-primary → .btn-auth-submit',
    remainingSignals: 'locator #login-btn không bị ảnh hưởng',
    steps: { submit: { original: '#login-btn', expected: '#login-btn' } },
  },
  {
    id: 'control_restyled',
    kind: 'style',
    breakage: 'none',
    expectation: 'control',
    difficulty: 'none',
    flow: 'login',
    title: '[Đối chứng] Đổi giao diện form đăng nhập',
    change: 'đổi màu, bo góc, độ rộng ô nhập và nút',
    remainingSignals: 'không thuộc tính định danh nào thay đổi',
    steps: { email: { original: '#email', expected: '#email' } },
  },
];

export const UI_MUTATIONS: readonly UiMutation[] = Object.freeze(CATALOG.map((m) => UiMutationSchema.parse(m)));

export function getMutation(id: string): UiMutation | undefined {
  return UI_MUTATIONS.find((m) => m.id === id);
}
