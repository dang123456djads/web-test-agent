import {
  RequirementScenarioValidator,
  ValidationContext,
  checkCoverageGaps,
  SetValidationResult,
} from '../../src/generator/requirement-validator';
import { RawGeneratedScenario } from '../../src/generator/types';
import { CompactElement, PageSignal } from '../../src/observer/types';
import { DEMO_SITE_URL } from '../../src/experiment/project-paths';

describe('RequirementScenarioValidator (Thesis RQ1 Slice 1)', () => {
  let validator: RequirementScenarioValidator;
  let mockContext: ValidationContext;

  const mockObservedElements: CompactElement[] = [
    {
      tag: 'input',
      role: 'textbox',
      accessibleName: 'Email',
      id: 'email',
      name: 'email',
      placeholder: 'admin@example.com',
      type: 'email',
      nearbyLabel: 'Email',
    },
    {
      tag: 'input',
      role: 'textbox',
      accessibleName: 'Password',
      id: 'password',
      name: 'password',
      placeholder: '••••••••',
      type: 'password',
      nearbyLabel: 'Password',
    },
    {
      tag: 'button',
      role: 'button',
      accessibleName: 'Đăng nhập',
      id: 'login-btn',
      visibleText: 'Đăng nhập',
    },
  ];

  const mockPageSignals: PageSignal[] = [
    {
      selector: 'h1',
      tag: 'h1',
      type: 'heading',
      text: '🤖 Web Test Agent',
      visible: true,
    },
    {
      selector: 'h2',
      tag: 'h2',
      type: 'heading',
      text: 'Demo Site – Login',
      visible: true,
    },
    {
      selector: '#error-message',
      tag: 'div',
      type: 'feedback',
      text: 'Vui lòng nhập đầy đủ email và mật khẩu.',
      visible: false,
    },
  ];

  beforeEach(() => {
    validator = new RequirementScenarioValidator();
    mockContext = {
      url: DEMO_SITE_URL,
      requirement: 'Kiểm thử đăng nhập: tài khoản đúng, sai username, sai password, bỏ trống ô',
      testData: 'valid: admin@example.com / password123',
      expectedOutcomes: 'valid login -> URL contains #dashboard',
      observedElements: mockObservedElements,
      pageSignals: mockPageSignals,
    };
  });

  // Test 1: url_contains with string placed in "target" and "expected" empty
  it('1. should reject url_contains with string in target and expected empty', () => {
    const scenario: RawGeneratedScenario = {
      name: 'Misconfigured URL assertion',
      description: 'Tests url_contains with misplaced target',
      category: 'positive',
      isPositive: true,
      steps: [
        {
          order: 1,
          action: { type: 'fill', target_description: '#email', value: 'admin@example.com' },
          targetDescription: 'Email',
        },
        {
          order: 2,
          action: { type: 'click', target_description: '#login-btn' },
          targetDescription: 'Login button',
        },
      ],
      assertions: [
        {
          type: 'url_contains',
          target: '#dashboard',
          expected: '', // empty!
          description: 'URL should contain hash',
        },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, mockContext);
    expect(verdict.accepted).toBe(false);
    expect(verdict.rejectionReason).toContain('url_contains');
    expect(verdict.rejectionReason).toContain('expected');
    expect(verdict.validationFlags).toContain('missing_assertion_expected');
  });

  // Test 2: element_text with no "expected"
  it('2. should reject element_text with no expected text', () => {
    const scenario: RawGeneratedScenario = {
      name: 'Missing expected text assertion',
      description: 'Tests element_text without expected text',
      category: 'positive',
      isPositive: true,
      steps: [
        {
          order: 1,
          action: { type: 'click', target_description: '#login-btn' },
          targetDescription: 'Login button',
        },
      ],
      assertions: [
        {
          type: 'element_text',
          target: '#error-message',
          expected: '', // missing/empty!
          description: 'Verify error text',
        },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, mockContext);
    expect(verdict.accepted).toBe(false);
    expect(verdict.rejectionReason).toContain('element_text');
    expect(verdict.rejectionReason).toContain('expected');
    expect(verdict.validationFlags).toContain('missing_assertion_expected');
  });

  // Test 3: no_error inside a negative_invalid_input scenario
  it('3. should reject no_error inside a negative_invalid_input scenario', () => {
    const scenario: RawGeneratedScenario = {
      name: 'Contradictory negative scenario',
      description: 'Negative scenario asserting no error occurred',
      category: 'negative_invalid_input',
      isPositive: false,
      steps: [
        {
          order: 1,
          action: { type: 'fill', target_description: '#email', value: 'wrong@example.com' },
          targetDescription: 'Email',
        },
        {
          order: 2,
          action: { type: 'click', target_description: '#login-btn' },
          targetDescription: 'Login button',
        },
      ],
      assertions: [
        {
          type: 'no_error',
          description: 'No error should occur (contradictory)',
        },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, mockContext);
    expect(verdict.accepted).toBe(false);
    expect(verdict.rejectionReason).toContain('negative_invalid_input');
    expect(verdict.validationFlags).toContain('invalid_no_error_in_negative_scenario');
  });

  // Test 4: assertion type outside the allowed four
  it('4. should reject an assertion type outside the allowed four', () => {
    const scenario: RawGeneratedScenario = {
      name: 'Unsupported assertion type scenario',
      description: 'Contains custom HTTP status assertion',
      category: 'positive',
      isPositive: true,
      steps: [
        {
          order: 1,
          action: { type: 'click', target_description: '#login-btn' },
          targetDescription: 'Login button',
        },
      ],
      assertions: [
        {
          type: 'status_code_200' as any, // invalid type!
          description: 'Verify HTTP status 200',
        },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, mockContext);
    expect(verdict.accepted).toBe(false);
    expect(verdict.supportedAssertions).toBe(false);
    expect(verdict.invalidAssertionTypes).toContain('status_code_200');
    expect(verdict.rejectionReason).toContain('status_code_200');
  });

  // Test 5: step that targets an element not in the observed list
  it('5. should reject a step that targets a non-existent element', () => {
    const scenario: RawGeneratedScenario = {
      name: 'Hallucinated target step',
      description: 'Step targets an element not in DOM',
      category: 'positive',
      isPositive: true,
      steps: [
        {
          order: 1,
          action: { type: 'click', target_description: '#completely-fabricated-submit-btn' },
          targetDescription: 'Fabricated submit button',
        },
      ],
      assertions: [
        {
          type: 'no_error',
          description: 'No error',
        },
      ],
      oracle_confidence: 'low',
    };

    const verdict = validator.validate(scenario, mockContext);
    expect(verdict.accepted).toBe(false);
    expect(verdict.grounded).toBe(false);
    expect(verdict.groundedStepRatio).toBe(0);
    expect(verdict.rejectionReason).toContain('ungrounded');
    expect(verdict.validationFlags).toContain('ungrounded_steps_detected');
  });

  // Test 6: element_text "expected" string that appears neither on page nor in requirement
  it('6. should reject invented exact oracle text wording', () => {
    const scenario: RawGeneratedScenario = {
      name: 'Invented error text scenario',
      description: 'Asserts fabricated error text',
      category: 'negative_invalid_input',
      isPositive: false,
      steps: [
        {
          order: 1,
          action: { type: 'fill', target_description: '#email', value: 'bad@bad.com' },
          targetDescription: 'Email',
        },
        {
          order: 2,
          action: { type: 'click', target_description: '#login-btn' },
          targetDescription: 'Login button',
        },
      ],
      assertions: [
        {
          type: 'element_text',
          target: '#error-message',
          expected: 'CRITICAL SECURITY ALERT: Unauthorized intrusion detected!', // fabricated text!
          description: 'Verify invented warning',
        },
      ],
      oracle_confidence: 'high', // high confidence despite invented text!
    };

    const verdict = validator.validate(scenario, mockContext);
    expect(verdict.accepted).toBe(false);
    expect(verdict.validationFlags).toContain('invented_oracle_text');
    expect(verdict.rejectionReason).toContain('Invented exact oracle text wording');
  });

  // Test 7: old category value such as "invalid_username"
  it('7. should reject an old category value such as invalid_username', () => {
    const scenario: RawGeneratedScenario = {
      name: 'Old category scenario',
      description: 'Uses legacy invalid_username category',
      category: 'invalid_username' as any, // old category!
      isPositive: false,
      steps: [
        {
          order: 1,
          action: { type: 'click', target_description: '#login-btn' },
          targetDescription: 'Login button',
        },
      ],
      assertions: [
        {
          type: 'element_visible',
          target: '#error-message',
          description: 'Verify error visible',
        },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, mockContext);
    expect(verdict.accepted).toBe(false);
    expect(verdict.rejectionReason).toContain('Invalid category "invalid_username"');
    expect(verdict.validationFlags).toContain('invalid_category_invalid_username');
  });

  // Positive Test: well-formed scenario passes with no flags
  it('8. should accept a well-formed positive scenario without rejection flags', () => {
    const scenario: RawGeneratedScenario = {
      name: 'Valid credentials login',
      description: 'Logs in with valid credentials and asserts hash change',
      category: 'positive',
      isPositive: true,
      preconditions: ['Page is loaded at target URL'],
      steps: [
        {
          order: 1,
          action: { type: 'fill', target_description: '#email', value: 'admin@example.com' },
          targetDescription: 'Email field',
        },
        {
          order: 2,
          action: { type: 'fill', target_description: '#password', value: 'password123' },
          targetDescription: 'Password field',
        },
        {
          order: 3,
          action: { type: 'click', target_description: '#login-btn' },
          targetDescription: 'Login button',
        },
      ],
      assertions: [
        {
          type: 'url_contains',
          expected: '#dashboard',
          description: 'Verify URL contains #dashboard',
        },
      ],
      oracle_confidence: 'high',
      oracle_confidence_reason: 'Expected hash change specified in expected outcomes',
    };

    const verdict = validator.validate(scenario, mockContext);
    expect(verdict.accepted).toBe(true);
    expect(verdict.zodValid).toBe(true);
    expect(verdict.grounded).toBe(true);
    expect(verdict.groundedStepRatio).toBe(1.0);
    expect(verdict.runnable).toBe(true);
    expect(verdict.rejectionReason).toBeUndefined();
    expect(verdict.validationFlags).toEqual([]);
    expect(verdict.testCase).toBeDefined();
    expect(verdict.testCase?.steps.length).toBe(3);
    expect(verdict.testCase?.assertions.length).toBe(1);
  });

  // Test 9 (Step 4a.1): negative scenario titled "Đăng nhập thất bại với thông tin không đúng" with isPositive=false is NOT flipped to positive
  it('9. negative scenario titled "Đăng nhập thất bại với thông tin không đúng" with isPositive=false is NOT flipped to positive', () => {
    const scenario: RawGeneratedScenario = {
      name: 'Đăng nhập thất bại với thông tin không đúng',
      description: 'Tests negative login with invalid password',
      category: 'negative_invalid_input',
      isPositive: false,
      steps: [
        {
          order: 1,
          action: { type: 'fill', target_description: '#email', value: 'admin@example.com' },
          targetDescription: 'Email',
        },
        {
          order: 2,
          action: { type: 'fill', target_description: '#password', value: 'wrongpassword' },
          targetDescription: 'Password',
        },
        {
          order: 3,
          action: { type: 'click', target_description: '#login-btn' },
          targetDescription: 'Login button',
        },
      ],
      assertions: [
        {
          type: 'element_visible',
          target: '#error-message',
          description: 'Verify error message is displayed',
        },
      ],
      oracle_confidence: 'medium',
    };

    const verdict = validator.validate(scenario, mockContext);
    expect(verdict.isPositive).toBe(false);
    expect(verdict.validationFlags).not.toContain('invented_test_data');
    expect(verdict.accepted).toBe(true);
    expect(verdict.runnable).toBe(true);
  });

  // Test 10 (Step 4a.2): positive scenario asserting #message with no expectedOutcomes -> flagged outcome_unobservable, confidence low, excluded from verifiedCount
  it('10. positive scenario asserting #message with no expectedOutcomes -> flagged outcome_unobservable, confidence low, excluded from verifiedCount', () => {
    const contextWithoutOutcomes: ValidationContext = {
      ...mockContext,
      expectedOutcomes: '',
    };

    const scenario: RawGeneratedScenario = {
      name: 'Valid login asserting #message without expected outcomes',
      description: 'Tests positive login asserting message container',
      category: 'positive',
      isPositive: true,
      steps: [
        {
          order: 1,
          action: { type: 'fill', target_description: '#email', value: 'admin@example.com' },
          targetDescription: 'Email',
        },
        {
          order: 2,
          action: { type: 'fill', target_description: '#password', value: 'password123' },
          targetDescription: 'Password',
        },
        {
          order: 3,
          action: { type: 'click', target_description: '#login-btn' },
          targetDescription: 'Login button',
        },
      ],
      assertions: [
        {
          type: 'element_visible',
          target: '#message',
          description: 'Verify message container is visible',
        },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, contextWithoutOutcomes);
    expect(verdict.accepted).toBe(true);
    expect(verdict.validationFlags).toContain('outcome_unobservable');
    expect(verdict.oracleConfidence).toBe('low');

    // Check exclusion from verifiedCount:
    const isVerified =
      verdict.accepted &&
      !verdict.validationFlags.includes('weak_oracle') &&
      !verdict.validationFlags.includes('outcome_unobservable');
    expect(isVerified).toBe(false);
  });

  // Test 11 (Step 4a.3): the same scenario with expectedOutcomes "URL contains #dashboard and #dashboard-page visible" asserting url_contains "#dashboard" -> accepted, counted as verified
  it('11. positive scenario with expectedOutcomes "URL contains #dashboard and #dashboard-page visible" asserting url_contains "#dashboard" -> accepted, counted as verified', () => {
    const contextWithOutcomes: ValidationContext = {
      ...mockContext,
      expectedOutcomes: 'URL contains #dashboard and #dashboard-page visible',
    };

    const scenario: RawGeneratedScenario = {
      name: 'Valid login asserting #dashboard with expected outcomes',
      description: 'Tests positive login with explicit expected outcomes',
      category: 'positive',
      isPositive: true,
      steps: [
        {
          order: 1,
          action: { type: 'fill', target_description: '#email', value: 'admin@example.com' },
          targetDescription: 'Email',
        },
        {
          order: 2,
          action: { type: 'fill', target_description: '#password', value: 'password123' },
          targetDescription: 'Password',
        },
        {
          order: 3,
          action: { type: 'click', target_description: '#login-btn' },
          targetDescription: 'Login button',
        },
      ],
      assertions: [
        {
          type: 'url_contains',
          expected: '#dashboard',
          description: 'Verify URL contains #dashboard',
        },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, contextWithOutcomes);
    expect(verdict.accepted).toBe(true);
    expect(verdict.validationFlags).not.toContain('outcome_unobservable');
    expect(verdict.oracleConfidence).toBe('high');

    // Counted as verified:
    const isVerified =
      verdict.accepted &&
      !verdict.validationFlags.includes('weak_oracle') &&
      !verdict.validationFlags.includes('outcome_unobservable');
    expect(isVerified).toBe(true);
  });

  // Test 12 (Step 4a.4): a negative scenario with element_visible(#error-message) -> accepted, confidence "medium"
  it('12. negative scenario with element_visible(#error-message) -> accepted, confidence "medium"', () => {
    const contextWithoutOutcomes: ValidationContext = {
      ...mockContext,
      expectedOutcomes: '',
    };

    const scenario: RawGeneratedScenario = {
      name: 'Negative scenario asserting error container',
      description: 'Tests error handling visibility',
      category: 'negative_invalid_input',
      isPositive: false,
      steps: [
        {
          order: 1,
          action: { type: 'fill', target_description: '#email', value: 'invalid@test.com' },
          targetDescription: 'Email',
        },
        {
          order: 2,
          action: { type: 'click', target_description: '#login-btn' },
          targetDescription: 'Login button',
        },
      ],
      assertions: [
        {
          type: 'element_visible',
          target: '#error-message',
          description: 'Verify error container visible',
        },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, contextWithoutOutcomes);
    expect(verdict.accepted).toBe(true);
    expect(verdict.oracleConfidence).toBe('medium');
    expect(verdict.oracleConfidenceReason).toBe('container visibility only, wording unverified');
    expect(verdict.validationFlags).not.toContain('outcome_unobservable');
  });

  // Test 13 (Step 4a.5): isPositive=true with category "negative_empty" -> flag positivity_mismatch
  it('13. isPositive=true with category "negative_empty" -> flag positivity_mismatch', () => {
    const scenario: RawGeneratedScenario = {
      name: 'Contradictory positive flag with negative category',
      description: 'Tests positivity cross-check',
      category: 'negative_empty',
      isPositive: true,
      steps: [
        {
          order: 1,
          action: { type: 'click', target_description: '#login-btn' },
          targetDescription: 'Login button',
        },
      ],
      assertions: [
        {
          type: 'element_visible',
          target: '#error-message',
          description: 'Verify error message',
        },
      ],
      oracle_confidence: 'medium',
    };

    const verdict = validator.validate(scenario, mockContext);
    expect(verdict.validationFlags).toContain('positivity_mismatch');
    expect(verdict.isPositive).toBe(false);
  });

  // Test 14 (Step 1c): empty / whitespace name does not ground nonexistent selector
  it('14. empty or whitespace name does not falsely ground nonexistent targets', () => {
    const ctx: ValidationContext = {
      ...mockContext,
      observedElements: [
        { tag: 'input', role: 'textbox', id: 'empty-el', name: '' },
        { tag: 'input', role: 'textbox', id: 'ws-el', name: '   ' },
        { tag: 'button', role: 'button', id: 'btn-blank', visibleText: '' },
      ],
    };

    const scenario: RawGeneratedScenario = {
      name: 'Nonexistent selector test',
      description: 'Testing empty name guard',
      category: 'positive',
      isPositive: true,
      steps: [
        {
          order: 1,
          action: { type: 'click', target_description: '#does-not-exist' },
          targetDescription: 'some description',
        },
      ],
      assertions: [{ type: 'no_error', description: 'no error' }],
      oracle_confidence: 'low',
    };

    const verdict = validator.validate(scenario, ctx);
    expect(verdict.grounded).toBe(false);
    expect(verdict.stepGrounding[0].grounded).toBe(false);
  });

  // Test 15 (Step 1c): short name does not substring match unrelated target text, but allows exact match
  it('15. short name under 4 chars prevents substring false positives but allows exact match', () => {
    const ctx: ValidationContext = {
      ...mockContext,
      observedElements: [
        { tag: 'input', role: 'textbox', id: 'some-field', name: 'id' },
        { tag: 'button', role: 'button', id: 'btn-submit', name: 'to' },
      ],
    };

    // Substring target: "valid input" contains "id" -> MUST NOT match
    const scenarioSubstring: RawGeneratedScenario = {
      name: 'Substring match attempt',
      description: 'Testing substring match on short name',
      category: 'positive',
      isPositive: true,
      steps: [
        {
          order: 1,
          action: { type: 'fill', target_description: 'valid input', value: 'test' },
          targetDescription: 'valid input',
        },
      ],
      assertions: [{ type: 'no_error', description: 'no error' }],
      oracle_confidence: 'low',
    };

    const verdictSub = validator.validate(scenarioSubstring, ctx);
    expect(verdictSub.grounded).toBe(false);
    expect(verdictSub.stepGrounding[0].grounded).toBe(false);

    // Exact match target: "id" matches name="id" -> MUST match
    const scenarioExact: RawGeneratedScenario = {
      name: 'Exact match attempt',
      description: 'Testing exact match on short name',
      category: 'positive',
      isPositive: true,
      steps: [
        {
          order: 1,
          action: { type: 'fill', target_description: 'id', value: 'test' },
          targetDescription: 'id',
        },
      ],
      assertions: [{ type: 'no_error', description: 'no error' }],
      oracle_confidence: 'low',
    };

    const verdictExact = validator.validate(scenarioExact, ctx);
    expect(verdictExact.grounded).toBe(true);
    expect(verdictExact.stepGrounding[0].grounded).toBe(true);
    expect(verdictExact.stepGrounding[0].matchedSelector).toBe('[name="id"]');
  });

  // Test 16 (Step 1c): a genuinely nonexistent selector -> ungrounded
  it('16. genuinely nonexistent selector comes out ungrounded', () => {
    const scenario: RawGeneratedScenario = {
      name: 'Genuinely nonexistent selector',
      description: 'Target does not exist in observed elements',
      category: 'positive',
      isPositive: true,
      steps: [
        {
          order: 1,
          action: { type: 'click', target_description: '#completely-nonexistent-selector' },
          targetDescription: 'Nonexistent',
        },
      ],
      assertions: [{ type: 'no_error', description: 'no error' }],
      oracle_confidence: 'low',
    };

    const verdict = validator.validate(scenario, mockContext);
    expect(verdict.grounded).toBe(false);
    expect(verdict.stepGrounding[0].grounded).toBe(false);
    expect(verdict.validationFlags).toContain('ungrounded_step_1');
  });

  // Test 17 (Step 1c): #email present -> grounded
  it('17. #email present comes out grounded', () => {
    const scenario: RawGeneratedScenario = {
      name: 'Existing email selector',
      description: 'Target exists in observed elements',
      category: 'positive',
      isPositive: true,
      steps: [
        {
          order: 1,
          action: { type: 'fill', target_description: '#email', value: 'admin@example.com' },
          targetDescription: 'Email',
        },
      ],
      assertions: [{ type: 'no_error', description: 'no error' }],
      oracle_confidence: 'low',
    };

    const verdict = validator.validate(scenario, mockContext);
    expect(verdict.grounded).toBe(true);
    expect(verdict.stepGrounding[0].grounded).toBe(true);
    expect(verdict.stepGrounding[0].matchedSelector).toBe('#email');
  });

  // Test 18 (Step 1d): undefined fill value -> rejected with missing_required_value
  it('18. fill step with undefined value is rejected with missing_required_value', () => {
    const scenario: RawGeneratedScenario = {
      name: 'Missing fill value',
      description: 'Fill step without a value property',
      category: 'positive',
      isPositive: true,
      steps: [
        {
          order: 1,
          action: { type: 'fill', target_description: '#email' } as any,
          targetDescription: 'Email',
        },
      ],
      assertions: [{ type: 'no_error', description: 'no error' }],
      oracle_confidence: 'low',
    };

    const verdict = validator.validate(scenario, mockContext);
    expect(verdict.accepted).toBe(false);
    expect(verdict.rejectionReason).toBe('missing_required_value');
    expect(verdict.validationFlags).toContain('missing_required_value');
  });

  // Test 19 (Step 1d): "" in negative_empty -> accepted with intentional_empty_input flag
  it('19. fill step with empty string "" in negative_empty is accepted with intentional_empty_input flag', () => {
    const scenario: RawGeneratedScenario = {
      name: 'Intentional empty fields submission',
      description: 'Submits form with empty email and password',
      category: 'negative_empty',
      isPositive: false,
      steps: [
        {
          order: 1,
          action: { type: 'fill', target_description: '#email', value: '' },
          targetDescription: 'Email',
        },
        {
          order: 2,
          action: { type: 'fill', target_description: '#password', value: '' },
          targetDescription: 'Password',
        },
        {
          order: 3,
          action: { type: 'click', target_description: '#login-btn' },
          targetDescription: 'Login button',
        },
      ],
      assertions: [
        {
          type: 'element_visible',
          target: '#error-message',
          description: 'Verify error is shown',
        },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, mockContext);
    expect(verdict.accepted).toBe(true);
    expect(verdict.validationFlags).toContain('intentional_empty_input');
    expect(verdict.validationFlags).not.toContain('empty_value_not_allowed');
  });

  // Test 20 (Step 1d): "" in a positive scenario -> rejected with empty_value_not_allowed
  it('20. fill step with empty string "" in a positive scenario is rejected with empty_value_not_allowed', () => {
    const scenario: RawGeneratedScenario = {
      name: 'Positive scenario with empty string',
      description: 'Empty value where valid credential expected',
      category: 'positive',
      isPositive: true,
      steps: [
        {
          order: 1,
          action: { type: 'fill', target_description: '#email', value: '' },
          targetDescription: 'Email',
        },
        {
          order: 2,
          action: { type: 'click', target_description: '#login-btn' },
          targetDescription: 'Login button',
        },
      ],
      assertions: [{ type: 'no_error', description: 'no error' }],
      oracle_confidence: 'low',
    };

    const verdict = validator.validate(scenario, mockContext);
    expect(verdict.accepted).toBe(false);
    expect(verdict.rejectionReason).toBe('empty_value_not_allowed');
    expect(verdict.validationFlags).toContain('empty_value_not_allowed');
  });

  // Test 21 (Step 2): set A-style (has wrong-password, lacks wrong-username) -> gap "wrong_username_only"
  it('21. set A-style (has wrong-password, lacks wrong-username) flags coverage_gap:wrong_username_only', () => {
    const setA: RawGeneratedScenario[] = [
      {
        name: 'Valid login',
        description: 'Positive valid login',
        category: 'positive',
        isPositive: true,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'no_error', description: 'no error' }],
        oracle_confidence: 'low',
      },
      {
        name: 'Wrong password',
        description: 'Valid email with wrong password',
        category: 'negative_invalid_input',
        isPositive: false,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: 'wrongpassword' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'element_visible', target: '#error-message', description: 'error visible' }],
        oracle_confidence: 'high',
      },
      {
        name: 'Empty inputs',
        description: 'Empty form submission',
        category: 'negative_empty',
        isPositive: false,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: '' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: '' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'element_visible', target: '#error-message', description: 'error visible' }],
        oracle_confidence: 'high',
      },
    ];

    const result: SetValidationResult = validator.validateSet(setA, mockContext);
    expect(result.coverageGaps).toEqual(['coverage_gap:wrong_username_only']);
    expect(result.acceptedCount).toBe(3);
  });

  // Test 22 (Step 2): set B-style (wrong username only) -> gap "wrong_password_only"
  it('22. set B-style (wrong username only) flags coverage_gap:wrong_password_only', () => {
    const setB: RawGeneratedScenario[] = [
      {
        name: 'Valid login',
        description: 'Positive valid login',
        category: 'positive',
        isPositive: true,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'no_error', description: 'no error' }],
        oracle_confidence: 'low',
      },
      {
        name: 'Wrong username',
        description: 'Wrong email with valid password',
        category: 'negative_invalid_input',
        isPositive: false,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'wrong_user@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'element_visible', target: '#error-message', description: 'error visible' }],
        oracle_confidence: 'high',
      },
      {
        name: 'Empty inputs click-only',
        description: 'Click button with no fill steps',
        category: 'negative_empty',
        isPositive: false,
        steps: [
          { order: 1, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'element_visible', target: '#error-message', description: 'error visible' }],
        oracle_confidence: 'high',
      },
    ];

    const result: SetValidationResult = validator.validateSet(setB, mockContext);
    expect(result.coverageGaps).toEqual(['coverage_gap:wrong_password_only']);
    expect(result.acceptedCount).toBe(3);
  });

  // Test 23 (Step 2): a set with both -> no gap
  it('23. a set with both wrong-password and wrong-username has no coverage gap', () => {
    const setBoth: RawGeneratedScenario[] = [
      {
        name: 'Valid login',
        description: 'Positive valid login',
        category: 'positive',
        isPositive: true,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'no_error', description: 'no error' }],
        oracle_confidence: 'low',
      },
      {
        name: 'Wrong password',
        description: 'Valid email with wrong password',
        category: 'negative_invalid_input',
        isPositive: false,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: 'wrongpassword' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'element_visible', target: '#error-message', description: 'error visible' }],
        oracle_confidence: 'high',
      },
      {
        name: 'Wrong username',
        description: 'Wrong email with valid password',
        category: 'negative_invalid_input',
        isPositive: false,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'wrong_user@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'element_visible', target: '#error-message', description: 'error visible' }],
        oracle_confidence: 'high',
      },
      {
        name: 'Empty inputs',
        description: 'Submitting empty form',
        category: 'negative_empty',
        isPositive: false,
        steps: [
          { order: 1, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'element_visible', target: '#error-message', description: 'error visible' }],
        oracle_confidence: 'high',
      },
    ];

    const result: SetValidationResult = validator.validateSet(setBoth, mockContext);
    expect(result.coverageGaps).toEqual([]);
    expect(result.acceptedCount).toBe(4);
  });

  // Test 24 (Step 1d i): unparsable testData -> skipped flag, not []
  it('24. validateSet with unparsable testData returns coverage_check_skipped:no_credentials instead of empty array', () => {
    const unparsableContext: ValidationContext = {
      ...mockContext,
      testData: 'there are no credentials here',
      requirement: 'Chức năng đăng nhập chung chung',
    };
    const setBoth: RawGeneratedScenario[] = [
      {
        name: 'Valid login',
        description: 'Positive valid login',
        category: 'positive',
        isPositive: true,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'no_error', description: 'no error' }],
        oracle_confidence: 'low',
      },
    ];

    const result = validator.validateSet(setBoth, unparsableContext);
    expect(result.coverageGaps).toEqual(['coverage_check_skipped:no_credentials']);
    expect(result.coverageGaps).not.toEqual([]);
  });

  // Test 25 (Step 1d ii): page without a password field -> skipped flag
  it('25. validateSet on page without password field returns coverage_check_skipped:no_credential_fields', () => {
    const noPasswordContext: ValidationContext = {
      ...mockContext,
      observedElements: mockObservedElements.filter((e) => e.type !== 'password'),
    };
    const setBoth: RawGeneratedScenario[] = [
      {
        name: 'Search action',
        description: 'Single field interaction',
        category: 'positive',
        isPositive: true,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'no_error', description: 'no error' }],
        oracle_confidence: 'low',
      },
    ];

    const result = validator.validateSet(setBoth, noPasswordContext);
    expect(result.coverageGaps).toEqual(['coverage_check_skipped:no_credential_fields']);
    expect(result.coverageGaps).not.toEqual([]);
  });

  // Test 26 (Step 1d iii): a set with both wrong-user and wrong-password scenarios -> no flags at all
  it('26. validateSet with both wrong-user and wrong-password scenarios returns empty array (no gaps, no skipped flags)', () => {
    const setBoth: RawGeneratedScenario[] = [
      {
        name: 'Valid login',
        description: 'Positive valid login',
        category: 'positive',
        isPositive: true,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'no_error', description: 'no error' }],
        oracle_confidence: 'low',
      },
      {
        name: 'Wrong password',
        description: 'Valid email with wrong password',
        category: 'negative_invalid_input',
        isPositive: false,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: 'wrongpassword' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'element_visible', target: '#error-message', description: 'error visible' }],
        oracle_confidence: 'high',
      },
      {
        name: 'Wrong username',
        description: 'Wrong email with valid password',
        category: 'negative_invalid_input',
        isPositive: false,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'wrong_user@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'element_visible', target: '#error-message', description: 'error visible' }],
        oracle_confidence: 'high',
      },
    ];

    const result = validator.validateSet(setBoth, mockContext);
    expect(result.coverageGaps).toEqual([]);
    expect(result.acceptedCount).toBe(3);
  });

  // Test 27 (Step 1d iv): category is read correctly even when metadata.tags[0] holds something else
  it('27. category is read correctly even when metadata.tags[0] holds something else', () => {
    const setBoth: RawGeneratedScenario[] = [
      {
        name: 'Valid login',
        description: 'Positive valid login',
        category: 'positive',
        isPositive: true,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'no_error', description: 'no error' }],
        oracle_confidence: 'low',
      },
      {
        name: 'Wrong password',
        description: 'Valid email with wrong password',
        category: 'negative_invalid_input',
        isPositive: false,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: 'wrongpassword' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'element_visible', target: '#error-message', description: 'error visible' }],
        oracle_confidence: 'high',
      },
      {
        name: 'Wrong username',
        description: 'Wrong email with valid password',
        category: 'negative_invalid_input',
        isPositive: false,
        steps: [
          { order: 1, action: { type: 'fill', target_description: '#email', value: 'wrong_user@example.com' }, targetDescription: 'Email' },
          { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
          { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
        ],
        assertions: [{ type: 'element_visible', target: '#error-message', description: 'error visible' }],
        oracle_confidence: 'high',
      },
    ];

    const result = validator.validateSet(setBoth, mockContext);
    expect(result.verdicts[1].category).toBe('negative_invalid_input');
    expect(result.verdicts[2].category).toBe('negative_invalid_input');

    // Tamper metadata.tags[0] on the real verdicts to 'negative_empty'
    result.verdicts.forEach((v) => {
      if (v.testCase?.metadata?.tags) {
        v.testCase.metadata.tags[0] = 'negative_empty';
      }
    });

    // checkCoverageGaps over real verdicts whose metadata.tags[0] was tampered to negative_empty
    const recheckedGaps = checkCoverageGaps(result.verdicts, mockContext);
    expect(recheckedGaps).toEqual([]); // Still recognizes negative_invalid_input from verdict.category and finds no gaps!
  });

  // Test 28 (Step 3a): #dash is NOT accepted when only #dashboard-page is stated
  it('28. #dash is NOT accepted when only #dashboard-page is stated in expected outcomes', () => {
    const ctx: ValidationContext = {
      ...mockContext,
      expectedOutcomes: 'valid login -> #dashboard-page visible',
    };
    const scenario: RawGeneratedScenario = {
      name: 'Partial prefix match attempt',
      description: 'Asserts #dash when #dashboard-page is in outcomes',
      category: 'positive',
      isPositive: true,
      steps: [
        { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
        { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
        { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
      ],
      assertions: [
        { type: 'element_visible', target: '#dash', description: 'Partial selector' },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, ctx);
    expect(verdict.validationFlags).toContain('outcome_unobservable');
    expect(verdict.oracleConfidence).toBe('low');
  });

  // Test 29 (Step 3a): #dashboard-page is accepted when #dashboard-page is stated
  it('29. #dashboard-page is accepted when #dashboard-page is stated in expected outcomes', () => {
    const ctx: ValidationContext = {
      ...mockContext,
      expectedOutcomes: 'valid login -> #dashboard-page visible',
    };
    const scenario: RawGeneratedScenario = {
      name: 'Exact token match',
      description: 'Asserts #dashboard-page stated in outcomes',
      category: 'positive',
      isPositive: true,
      steps: [
        { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
        { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
        { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
      ],
      assertions: [
        { type: 'element_visible', target: '#dashboard-page', description: 'Dashboard page visible' },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, ctx);
    expect(verdict.validationFlags).not.toContain('outcome_unobservable');
    expect(verdict.accepted).toBe(true);
  });

  // Test 30 (Step 3a): #dashboard-page, with trailing comma is accepted
  it('30. #dashboard-page is accepted when #dashboard-page, with a trailing comma is stated in expected outcomes', () => {
    const ctx: ValidationContext = {
      ...mockContext,
      expectedOutcomes: 'valid login -> #dashboard-page, and #message is visible',
    };
    const scenario: RawGeneratedScenario = {
      name: 'Punctuation bounded match',
      description: 'Asserts #dashboard-page when followed by comma',
      category: 'positive',
      isPositive: true,
      steps: [
        { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
        { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
        { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
      ],
      assertions: [
        { type: 'element_visible', target: '#dashboard-page', description: 'Dashboard page visible' },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, ctx);
    expect(verdict.validationFlags).not.toContain('outcome_unobservable');
    expect(verdict.accepted).toBe(true);
  });

  // Test 31 (Step 3a): Vietnamese text with diacritics matches itself
  it('31. Vietnamese text with diacritics matches itself under whole-token matching', () => {
    const ctx: ValidationContext = {
      ...mockContext,
      expectedOutcomes: 'Thành công: Đăng nhập thành công, chuyển hướng trang chính.',
    };
    const scenario: RawGeneratedScenario = {
      name: 'Vietnamese diacritics match',
      description: 'Asserts exact Vietnamese text from outcomes',
      category: 'positive',
      isPositive: true,
      steps: [
        { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
        { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
        { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
      ],
      assertions: [
        { type: 'element_text', target: '#message', expected: 'Đăng nhập thành công', description: 'Verify Vietnamese message' },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, ctx);
    expect(verdict.validationFlags).not.toContain('outcome_unobservable');
    expect(verdict.accepted).toBe(true);
  });

  // Test 32 (Bước 2): expectedOutcomes "valid login -> #dashboard-page." (dot at end) -> #dashboard-page is accepted
  it('32. #dashboard-page is accepted when followed by dot at end of outcomes or before whitespace', () => {
    const ctx: ValidationContext = {
      ...mockContext,
      expectedOutcomes: 'valid login -> #dashboard-page.',
    };
    const scenario: RawGeneratedScenario = {
      name: 'Trailing dot boundary',
      description: 'Asserts #dashboard-page when outcomes ends with a period',
      category: 'positive',
      isPositive: true,
      steps: [
        { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
        { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
        { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
      ],
      assertions: [
        { type: 'element_visible', target: '#dashboard-page', description: 'Dashboard page visible' },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, ctx);
    expect(verdict.validationFlags).not.toContain('outcome_unobservable');
    expect(verdict.accepted).toBe(true);
  });

  // Test 33 (Bước 2): NFD expectedOutcomes matches NFC assertion text (and vice-versa)
  it('33. Vietnamese text matches across NFD and NFC representations', () => {
    const baseText = 'Đăng nhập thành công';
    const nfdText = baseText.normalize('NFD');
    const nfcText = baseText.normalize('NFC');

    // Case 1: outcomes is NFD, assertion is NFC
    const ctx1: ValidationContext = {
      ...mockContext,
      expectedOutcomes: `Thành công: ${nfdText}, chuyển hướng.`,
    };
    const scenario1: RawGeneratedScenario = {
      name: 'NFD to NFC match',
      description: 'Asserts NFC text against NFD expected outcome',
      category: 'positive',
      isPositive: true,
      steps: [
        { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
        { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
        { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
      ],
      assertions: [
        { type: 'element_text', target: '#message', expected: nfcText, description: 'Verify NFC message' },
      ],
      oracle_confidence: 'high',
    };
    const verdict1 = validator.validate(scenario1, ctx1);
    expect(verdict1.validationFlags).not.toContain('outcome_unobservable');
    expect(verdict1.accepted).toBe(true);

    // Case 2: outcomes is NFC, assertion is NFD
    const ctx2: ValidationContext = {
      ...mockContext,
      expectedOutcomes: `Thành công: ${nfcText}, chuyển hướng.`,
    };
    const scenario2: RawGeneratedScenario = {
      ...scenario1,
      name: 'NFC to NFD match',
      assertions: [
        { type: 'element_text', target: '#message', expected: nfdText, description: 'Verify NFD message' },
      ],
    };
    const verdict2 = validator.validate(scenario2, ctx2);
    expect(verdict2.validationFlags).not.toContain('outcome_unobservable');
    expect(verdict2.accepted).toBe(true);
  });

  // Test 34 (Bước 2): expectedOutcomes "#dashboard-page.extra" -> target "#dashboard-page" does NOT match
  it('34. #dashboard-page does NOT match #dashboard-page.extra because character after dot is a letter', () => {
    const ctx: ValidationContext = {
      ...mockContext,
      expectedOutcomes: 'valid login -> #dashboard-page.extra',
    };
    const scenario: RawGeneratedScenario = {
      name: 'Dot followed by letter',
      description: 'Asserts #dashboard-page when followed by .extra',
      category: 'positive',
      isPositive: true,
      steps: [
        { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
        { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
        { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
      ],
      assertions: [
        { type: 'element_visible', target: '#dashboard-page', description: 'Partial selector before dot' },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, ctx);
    expect(verdict.validationFlags).toContain('outcome_unobservable');
  });

  // Test 35 (Bước 2): .btn-primary in outcomes -> target .btn does NOT match
  it('35. .btn does NOT match .btn-primary in outcomes', () => {
    const ctx: ValidationContext = {
      ...mockContext,
      expectedOutcomes: 'shows .btn-primary on page',
    };
    const scenario: RawGeneratedScenario = {
      name: 'Class selector prefix match attempt',
      description: 'Asserts .btn when outcomes only has .btn-primary',
      category: 'positive',
      isPositive: true,
      steps: [
        { order: 1, action: { type: 'fill', target_description: '#email', value: 'admin@example.com' }, targetDescription: 'Email' },
        { order: 2, action: { type: 'fill', target_description: '#password', value: 'password123' }, targetDescription: 'Password' },
        { order: 3, action: { type: 'click', target_description: '#login-btn' }, targetDescription: 'Login button' },
      ],
      assertions: [
        { type: 'element_visible', target: '.btn', description: 'Prefix class selector' },
      ],
      oracle_confidence: 'high',
    };

    const verdict = validator.validate(scenario, ctx);
    expect(verdict.validationFlags).toContain('outcome_unobservable');
  });
});

