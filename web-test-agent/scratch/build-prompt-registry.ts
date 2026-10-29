import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { RequirementTestGenerator } from '../src/generator/requirement-generator';

const promptsDir = path.resolve('docs/prompts');
if (!fs.existsSync(promptsDir)) {
  fs.mkdirSync(promptsDir, { recursive: true });
}

const v14Text = RequirementTestGenerator.getSystemPrompt();

const v14Negative = `3. For NEGATIVE scenarios:
   - You may generate representative invalid inputs (e.g. 'invalid_user@example.test', 'wrongpassword') to test error handling.
   - An empty value is allowed only in negative_empty scenarios, and a click-only scenario with no fill steps is also valid for that category.`;

const v13Negative = `3. For NEGATIVE scenarios:
   - You may generate representative invalid inputs (e.g. 'invalid_user@example.test', 'wrongpassword', or empty string '') to test error handling.`;

const v13Text = v14Text.replace(v14Negative, v13Negative);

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

function sha256(content: string) {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

const registry = [
  {
    version: 'rq1-slice1-v1.2',
    file: 'v1.2.txt',
    text: v12Text,
    expectedHash: 'd305a0377c418fe9b6a622948185e23aa5c2916c9ac54e28ae520bbd6fe7742d',
    source: 'Task log transcript_full.jsonl line 390 (conversation c9b491a6-8a82-46ae-9f28-796b2311e3d6)',
  },
  {
    version: 'rq1-slice1-v1.3',
    file: 'v1.3.txt',
    text: v13Text,
    expectedHash: 'a16c0cd8f3641b02a8fa51ca052ee524e5ed37018f2e77c87755bb9e349379eb',
    source: 'Task log transcript_full.jsonl lines 429-434 (conversation c9b491a6-8a82-46ae-9f28-796b2311e3d6)',
  },
  {
    version: 'rq1-slice1-v1.4',
    file: 'v1.4.txt',
    text: v14Text,
    expectedHash: 'a954e244c5054331c7eb92f0c67b6f9351407319dfed4a1ebd201101edc0b057',
    source: 'src/generator/requirement-generator.ts (active codebase; task log lines 922-945)',
  },
];

const indexMap: Record<string, { sha256: string; file: string; source: string; matchesReported: boolean }> = {};

for (const item of registry) {
  const filePath = path.join(promptsDir, item.file);
  fs.writeFileSync(filePath, item.text, 'utf8');

  // Also write canonical version named files for convenience
  const canonicalPath = path.join(promptsDir, `${item.version}.txt`);
  fs.writeFileSync(canonicalPath, item.text, 'utf8');

  const computed = sha256(item.text);
  const matches = computed === item.expectedHash;
  indexMap[item.version] = {
    sha256: computed,
    file: item.file,
    source: item.source,
    matchesReported: matches,
  };
  console.log(`[${item.version}] => SHA-256: ${computed} (matches expected: ${matches})`);
}

const indexPath = path.join(promptsDir, 'index.json');
fs.writeFileSync(indexPath, JSON.stringify(indexMap, null, 2), 'utf8');
console.log('Saved index to:', indexPath);
