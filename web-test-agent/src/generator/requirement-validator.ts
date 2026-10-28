import { CandidateGenerator } from '../grounding/candidate-gen';
import { CandidateRanker } from '../grounding/ranking';
import { ElementDescriptor, TestAction } from '../models/schemas';
import { CompactElement, PageSignal } from '../observer/types';
import {
  TestCase,
  TestCaseSchema,
  RawGeneratedScenario,
  ScenarioValidationVerdict,
  StepGroundingVerdict,
  TestAssertionTypeSchema,
  ValidationError,
} from './types';

/**
 * Whole-token matching for expected outcomes & requirements.
 * Target must appear in text bounded by whitespace, string ends, or
 * punctuation other than # . - _
 */
export function matchesTokenBoundary(text: string, target: string): boolean {
  if (!text || !target) return false;
  const normText = text.normalize('NFC').toLowerCase();
  const normTarget = target.trim().normalize('NFC').toLowerCase();
  if (!normTarget) return false;

  const prevBoundaryRegex = /[^\p{L}\p{N}#.\-_]/u;
  const generalBoundaryRegex = /[^\p{L}\p{N}#.\-_]/u;
  const nonBoundaryFollowersOfDot = /[\p{L}\p{N}#.\-_]/u;

  let pos = 0;
  while ((pos = normText.indexOf(normTarget, pos)) !== -1) {
    const prevChar = pos > 0 ? normText[pos - 1] : undefined;
    const nextIndex = pos + normTarget.length;
    const nextChar = nextIndex < normText.length ? normText[nextIndex] : undefined;

    const startOk = prevChar === undefined || prevBoundaryRegex.test(prevChar);

    let endOk = false;
    if (nextChar === undefined) {
      endOk = true;
    } else if (nextChar === '.') {
      const charAfterDot = nextIndex + 1 < normText.length ? normText[nextIndex + 1] : undefined;
      if (charAfterDot === undefined || /\s/u.test(charAfterDot)) {
        endOk = true;
      } else if (nonBoundaryFollowersOfDot.test(charAfterDot)) {
        endOk = false;
      } else {
        endOk = true;
      }
    } else {
      endOk = generalBoundaryRegex.test(nextChar);
    }

    if (startOk && endOk) {
      return true;
    }
    pos += 1;
  }
  return false;
}

/**
 * Hardened attribute matching rule:
 * Substring matching only when observed value is non-empty and at least 4 characters;
 * otherwise case-insensitive exact equality only.
 */
export function matchesAttr(target: string, attrValue?: string): boolean {
  if (!attrValue) return false;
  const clean = attrValue.trim().toLowerCase();
  if (clean.length === 0) return false;
  if (clean.length >= 4) {
    return target === clean || target.includes(clean);
  }
  return target === clean;
}

/**
 * Match a target description against a CompactElement using hardened matchesAttr rule.
 */
export function matchesElement(targetDesc: string, el: CompactElement): boolean {
  const norm = targetDesc.trim().toLowerCase();
  if (!norm) return false;
  if (el.id) {
    const cleanId = el.id.trim().toLowerCase();
    if (cleanId.length > 0 && (norm === `#${cleanId}` || norm === cleanId)) return true;
    if (matchesAttr(norm, el.id)) return true;
  }
  if (el.name) {
    const cleanName = el.name.trim().toLowerCase();
    if (cleanName.length > 0 && (norm === `[name="${cleanName}"]` || norm === cleanName)) return true;
    if (matchesAttr(norm, el.name)) return true;
  }
  if (matchesAttr(norm, el.accessibleName)) return true;
  if (matchesAttr(norm, el.visibleText)) return true;
  if (matchesAttr(norm, el.placeholder)) return true;
  return false;
}

// ============================================================
// Requirement Validator – web-test-agent / src/generator/requirement-validator.ts
// Deterministic validation for scenarios generated from NL requirements:
// 1. Zod schema validity
// 2. Allowed assertion types (url_contains, element_visible, element_text, no_error)
// 3. Grounding check against observed elements (CandidateGenerator/Ranker)
// 4. Oracle check against pageSignals and requirement text
// 5. Test data compliance (no invented credentials for valid cases)
// ============================================================

export interface ValidationContext {
  url: string;
  requirement: string;
  testData?: string;
  expectedOutcomes?: string;
  observedElements: CompactElement[];
  pageSignals: PageSignal[];
}

export interface SetValidationResult {
  acceptedCount: number;
  totalCount: number;
  coverageGaps: string[];
  verdicts: ScenarioValidationVerdict[];
}

export interface ValidCredentials {
  validUser?: string;
  validPassword?: string;
}

export class RequirementScenarioValidator {
  private readonly candidateGen = new CandidateGenerator();
  private readonly ranker = new CandidateRanker({ ambiguityThreshold: 0.15, maxCandidates: 5 });

  /**
   * Validate a single raw generated scenario.
   */
  validate(
    raw: RawGeneratedScenario,
    context: ValidationContext,
    existingScenarios: ScenarioValidationVerdict[] = []
  ): ScenarioValidationVerdict {
    const scenarioId = crypto.randomUUID();
    const validationFlags: string[] = [...(raw.validationFlags ?? [])];
    const invalidAssertionTypes: string[] = [];

    // 1. Convert observed compact elements to ElementDescriptor shape for grounding
    const descriptors: ElementDescriptor[] = context.observedElements.map((el) => ({
      tag: el.tag,
      id: el.id,
      name: el.name,
      text: el.visibleText,
      aria_label: el.accessibleName,
      placeholder: el.placeholder,
      role: el.role,
      type: el.type,
      css_selector: el.id ? `#${el.id}` : undefined,
    }));

    // 2. Grounding & Step Input Check for each step
    const stepGrounding: StepGroundingVerdict[] = [];
    let groundedCount = 0;
    let fillValueError: string | undefined;

    for (let i = 0; i < raw.steps.length; i++) {
      const step = raw.steps[i];
      const targetDesc = step.action?.target_description || step.targetDescription || '';
      const actionType = (step.action?.type ?? 'click') as TestAction['type'];

      // Empty vs missing fill value rules (Step 1a & 1b)
      if (actionType === 'fill') {
        const val = step.action?.value !== undefined ? step.action.value : (step as any).value;
        if (val === undefined) {
          validationFlags.push('missing_required_value');
          if (!fillValueError) {
            fillValueError = 'missing_required_value';
          }
        } else if (val === '') {
          if (raw.category === 'negative_empty') {
            if (!validationFlags.includes('intentional_empty_input')) {
              validationFlags.push('intentional_empty_input');
            }
          } else {
            validationFlags.push('empty_value_not_allowed');
            if (!fillValueError) {
              fillValueError = 'empty_value_not_allowed';
            }
          }
        }
      }

      const isGrounded = this.checkStepGrounding(targetDesc, actionType, descriptors, context.observedElements);

      if (isGrounded.grounded) {
        groundedCount++;
      } else {
        validationFlags.push(`ungrounded_step_${step.order}`);
      }

      stepGrounding.push({
        order: step.order || i + 1,
        targetDescription: targetDesc,
        grounded: isGrounded.grounded,
        matchedSelector: isGrounded.matchedSelector,
        confidence: isGrounded.confidence,
        reason: isGrounded.reason,
      });
    }

    const groundedStepRatio = raw.steps.length > 0 ? groundedCount / raw.steps.length : 0;
    const isFullyGrounded = groundedStepRatio === 1.0;
    if (!isFullyGrounded) {
      validationFlags.push('ungrounded_steps_detected');
    }

    const ALLOWED_CATEGORIES = new Set([
      'positive',
      'negative_invalid_input',
      'negative_empty',
      'boundary',
      'other',
    ]);
    let validCategory = true;
    let categoryError: string | undefined;
    if (!ALLOWED_CATEGORIES.has(raw.category)) {
      validCategory = false;
      categoryError = `Invalid category "${raw.category}". Must be one of: positive, negative_invalid_input, negative_empty, boundary, other`;
      validationFlags.push(`invalid_category_${raw.category}`);
    }

    // 3. Assertion Type and Field Rules Check (Strict)
    let supportedAssertions = true;
    const assertionErrors: string[] = [];

    for (let i = 0; i < raw.assertions.length; i++) {
      const a = raw.assertions[i];
      const parsedType = TestAssertionTypeSchema.safeParse(a.type);
      if (!parsedType.success) {
        supportedAssertions = false;
        invalidAssertionTypes.push(a.type);
        validationFlags.push(`unsupported_assertion_${a.type}`);
        assertionErrors.push(`Assertion #${i + 1} has unsupported type "${a.type}"`);
        continue;
      }

      if (a.type === 'url_contains') {
        if (!a.expected || !a.expected.trim()) {
          assertionErrors.push(`Assertion #${i + 1} (url_contains) requires a non-empty "expected" substring`);
          validationFlags.push('missing_assertion_expected');
        }
      } else if (a.type === 'element_text') {
        if (!a.target || !a.target.trim()) {
          assertionErrors.push(`Assertion #${i + 1} (element_text) requires a non-empty "target" selector`);
          validationFlags.push('missing_assertion_target');
        }
        if (!a.expected || !a.expected.trim()) {
          assertionErrors.push(`Assertion #${i + 1} (element_text) requires a non-empty "expected" text`);
          validationFlags.push('missing_assertion_expected');
        }
      } else if (a.type === 'element_visible') {
        if (!a.target || !a.target.trim()) {
          assertionErrors.push(`Assertion #${i + 1} (element_visible) requires a non-empty "target" selector`);
          validationFlags.push('missing_assertion_target');
        }
      } else if (a.type === 'no_error') {
        if (raw.category && raw.category.startsWith('negative_')) {
          assertionErrors.push(`Assertion #${i + 1} (no_error) is invalid in scenario with category "${raw.category}" (negative scenarios expect an error)`);
          validationFlags.push('invalid_no_error_in_negative_scenario');
        }
      }
    }

    // 4. Positivity & Structured Field Cross-Check (Step 1a)
    const isNegativeCategory = typeof raw.category === 'string' && raw.category.startsWith('negative_');
    const isPositiveCategory = raw.category === 'positive';

    if (raw.isPositive && isNegativeCategory) {
      validationFlags.push('positivity_mismatch');
    } else if (raw.isPositive === false && isPositiveCategory) {
      validationFlags.push('positivity_mismatch');
    }

    // Positivity: true only if raw.isPositive is true (or category positive) and NOT a negative category
    const isPositive = Boolean(
      (raw.isPositive ?? isPositiveCategory) && !isNegativeCategory
    );

    // 5. Test Data Check (Step 1b: applies ONLY when isPositive is true)
    let runnable = true;
    if (isPositive) {
      const parsedData = this.parseTestData(context.testData, context.requirement);
      if (!parsedData.hasValidCredentials) {
        validationFlags.push('needs_test_data');
        runnable = false;
      } else {
        // Verify filled values in positive scenario match provided test data
        for (const s of raw.steps) {
          if (s.action.type === 'fill' && s.action.value) {
            const val = s.action.value.trim().toLowerCase();
            const allowed = parsedData.allowedValues.map((v) => v.toLowerCase());
            const matches = allowed.some((av) => av === val || val.includes(av) || av.includes(val));
            if (!matches && !parsedData.allowedValues.includes(s.action.value)) {
              validationFlags.push('invented_test_data');
              runnable = false;
            }
          }
        }
      }
    }

    // 6. Oracle Check (Step 2a & 2b)
    let oracleConfidence = raw.oracle_confidence ?? 'high';
    let oracleConfidenceReason = raw.oracle_confidence_reason;

    // Weak oracle check: If scenario's ONLY assertion is "no_error"
    if (raw.assertions.length === 1 && raw.assertions[0].type === 'no_error') {
      validationFlags.push('weak_oracle');
    }

    const signalSelectors = new Set(context.pageSignals.map((s) => s.selector.toLowerCase()));
    const observedSelectors = new Set(
      context.observedElements
        .flatMap((e) => [
          e.id ? `#${e.id.toLowerCase()}` : null,
          e.name ? `[name="${e.name.toLowerCase()}"]` : null,
          e.role ? `[role="${e.role.toLowerCase()}"]` : null,
        ])
        .filter(Boolean) as string[]
    );

    const matchesTarget = (target: string): boolean => {
      const t = target.trim().toLowerCase();
      if (!t) return false;
      if (signalSelectors.has(t) || observedSelectors.has(t)) return true;
      for (const s of context.pageSignals) {
        const sel = s.selector.toLowerCase();
        if (t === sel || t.endsWith(sel) || sel.endsWith(t) || (s.tag && t === s.tag.toLowerCase())) return true;
      }
      for (const el of context.observedElements) {
        if (el.id && (t === `#${el.id.toLowerCase()}` || t.endsWith(`#${el.id.toLowerCase()}`))) return true;
        if (el.name) {
          const cleanName = el.name.trim().toLowerCase();
          if (cleanName.length >= 4 && (t === cleanName || t.includes(cleanName))) return true;
          if (cleanName.length > 0 && t === cleanName) return true;
        }
      }
      return false;
    };

    // Extract all observable page text (visible text from elements and page signals)
    const pageTexts = [
      ...context.observedElements.map((e) => e.visibleText || ''),
      ...context.observedElements.map((e) => e.accessibleName || ''),
      ...context.pageSignals.map((s) => s.text || ''),
    ].filter(Boolean);

    const outcomesCombined = `${context.expectedOutcomes || ''} ${context.requirement || ''}`.toLowerCase();
    const explicitOutcomes = (context.expectedOutcomes || '').toLowerCase();
    const hasExplicitOutcomes = (context.expectedOutcomes || '').trim().length > 0;

    for (const a of raw.assertions) {
      if (isPositive) {
        // POSITIVE SCENARIO ORACLE RULES (Step 2a)
        if (a.type === 'element_visible') {
          const target = (a.target || '').trim();
          const statedInOutcomes = Boolean(target && matchesTokenBoundary(outcomesCombined, target));
          const isMatched = matchesTarget(target);

          if (statedInOutcomes) {
            // Outcome-verified via EXPECTED OUTCOMES or requirement
            if (!isMatched) {
              oracleConfidence = oracleConfidence === 'high' ? 'medium' : oracleConfidence;
            }
          } else {
            // Only targets pre-submit pageSignals or not stated in expected outcomes
            validationFlags.push('outcome_unobservable');
            oracleConfidence = 'low';
            oracleConfidenceReason = isMatched
              ? 'Target only matches pre-submit page signal; not verified in expected outcomes or requirement text'
              : 'Target selector neither observable in DOM nor stated in expected outcomes';
            if (!isMatched) {
              validationFlags.push('invented_oracle_selector');
            }
          }
        } else if (a.type === 'url_contains') {
          const expected = (a.expected || '').trim();
          const statedInOutcomes = Boolean(expected && matchesTokenBoundary(outcomesCombined, expected));
          if (!statedInOutcomes) {
            validationFlags.push('outcome_unobservable');
            oracleConfidence = 'low';
            oracleConfidenceReason = 'URL assertion substring not stated in expected outcomes or requirement text';
          }
        } else if (a.type === 'element_text') {
          const target = (a.target || '').trim();
          const expectedText = (a.expected || '').trim();
          const statedInOutcomes = Boolean(
            (target && matchesTokenBoundary(outcomesCombined, target)) ||
            (expectedText && matchesTokenBoundary(outcomesCombined, expectedText))
          );

          if (!statedInOutcomes) {
            validationFlags.push('outcome_unobservable');
            oracleConfidence = 'low';
          }

          if (expectedText) {
            const inPage = pageTexts.some((pt) => pt.toLowerCase().includes(expectedText.toLowerCase()));
            if (!inPage && !statedInOutcomes) {
              validationFlags.push('invented_oracle_text');
              oracleConfidence = 'low';
            }
          }
        } else if (a.type === 'no_error') {
          if (!hasExplicitOutcomes) {
            validationFlags.push('outcome_unobservable');
            oracleConfidence = 'low';
            oracleConfidenceReason = 'no_error used without explicit expected outcomes';
          }
        }
      } else {
        // NEGATIVE SCENARIO ORACLE RULES (Step 2b)
        if (a.type === 'element_visible') {
          const target = (a.target || '').trim();
          const isMatched = matchesTarget(target);

          if (isMatched) {
            const wordingSupplied = hasExplicitOutcomes && (
              matchesTokenBoundary(explicitOutcomes, target) ||
              matchesTokenBoundary(explicitOutcomes, 'error') ||
              matchesTokenBoundary(explicitOutcomes, 'lỗi')
            );
            if (!wordingSupplied) {
              oracleConfidence = 'medium';
              oracleConfidenceReason = 'container visibility only, wording unverified';
            }
          } else {
            const inSupplied = Boolean(target && matchesTokenBoundary(outcomesCombined, target));
            if (inSupplied) {
              oracleConfidence = oracleConfidence === 'high' ? 'medium' : oracleConfidence;
            } else {
              validationFlags.push('outcome_unobservable');
              validationFlags.push('invented_oracle_selector');
              oracleConfidence = 'low';
            }
          }
        } else if (a.type === 'element_text') {
          const target = (a.target || '').trim();
          const isMatched = matchesTarget(target);
          if (!isMatched) {
            const inSupplied = Boolean(target && matchesTokenBoundary(outcomesCombined, target));
            if (!inSupplied) {
              validationFlags.push('outcome_unobservable');
              validationFlags.push('invented_oracle_selector');
              oracleConfidence = 'low';
            }
          }

          const expectedText = (a.expected || '').trim();
          if (expectedText) {
            const inPage = pageTexts.some((pt) => pt.toLowerCase().includes(expectedText.toLowerCase()));
            const inSupplied = matchesTokenBoundary(outcomesCombined, expectedText);
            if (!inPage && !inSupplied) {
              validationFlags.push('invented_oracle_text');
              oracleConfidence = 'low';
            }
          }
        } else if (a.type === 'url_contains') {
          const expected = (a.expected || '').trim();
          if (expected) {
            const inPage = context.url.toLowerCase().includes(expected.toLowerCase());
            const inSupplied = matchesTokenBoundary(outcomesCombined, expected);
            if (!inPage && !inSupplied) {
              validationFlags.push('outcome_unobservable');
              oracleConfidence = 'low';
            }
          }
        }
      }
    }

    // 6. Duplicate / Near-Duplicate Detection
    const duplicate = existingScenarios.some((ex) => this.isDuplicateScenario(raw, ex));
    if (duplicate) {
      validationFlags.push('duplicate_scenario');
    }

    // 7. Zod schema validation & assemble TestCase
    const candidateTestCase: unknown = {
      id: scenarioId,
      name: raw.name,
      description: raw.description,
      startUrl: context.url,
      preconditions: raw.preconditions ?? [`Web application is running at "${context.url}"`],
      steps: raw.steps.map((s, idx) => ({
        order: s.order || idx + 1,
        action: {
          id: crypto.randomUUID(),
          type: s.action.type,
          target_description: s.action.target_description,
          value: s.action.value,
        },
        targetDescription: s.targetDescription ?? s.action.target_description,
        value: s.action.value,
      })),
      assertions: raw.assertions
        .filter((a) => TestAssertionTypeSchema.safeParse(a.type).success)
        .map((a) => ({
          type: a.type as any,
          target: a.target,
          expected: a.expected,
          description: a.description || `Verify ${a.type} ${a.target ?? a.expected ?? ''}`,
        })),
      metadata: {
        generatedAt: new Date().toISOString(),
        agentGoal: raw.name,
        stepCount: raw.steps.length,
        durationMs: 0,
        framework: 'playwright',
        tags: [raw.category ?? 'generated', ...(isPositive ? ['valid'] : ['invalid'])],
      },
    };

    const zodParse = TestCaseSchema.safeParse(candidateTestCase);
    const zodErrors: ValidationError[] = [];
    if (!zodParse.success) {
      for (const issue of zodParse.error.issues) {
        zodErrors.push({
          path: issue.path.join('.'),
          message: issue.message,
          code: issue.code,
        });
      }
    }

    const zodValid = zodParse.success;

    // Acceptance criteria:
    // - Zod valid
    // - All assertions are supported (only the 4 allowed)
    // - Grounded step ratio is 1.0 (no ungrounded steps)
    // - No duplicate scenario
    // - No invented oracle text unless oracle_confidence is low and flagged
    let accepted = true;
    let rejectionReason: string | undefined;

    if (!validCategory) {
      accepted = false;
      rejectionReason = categoryError;
    } else if (fillValueError) {
      accepted = false;
      rejectionReason = fillValueError;
    } else if (assertionErrors.length > 0) {
      accepted = false;
      rejectionReason = assertionErrors.join('; ');
    } else if (!zodValid) {
      accepted = false;
      rejectionReason = `Zod validation failed: ${zodErrors.map((e) => e.message).join('; ')}`;
    } else if (!supportedAssertions) {

      accepted = false;
      rejectionReason = `Contains unsupported assertion types: ${invalidAssertionTypes.join(', ')}`;
    } else if (!isFullyGrounded) {
      accepted = false;
      rejectionReason = `Contains ungrounded steps (grounded ratio: ${groundedStepRatio.toFixed(2)})`;
    } else if (duplicate) {
      accepted = false;
      rejectionReason = 'Duplicate scenario detected';
    } else if (validationFlags.includes('invented_test_data')) {
      accepted = false;
      rejectionReason = 'Invented credentials for valid scenario (violates test data constraint)';
    } else if (validationFlags.includes('invented_oracle_text')) {
      accepted = false;
      const badText = raw.assertions.find((a) => a.type === 'element_text')?.expected;
      rejectionReason = `Invented exact oracle text wording: "${badText || ''}"`;
    } else if (validationFlags.includes('invented_oracle_selector') && oracleConfidence !== 'low') {
      accepted = false;
      rejectionReason = 'Invented oracle assertion selector without low confidence';
    }

    return {
      scenarioId,
      name: raw.name,
      category: raw.category,
      zodValid,
      zodErrors,
      supportedAssertions,
      invalidAssertionTypes,
      grounded: isFullyGrounded,
      groundedStepRatio,
      stepGrounding,
      oracleConfidence,
      oracleConfidenceReason,
      validationFlags: Array.from(new Set(validationFlags)),
      isPositive,
      runnable: runnable && accepted,
      accepted,
      rejectionReason,
      testCase: zodValid ? (zodParse.data as TestCase) : undefined,
    };
  }

  /**
   * Grounding check helper using CandidateGenerator & Ranker
   */
  private checkStepGrounding(
    targetDesc: string,
    actionType: TestAction['type'],
    descriptors: ElementDescriptor[],
    compactElements: CompactElement[]
  ): { grounded: boolean; matchedSelector?: string; confidence: number; reason?: string } {
    if (!targetDesc || !targetDesc.trim()) {
      return { grounded: false, confidence: 0, reason: 'Empty target description' };
    }

    const norm = targetDesc.trim().toLowerCase();

    // 0. Strict ID or class check: if target is explicitly an ID or class selector, verify existence
    if (targetDesc.trim().startsWith('#')) {
      const id = targetDesc.trim().slice(1).toLowerCase();
      const hasId = descriptors.some((d) => d.id && d.id.toLowerCase() === id) ||
                    compactElements.some((e) => e.id && e.id.toLowerCase() === id);
      if (!hasId) {
        return { grounded: false, confidence: 0, reason: `Explicit ID #${id} not found in observed elements` };
      }
    }

    if (targetDesc.trim().startsWith('.')) {
      const cls = targetDesc.trim().slice(1).toLowerCase();
      const hasCls = descriptors.some((d) => d.classes && d.classes.some((c) => c.toLowerCase() === cls));
      if (!hasCls) {
        return { grounded: false, confidence: 0, reason: `Explicit class .${cls} not found in observed elements` };
      }
    }

    // 1. Direct selector or attribute match against compact elements (using module-level matchesAttr)
    for (const el of compactElements) {
      if (el.id) {
        const cleanId = el.id.trim().toLowerCase();
        if (cleanId.length > 0 && (norm === `#${cleanId}` || norm === cleanId)) {
          return { grounded: true, matchedSelector: `#${el.id}`, confidence: 1.0, reason: `Exact ID match: #${el.id}` };
        }
      }
      if (matchesAttr(norm, el.name)) {
        return { grounded: true, matchedSelector: `[name="${el.name}"]`, confidence: 0.9, reason: `Name match: ${el.name}` };
      }
      if (matchesAttr(norm, el.accessibleName)) {
        return { grounded: true, matchedSelector: el.id ? `#${el.id}` : el.accessibleName, confidence: 0.85, reason: `Accessible name match: ${el.accessibleName}` };
      }
      if (matchesAttr(norm, el.visibleText)) {
        return { grounded: true, matchedSelector: el.id ? `#${el.id}` : el.visibleText, confidence: 0.8, reason: `Visible text match: ${el.visibleText}` };
      }
      if (matchesAttr(norm, el.placeholder)) {
        return { grounded: true, matchedSelector: `[placeholder="${el.placeholder}"]`, confidence: 0.75, reason: `Placeholder match: ${el.placeholder}` };
      }
    }

    // 2. CandidateGenerator & Ranking (requires minimum 0.60 score)
    // Sanitize descriptors so attributes under 4 characters do not trigger token substring matching unless exact match
    const sanitizedDescriptors = descriptors.map((d) => ({
      ...d,
      id: d.id && (d.id.trim().length >= 4 || d.id.trim().toLowerCase() === norm) ? d.id : undefined,
      name: d.name && (d.name.trim().length >= 4 || d.name.trim().toLowerCase() === norm) ? d.name : undefined,
      text: d.text && (d.text.trim().length >= 4 || d.text.trim().toLowerCase() === norm) ? d.text : undefined,
      aria_label: d.aria_label && (d.aria_label.trim().length >= 4 || d.aria_label.trim().toLowerCase() === norm) ? d.aria_label : undefined,
      placeholder: d.placeholder && (d.placeholder.trim().length >= 4 || d.placeholder.trim().toLowerCase() === norm) ? d.placeholder : undefined,
    }));
    const candidates = this.candidateGen.generateCandidates(targetDesc, actionType, sanitizedDescriptors);
    const ranked = this.ranker.rankCandidates(candidates);

    if (ranked.ranked.length > 0 && ranked.ranked[0].score >= 0.60) {
      const top = ranked.ranked[0];
      return {
        grounded: true,
        matchedSelector: top.locator,
        confidence: top.score,
        reason: top.evidence.join('; '),
      };
    }


    return {
      grounded: false,
      confidence: ranked.ranked[0]?.score ?? 0,
      reason: `Could not resolve "${targetDesc}" to any observed element`,
    };
  }

  /**
   * Parse test data credentials from testData string or requirement text
   */
  private parseTestData(testData?: string, requirement?: string): { hasValidCredentials: boolean; allowedValues: string[] } {
    const allowedValues = new Set<string>();
    const combined = `${testData || ''} ${requirement || ''}`.trim();
    if (!combined) {
      return { hasValidCredentials: false, allowedValues: [] };
    }

    // 1. Extract email addresses
    const emails = combined.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
    for (const email of emails) allowedValues.add(email.trim());

    // 2. Extract key: value or key=value patterns (e.g. username: student, password: Password123)
    const kvRegex = /(?:username|user|email|password|mật khẩu|pass|pwd|account|login)\s*[:=]\s*([^\s,;/\n]+)/gi;
    let match: RegExpExecArray | null;
    while ((match = kvRegex.exec(combined)) !== null) {
      if (match[1]) allowedValues.add(match[1].trim());
    }

    // 3. Extract tokens from slash or comma or newline delimited patterns, e.g. "valid: admin@example.com / password123"
    if (testData) {
      const cleaned = testData.replace(/^(?:valid|credentials?|happy path)\s*[:=]\s*/i, '');
      const tokens = cleaned.split(/[\/,;\n]+/).map((t) => t.trim()).filter(Boolean);
      for (const t of tokens) {
        const kv = t.match(/^(?:username|user|email|password|mật khẩu|pass|pwd)\s*[:=]\s*(.+)$/i);
        if (kv && kv[1]) {
          allowedValues.add(kv[1].trim());
        } else if (t.length > 0 && !/^(valid|credentials?)$/i.test(t)) {
          allowedValues.add(t);
        }
      }
    }

    const valuesArray = Array.from(allowedValues).filter((v) => v.length > 0);
    return {
      hasValidCredentials: valuesArray.length > 0,
      allowedValues: valuesArray,
    };
  }

  /**
   * Deduplication check
   */
  private isDuplicateScenario(a: RawGeneratedScenario, b: ScenarioValidationVerdict): boolean {
    if (!b.testCase) return false;
    if (a.name.trim().toLowerCase() === b.name.trim().toLowerCase()) return true;

    // Check if steps have identical action types and target descriptions
    if (a.steps.length === b.testCase.steps.length) {
      const allStepsMatch = a.steps.every((s, idx) => {
        const bStep = b.testCase!.steps[idx];
        return (
          s.action.type === bStep.action.type &&
          (s.action.target_description === bStep.action.target_description ||
            s.targetDescription === bStep.targetDescription) &&
          (s.action.value || '') === (bStep.action.value || '')
        );
      });
      if (allStepsMatch) return true;
    }

    return false;
  }

  /**
   * Validate a set of raw scenarios and compute set-level coverage gaps.
   */
  validateSet(
    rawScenarios: RawGeneratedScenario[],
    context: ValidationContext
  ): SetValidationResult {
    const verdicts: ScenarioValidationVerdict[] = [];
    for (const raw of rawScenarios) {
      const v = this.validate(raw, context, verdicts);
      verdicts.push(v);
    }
    const coverageGaps = checkCoverageGaps(verdicts, context);
    const acceptedCount = verdicts.filter((v) => v.accepted).length;

    return {
      acceptedCount,
      totalCount: rawScenarios.length,
      coverageGaps,
      verdicts,
    };
  }
}

/**
 * Pure helper: extract valid username/email and password from testData or requirement string.
 */
export function extractValidCredentials(testData?: string, requirement?: string): ValidCredentials {
  const combined = `${testData || ''} ${requirement || ''}`.trim();
  if (!combined) return {};

  let validUser: string | undefined;
  let validPassword: string | undefined;

  // 1. Check explicit key: value or key=value patterns
  const userMatch = combined.match(/(?:username|user|email|tài khoản|account)\s*[:=]\s*([^\s,;/\n]+)/i);
  if (userMatch && userMatch[1]) {
    validUser = userMatch[1].trim();
  }

  const passMatch = combined.match(/(?:password|pass|pwd|mật khẩu)\s*[:=]\s*([^\s,;/\n]+)/i);
  if (passMatch && passMatch[1]) {
    validPassword = passMatch[1].trim();
  }

  // 2. Fallback for email pattern in text
  if (!validUser) {
    const emailMatch = combined.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    if (emailMatch) {
      validUser = emailMatch[0].trim();
    }
  }

  // 3. Fallback for delimited token patterns, e.g. "valid: admin@example.com / password123"
  if (testData && (!validUser || !validPassword)) {
    const cleaned = testData.replace(/^(?:valid|credentials?|happy path)\s*[:=]\s*/i, '');
    const tokens = cleaned.split(/[\/,;\n]+/).map((t) => t.trim()).filter(Boolean);
    if (tokens.length >= 2) {
      if (!validUser && tokens[0]) {
        validUser = tokens[0].replace(/^(?:user|username|email)\s*[:=]\s*/i, '').trim();
      }
      if (!validPassword && tokens[1]) {
        validPassword = tokens[1].replace(/^(?:pass|password|pwd)\s*[:=]\s*/i, '').trim();
      }
    }
  }

  return { validUser, validPassword };
}

/**
 * Pure function: check coverage gaps over validated scenarios and observation.
 * No keyword matching on scenario names or descriptions; only step values and field types.
 */
export function checkCoverageGaps(
  scenarios: Array<ScenarioValidationVerdict | RawGeneratedScenario>,
  context: ValidationContext
): string[] {
  // Precondition checks
  const passwordElements = (context.observedElements || []).filter((e) => e.type === 'password');
  const userElements = (context.observedElements || []).filter(
    (e) => e.type === 'email' || e.type === 'text' || (e.tag === 'input' && !e.type)
  );

  const skipped: string[] = [];
  if (passwordElements.length === 0 || userElements.length === 0) {
    skipped.push('coverage_check_skipped:no_credential_fields');
  }

  const { validUser, validPassword } = extractValidCredentials(context.testData, context.requirement);
  if (!validUser || !validPassword) {
    skipped.push('coverage_check_skipped:no_credentials');
  }

  if (skipped.length > 0) {
    return skipped;
  }

  const normValidUser = validUser!.trim().toLowerCase();
  const normValidPass = validPassword!.trim().toLowerCase();

  let hasWrongPasswordOnly = false;
  let hasWrongUsernameOnly = false;

  for (const item of scenarios) {
    // Only accepted scenarios (ignore rejected ones)
    if ('accepted' in item && item.accepted === false) {
      continue;
    }

    // Read category from the explicit field on the verdict or raw scenario (never from metadata.tags[0])
    let category: string | undefined;
    if ('category' in item && typeof item.category === 'string') {
      category = item.category;
    } else if ('steps' in item) {
      category = (item as any).category;
    }

    if (category !== 'negative_invalid_input') {
      continue;
    }

    let steps: Array<{ action?: { type?: string; target_description?: string; value?: string }; targetDescription?: string; value?: string }> = [];
    if ('testCase' in item && item.testCase) {
      steps = item.testCase.steps as any[];
    } else if ('steps' in item) {
      steps = (item as any).steps as any[];
    }

    let userFillVal: string | undefined;
    let passFillVal: string | undefined;

    for (const step of steps) {
      const actionType = step.action?.type;
      if (actionType !== 'fill') continue;

      const targetDesc = step.action?.target_description || step.targetDescription || '';
      const val = step.action?.value !== undefined ? step.action.value : (step as any).value;

      if (userElements.some((e) => matchesElement(targetDesc, e))) {
        userFillVal = val ?? '';
      }
      if (passwordElements.some((e) => matchesElement(targetDesc, e))) {
        passFillVal = val ?? '';
      }
    }

    if (userFillVal !== undefined && passFillVal !== undefined) {
      const normUser = userFillVal.trim().toLowerCase();
      const normPass = passFillVal.trim().toLowerCase();

      // Rule 1: wrong password only
      // steps fill the email/text field with a value equal to the testData valid value
      // AND fill the password field with a different non-empty value
      if (normUser === normValidUser && normPass.length > 0 && normPass !== normValidPass) {
        hasWrongPasswordOnly = true;
      }

      // Rule 2: wrong username only
      // non-valid email/text value (non-empty) AND password equal to valid testData password
      if (normUser.length > 0 && normUser !== normValidUser && normPass === normValidPass) {
        hasWrongUsernameOnly = true;
      }
    }
  }

  const gaps: string[] = [];
  if (!hasWrongPasswordOnly) {
    gaps.push('coverage_gap:wrong_password_only');
  }
  if (!hasWrongUsernameOnly) {
    gaps.push('coverage_gap:wrong_username_only');
  }

  return gaps;
}
