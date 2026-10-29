import { RequirementScenarioValidator, ValidationContext } from '../src/generator/requirement-validator';
import { CompactElement } from '../src/observer/types';
import { RawGeneratedScenario } from '../src/generator/types';

const validator = new RequirementScenarioValidator();

// Test case 1: Element has empty name, step targets "#does-not-exist" or "does-not-exist"
const context1: ValidationContext = {
  url: 'http://example.com',
  requirement: 'test',
  observedElements: [
    { tag: 'input', role: 'textbox', name: '', id: 'foo' },
    { tag: 'input', role: 'textbox', name: 'id', id: 'bar' },
  ],
  pageSignals: [],
};

const v1 = (validator as any).checkStepGrounding('#does-not-exist', 'click', [], context1.observedElements);
console.log('v1 (#does-not-exist):', v1);

const v2 = (validator as any).checkStepGrounding('does-not-exist', 'click', [], context1.observedElements);
console.log('v2 (does-not-exist):', v2);

// Test case 2: Step target is "valid" or "provide info", observed element has name: "id"
const v3 = (validator as any).checkStepGrounding('valid', 'click', [], context1.observedElements);
console.log('v3 ("valid" against name: "id"):', v3);

// Test case 3: Step target is "button to submit", observed element has name: "to"
const context2: ValidationContext = {
  url: 'http://example.com',
  requirement: 'test',
  observedElements: [
    { tag: 'button', role: 'button', name: 'to', visibleText: 'to' },
  ],
  pageSignals: [],
};

const v4 = (validator as any).checkStepGrounding('button to submit', 'click', [], context2.observedElements);
console.log('v4 ("button to submit" against name: "to"):', v4);

// Test case 4: What about full scenario validation?
const scenario: RawGeneratedScenario = {
  name: 'Test scenario',
  description: 'Test',
  category: 'positive',
  isPositive: true,
  steps: [
    {
      order: 1,
      action: { type: 'click', target_description: '#does-not-exist' },
      targetDescription: 'some description containing id',
    },
  ],
  assertions: [
    { type: 'no_error', description: 'no error' },
  ],
  oracle_confidence: 'low',
};

const contextWithEmpty: ValidationContext = {
  url: 'http://example.com',
  requirement: 'test',
  observedElements: [
    { tag: 'input', role: 'textbox', name: '', id: 'email' },
    { tag: 'input', role: 'textbox', name: 'id', id: 'pwd' },
  ],
  pageSignals: [],
};

const verdict = validator.validate(scenario, contextWithEmpty);
console.log('Scenario verdict with #does-not-exist step:', {
  accepted: verdict.accepted,
  grounded: verdict.grounded,
  groundedStepRatio: verdict.groundedStepRatio,
  flags: verdict.validationFlags,
  stepGrounding: verdict.stepGrounding,
});
