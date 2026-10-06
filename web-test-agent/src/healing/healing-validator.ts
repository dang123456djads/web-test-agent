import { Page } from 'playwright';
import { getLogger } from '../logger';
import { ValidationResult } from './types';

// ============================================================
// Healing Validator – web-test-agent / src/healing/healing-validator.ts
// Validates candidate locators against the live browser DOM and
// enforces strict security rules against arbitrary code execution.
// ============================================================

const log = getLogger('healing-validator');

// Patterns representing executable scripts or browser API hijacking attempts
const DANGEROUS_PATTERNS = [
  /page\./i,
  /evaluate/i,
  /eval\(/i,
  /function\s*\(/i,
  /=>/i,
  /javascript:/i,
  /<script/i,
  /document\./i,
  /window\./i,
  /\balert\(/i,
  /\bexec\(/i,
  /\bspawn\(/i,
];

export class HealingValidator {
  /**
   * Check if a locator is syntactically safe and does not contain executable code.
   */
  isSafeLocator(locator: string): boolean {
    if (!locator || typeof locator !== 'string') return false;
    const trimmed = locator.trim();
    if (trimmed.length === 0) return false;

    for (const pattern of DANGEROUS_PATTERNS) {
      if (pattern.test(trimmed)) {
        log.warn(
          { event: 'malicious_locator_detected', locator: trimmed, pattern: pattern.toString() },
          'Rejected dangerous locator pattern'
        );
        return false;
      }
    }

    return true;
  }

  /**
   * Validate a candidate locator against a live Playwright page.
   * Ensures the locator matches exactly one unique element.
   */
  async validate(locator: string, page: Page): Promise<ValidationResult> {
    if (!this.isSafeLocator(locator)) {
      return {
        matchingElementCount: 0,
        isValid: false,
        isUnique: false,
        error: 'Malicious or unsafe locator string rejected by security policy',
      };
    }

    try {
      const count = await page.locator(locator).count();

      if (count === 1) {
        return {
          matchingElementCount: 1,
          isValid: true,
          isUnique: true,
        };
      } else if (count === 0) {
        return {
          matchingElementCount: 0,
          isValid: false,
          isUnique: false,
          error: 'Locator matches 0 elements on page',
        };
      } else {
        return {
          matchingElementCount: count,
          isValid: true,
          isUnique: false,
          error: `Ambiguous locator: matches ${count} elements on page`,
        };
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      log.debug({ event: 'validation_syntax_error', locator, error: errorMsg }, 'Locator validation failed on page');
      return {
        matchingElementCount: 0,
        isValid: false,
        isUnique: false,
        error: `Playwright locator evaluation error: ${errorMsg}`,
      };
    }
  }
}
