/**
 * M6 Unit Tests – Formatter Suite
 *
 * Validates formatting of TestCase and TestReplayResult into human-readable text:
 * 1. formatTestCase with preconditions, all step outcome variations, and assertions
 * 2. formatTestCase without preconditions, with zero steps ("(no steps)") and zero assertions ("(none)")
 * 3. formatTestCase step outcome fallback using locator or targetDescription when expectedOutcome is absent
 * 4. formatReplayResult with passed and failed steps (✓ / ✗), with and without locator and error
 * 5. formatReplayResult with passed and failed assertions (✓ / ✗), with and without error
 * 6. formatReplayResult omitting ASSERTION RESULTS when assertions array is empty
 * 7. formatReplayResult with top-level error ("Error: …")
 * 8. formatReplayResult with combined steps, assertions, and top-level error
 */

import { formatTestCase, formatReplayResult } from '../../src/generator/formatter';
import { TestCase, TestReplayResult } from '../../src/generator/types';

describe('M6 Unit: Formatter', () => {
  describe('formatTestCase', () => {
    it('1. should format a test case with preconditions, all step outcome variations, and assertions', () => {
      const testCase: TestCase = {
        id: '11111111-1111-1111-1111-111111111111',
        name: 'User Checkout Flow',
        description: 'Verify shopping cart checkout from product page to confirmation',
        startUrl: 'https://example.com/shop',
        preconditions: [
          'User is logged in with valid credit balance',
          'Cart contains at least one item',
        ],
        steps: [
          {
            order: 1,
            action: {
              id: 'a0000001-0000-0000-0000-000000000001',
              type: 'fill',
              target_description: 'Promo code field',
              value: 'DISCOUNT10',
            },
            locator: '#promo-input',
            targetDescription: 'Promo code field',
            value: 'DISCOUNT10',
            expectedOutcome: 'Apply promo code DISCOUNT10',
          },
          {
            order: 2,
            action: {
              id: 'a0000001-0000-0000-0000-000000000002',
              type: 'click',
              target_description: 'Checkout submit button',
            },
            locator: '#checkout-btn',
          },
          {
            order: 3,
            action: {
              id: 'a0000001-0000-0000-0000-000000000003',
              type: 'wait',
              target_description: 'Order processing spinner',
            },
            targetDescription: 'Order processing spinner',
          },
        ],
        assertions: [
          {
            type: 'url_contains',
            expected: '/order-confirmation',
            description: 'URL should contain /order-confirmation',
          },
          {
            type: 'element_visible',
            target: '#confirmation-receipt',
            description: 'Order receipt element should be visible',
          },
        ],
        metadata: {
          generatedAt: '2026-11-08T00:00:00.000Z',
          agentGoal: 'Complete purchase with promo code',
          stepCount: 3,
          durationMs: 3200,
          framework: 'playwright',
          tags: ['e2e', 'checkout'],
        },
      };

      const formatted = formatTestCase(testCase);
      const expectedLines = [
        'TEST CASE: User Checkout Flow',
        '',
        'Description:',
        'Verify shopping cart checkout from product page to confirmation',
        '',
        'PRECONDITIONS:',
        '- User is logged in with valid credit balance',
        '- Cart contains at least one item',
        '',
        'STEPS:',
        '1. Apply promo code DISCOUNT10',
        '2. click "#checkout-btn"',
        '3. wait "Order processing spinner"',
        '',
        'ASSERTIONS:',
        '1. [url_contains] URL should contain /order-confirmation',
        '2. [element_visible] Order receipt element should be visible',
        '',
        'METADATA:',
        '- ID: 11111111-1111-1111-1111-111111111111',
        '- Start URL: https://example.com/shop',
        '- Generated: 2026-11-08T00:00:00.000Z',
        '- Goal: Complete purchase with promo code',
        '',
        'RESULT:',
        'Generated successfully',
      ];

      expect(formatted).toBe(expectedLines.join('\n'));
      expect(formatted.split('\n')).toEqual(expectedLines);
    });

    it('2. should format a test case without preconditions, with zero steps and zero assertions', () => {
      const testCase: TestCase = {
        id: '22222222-2222-2222-2222-222222222222',
        name: 'Empty Explore Case',
        description: 'Passive observation with no interactions or checks',
        startUrl: 'https://example.com/landing',
        preconditions: [],
        steps: [],
        assertions: [],
        metadata: {
          generatedAt: '2026-11-08T01:00:00.000Z',
          agentGoal: 'Explore landing page',
          stepCount: 0,
          durationMs: 150,
          framework: 'playwright',
          tags: ['exploration'],
        },
      };

      const formatted = formatTestCase(testCase);
      const expectedLines = [
        'TEST CASE: Empty Explore Case',
        '',
        'Description:',
        'Passive observation with no interactions or checks',
        '',
        'STEPS:',
        '(no steps)',
        '',
        'ASSERTIONS:',
        '(none)',
        '',
        'METADATA:',
        '- ID: 22222222-2222-2222-2222-222222222222',
        '- Start URL: https://example.com/landing',
        '- Generated: 2026-11-08T01:00:00.000Z',
        '- Goal: Explore landing page',
        '',
        'RESULT:',
        'Generated successfully',
      ];

      expect(formatted).toBe(expectedLines.join('\n'));
      expect(formatted.split('\n')).toEqual(expectedLines);
      expect(formatted).not.toContain('PRECONDITIONS:');
      expect(formatted).toContain('(no steps)');
      expect(formatted).toContain('(none)');
    });

    it('3. should format step outcomes using locator or targetDescription when expectedOutcome is absent', () => {
      const testCase: TestCase = {
        id: '33333333-3333-3333-3333-333333333333',
        name: 'Step Outcome Fallback Case',
        description: 'Verify step formatting when expectedOutcome is omitted',
        startUrl: 'https://example.com/form',
        preconditions: ['Form is open'],
        steps: [
          {
            order: 1,
            action: {
              id: 'a0000003-0000-0000-0000-000000000001',
              type: 'fill',
              target_description: 'Full name field',
              value: 'Alice Doe',
            },
            locator: '#full-name',
            targetDescription: 'Full name field',
          },
          {
            order: 2,
            action: {
              id: 'a0000003-0000-0000-0000-000000000002',
              type: 'select',
              target_description: 'Country option',
              value: 'Vietnam',
            },
            targetDescription: 'Country dropdown menu',
          },
        ],
        assertions: [
          {
            type: 'no_error',
            description: 'No form validation error displayed',
          },
        ],
        metadata: {
          generatedAt: '2026-11-08T02:00:00.000Z',
          agentGoal: 'Fill form fields',
          stepCount: 2,
          durationMs: 800,
          framework: 'playwright',
          tags: ['form'],
        },
      };

      const formatted = formatTestCase(testCase);
      const lines = formatted.split('\n');

      expect(lines).toContain('1. fill "#full-name"');
      expect(lines).toContain('2. select "Country dropdown menu"');
      expect(lines).toContain('PRECONDITIONS:');
      expect(lines).toContain('- Form is open');
      expect(lines).toContain('1. [no_error] No form validation error displayed');
    });
  });

  describe('formatReplayResult', () => {
    it('4. should format passed and failed steps with and without locator and error', () => {
      const result: TestReplayResult = {
        testCaseId: 'replay-steps-001',
        status: 'failed',
        durationMs: 1450,
        steps: [
          {
            order: 1,
            status: 'passed',
            locator: '#username',
            durationMs: 120,
          },
          {
            order: 2,
            status: 'passed',
            durationMs: 50,
          },
          {
            order: 3,
            status: 'failed',
            locator: '#submit-btn',
            durationMs: 400,
            error: 'Element not clickable at point (100, 200)',
          },
          {
            order: 4,
            status: 'failed',
            durationMs: 880,
            error: 'Timeout waiting for response',
          },
        ],
        assertions: [],
      };

      const formatted = formatReplayResult(result);
      const expectedLines = [
        'REPLAY REPORT: Test Case replay-steps-001',
        'Status: FAILED (1450ms)',
        '',
        'STEP RESULTS:',
        '  Step 1: ✓ PASSED [#username] (120ms)',
        '  Step 2: ✓ PASSED (50ms)',
        '  Step 3: ✗ FAILED [#submit-btn] (400ms) - Error: Element not clickable at point (100, 200)',
        '  Step 4: ✗ FAILED (880ms) - Error: Timeout waiting for response',
        '',
      ];

      expect(formatted).toBe(expectedLines.join('\n'));
      expect(formatted.split('\n')).toEqual(expectedLines);
      expect(formatted).not.toContain('ASSERTION RESULTS:');
      expect(formatted).not.toContain('\nError:');
    });

    it('5. should format passed and failed assertions with and without error', () => {
      const result: TestReplayResult = {
        testCaseId: 'replay-assert-002',
        status: 'passed',
        durationMs: 320,
        steps: [
          {
            order: 1,
            status: 'passed',
            locator: '#header',
            durationMs: 320,
          },
        ],
        assertions: [
          {
            assertion: {
              type: 'url_contains',
              expected: '/dashboard',
              description: 'Verify redirect to dashboard',
            },
            passed: true,
          },
          {
            assertion: {
              type: 'element_visible',
              target: '#user-avatar',
              description: 'Verify user avatar is visible',
            },
            passed: true,
            error: 'Slow rendering warning',
          },
          {
            assertion: {
              type: 'element_text',
              target: '#status-msg',
              expected: 'Welcome back',
              description: 'Verify welcome message text',
            },
            passed: false,
          },
          {
            assertion: {
              type: 'no_error',
              description: 'Verify no browser console errors',
            },
            passed: false,
            error: 'Uncaught ReferenceError: foo is not defined',
          },
        ],
      };

      const formatted = formatReplayResult(result);
      const expectedLines = [
        'REPLAY REPORT: Test Case replay-assert-002',
        'Status: PASSED (320ms)',
        '',
        'STEP RESULTS:',
        '  Step 1: ✓ PASSED [#header] (320ms)',
        '',
        'ASSERTION RESULTS:',
        '  ✓ [url_contains] Verify redirect to dashboard',
        '  ✓ [element_visible] Verify user avatar is visible - Error: Slow rendering warning',
        '  ✗ [element_text] Verify welcome message text',
        '  ✗ [no_error] Verify no browser console errors - Error: Uncaught ReferenceError: foo is not defined',
        '',
      ];

      expect(formatted).toBe(expectedLines.join('\n'));
      expect(formatted.split('\n')).toEqual(expectedLines);
    });

    it('6. should omit ASSERTION RESULTS section when assertions array is empty', () => {
      const result: TestReplayResult = {
        testCaseId: 'replay-clean-003',
        status: 'passed',
        durationMs: 180,
        steps: [
          {
            order: 1,
            status: 'passed',
            locator: '#action-btn',
            durationMs: 180,
          },
        ],
        assertions: [],
      };

      const formatted = formatReplayResult(result);
      const expectedLines = [
        'REPLAY REPORT: Test Case replay-clean-003',
        'Status: PASSED (180ms)',
        '',
        'STEP RESULTS:',
        '  Step 1: ✓ PASSED [#action-btn] (180ms)',
        '',
      ];

      expect(formatted).toBe(expectedLines.join('\n'));
      expect(formatted.split('\n')).toEqual(expectedLines);
      expect(formatted).not.toContain('ASSERTION RESULTS:');
      expect(formatted).not.toContain('Error:');
    });

    it('7. should format replay result with top-level error set', () => {
      const result: TestReplayResult = {
        testCaseId: 'replay-error-004',
        status: 'failed',
        durationMs: 75,
        steps: [],
        assertions: [],
        error: 'Navigation failed: net::ERR_CONNECTION_REFUSED',
      };

      const formatted = formatReplayResult(result);
      const expectedLines = [
        'REPLAY REPORT: Test Case replay-error-004',
        'Status: FAILED (75ms)',
        '',
        'STEP RESULTS:',
        '',
        'Error: Navigation failed: net::ERR_CONNECTION_REFUSED',
        '',
      ];

      expect(formatted).toBe(expectedLines.join('\n'));
      expect(formatted.split('\n')).toEqual(expectedLines);
      expect(formatted).toContain('Error: Navigation failed: net::ERR_CONNECTION_REFUSED');
      expect(formatted).not.toContain('ASSERTION RESULTS:');
    });

    it('8. should format combined replay result with steps, assertions, and top-level error', () => {
      const result: TestReplayResult = {
        testCaseId: 'replay-full-005',
        status: 'failed',
        durationMs: 1100,
        steps: [
          {
            order: 1,
            status: 'passed',
            locator: '#first-step',
            durationMs: 150,
          },
          {
            order: 2,
            status: 'failed',
            durationMs: 950,
            error: 'Timeout after 950ms',
          },
        ],
        assertions: [
          {
            assertion: {
              type: 'element_visible',
              description: 'Modal dialog should be displayed',
            },
            passed: false,
            error: 'Modal not found in DOM',
          },
        ],
        error: 'Replay aborted due to step failure',
      };

      const formatted = formatReplayResult(result);
      const expectedLines = [
        'REPLAY REPORT: Test Case replay-full-005',
        'Status: FAILED (1100ms)',
        '',
        'STEP RESULTS:',
        '  Step 1: ✓ PASSED [#first-step] (150ms)',
        '  Step 2: ✗ FAILED (950ms) - Error: Timeout after 950ms',
        '',
        'ASSERTION RESULTS:',
        '  ✗ [element_visible] Modal dialog should be displayed - Error: Modal not found in DOM',
        '',
        'Error: Replay aborted due to step failure',
        '',
      ];

      expect(formatted).toBe(expectedLines.join('\n'));
      expect(formatted.split('\n')).toEqual(expectedLines);
      expect(formatted).toContain('STEP RESULTS:');
      expect(formatted).toContain('ASSERTION RESULTS:');
      expect(formatted).toContain('Error: Replay aborted due to step failure');
    });
  });
});
