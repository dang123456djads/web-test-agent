import { RequirementScenarioValidator, ValidationContext } from '../src/generator/requirement-validator';
import { CompactElement } from '../src/observer/types';
import { RawGeneratedScenario } from '../src/generator/types';

const validator = new RequirementScenarioValidator();

const contextWithEmptyName: ValidationContext = {
  url: 'http://example.com',
  requirement: 'test',
  observedElements: [
    { tag: 'input', role: 'textbox', id: 'input-1', name: '' },
    { tag: 'button', role: 'button', id: 'btn-1', visibleText: '' },
  ],
  pageSignals: [],
};

const scenarioWithNonExistentId: RawGeneratedScenario = {
  name: 'Nonexistent ID test',
  description: 'Test',
  category: 'positive',
  isPositive: true,
  steps: [
    {
      order: 1,
      action: { type: 'click', target_description: '#does-not-exist' },
      targetDescription: 'some target',
    },
  ],
  assertions: [
    { type: 'no_error', description: 'no error' },
  ],
  oracle_confidence: 'low',
};

const verdict1 = validator.validate(scenarioWithNonExistentId, contextWithEmptyName);
console.log('Test 1 (#does-not-exist): grounded =', verdict1.grounded, 'reason =', verdict1.stepGrounding[0]?.reason);

// What if target is "does-not-exist" (without #)?
const scenarioWithoutHash: RawGeneratedScenario = {
  name: 'Nonexistent without hash',
  description: 'Test',
  category: 'positive',
  isPositive: true,
  steps: [
    {
      order: 1,
      action: { type: 'click', target_description: 'does-not-exist' },
      targetDescription: 'does-not-exist',
    },
  ],
  assertions: [
    { type: 'no_error', description: 'no error' },
  ],
  oracle_confidence: 'low',
};

const contextWithShortName: ValidationContext = {
  url: 'http://example.com',
  requirement: 'test',
  observedElements: [
    { tag: 'input', role: 'textbox', id: 'input-1', name: 'id' },
    { tag: 'button', role: 'button', id: 'btn-1', name: 'to' },
  ],
  pageSignals: [],
};

const verdict2 = validator.validate(scenarioWithoutHash, contextWithShortName);
console.log('Test 2 (does-not-exist with short names in DOM): grounded =', verdict2.grounded, 'reason =', verdict2.stepGrounding[0]?.reason);

// What if step has target "valid input" and DOM has name: "id"?
const scenarioValid: RawGeneratedScenario = {
  name: 'Valid input step',
  description: 'Test',
  category: 'positive',
  isPositive: true,
  steps: [
    {
      order: 1,
      action: { type: 'fill', target_description: 'valid input', value: 'admin@example.com' },
      targetDescription: 'valid input',
    },
  ],
  assertions: [
    { type: 'no_error', description: 'no error' },
  ],
  oracle_confidence: 'low',
};

const verdict3 = validator.validate(scenarioValid, contextWithShortName);
console.log('Test 3 ("valid input" matched name="id"): grounded =', verdict3.grounded, 'matched =', verdict3.stepGrounding[0]?.matchedSelector);

// What if step has target "button to submit" and DOM has name: "to"?
const scenarioTo: RawGeneratedScenario = {
  name: 'Button to submit step',
  description: 'Test',
  category: 'positive',
  isPositive: true,
  steps: [
    {
      order: 1,
      action: { type: 'click', target_description: 'button to submit' },
      targetDescription: 'button to submit',
    },
  ],
  assertions: [
    { type: 'no_error', description: 'no error' },
  ],
  oracle_confidence: 'low',
};

const verdict4 = validator.validate(scenarioTo, contextWithShortName);
console.log('Test 4 ("button to submit" matched name="to"): grounded =', verdict4.grounded, 'matched =', verdict4.stepGrounding[0]?.matchedSelector);
