import crypto from 'crypto';
import { RequirementTestGenerator } from '../src/generator/requirement-generator';

const currentV14 = RequirementTestGenerator.getSystemPrompt();

// In v1.3, the negative scenario text was:
// 3. For NEGATIVE scenarios:\n   - You may generate representative invalid inputs (e.g. 'invalid_user@example.test', 'wrongpassword', or empty string '') to test error handling.
const v14Negative = `3. For NEGATIVE scenarios:
   - You may generate representative invalid inputs (e.g. 'invalid_user@example.test', 'wrongpassword') to test error handling.
   - An empty value is allowed only in negative_empty scenarios, and a click-only scenario with no fill steps is also valid for that category.`;

const v13Negative = `3. For NEGATIVE scenarios:
   - You may generate representative invalid inputs (e.g. 'invalid_user@example.test', 'wrongpassword', or empty string '') to test error handling.`;

const v13Text = currentV14.replace(v14Negative, v13Negative);

// In v1.2, the expected outcomes section was:
const v13ExpectedOutcomes = `Expected outcomes not observable before submitting:
- For positive scenarios without EXPECTED OUTCOMES, a success outcome is NOT observable before submitting. Do not assert on a feedback or message container to prove success. Use no_error as the only assertion and add the flag outcome_unobservable.
- For negative test scenarios, assert 'element_visible' on an observed feedback/error container (e.g. from pageSignals), OR
- Use outcomes explicitly provided in the EXPECTED OUTCOMES section or requirement text.
- If no error container exists in pageSignals and no expected outcome is given, assert 'no_error' or set oracle_confidence to "low" and add flag "outcome_unobservable".
- You MUST NEVER invent exact error wording in an 'element_text' assertion.`;

const v12ExpectedOutcomes = `Expected outcomes not observable before submitting:
- For negative test scenarios, assert 'element_visible' on an observed feedback/error container (e.g. from pageSignals), OR
- Use outcomes explicitly provided in the EXPECTED OUTCOMES section or requirement text.
- If no error container exists in pageSignals and no expected outcome is given, assert 'no_error' or set oracle_confidence to "low" and add flag "outcome_unobservable".
- You MUST NEVER invent exact error wording in an 'element_text' assertion.`;

const v12Text = v13Text.replace(v13ExpectedOutcomes, v12ExpectedOutcomes);

function hash(s: string) {
  return crypto.createHash('sha256').update(s).digest('hex');
}

console.log('v1.4 Hash:');
console.log('  Computed:', hash(currentV14));
console.log('  Expected: a954e244c5054331c7eb92f0c67b6f9351407319dfed4a1ebd201101edc0b057');
console.log('  Match?', hash(currentV14) === 'a954e244c5054331c7eb92f0c67b6f9351407319dfed4a1ebd201101edc0b057');

console.log('\nv1.3 Hash:');
console.log('  Computed:', hash(v13Text));
console.log('  Expected: a16c0cd8f3641b02a8fa51ca052ee524e5ed37018f2e77c87755bb9e349379eb');
console.log('  Match?', hash(v13Text) === 'a16c0cd8f3641b02a8fa51ca052ee524e5ed37018f2e77c87755bb9e349379eb');

console.log('\nv1.2 Hash:');
console.log('  Computed:', hash(v12Text));
console.log('  Expected: d305a0377c418fe9b6a622948185e23aa5c2916c9ac54e28ae520bbd6fe7742d');
console.log('  Match?', hash(v12Text) === 'd305a0377c418fe9b6a622948185e23aa5c2916c9ac54e28ae520bbd6fe7742d');
