import { RequirementScenarioValidator } from '../src/generator/requirement-validator';
import { ElementDescriptor } from '../src/models/schemas';

// Test what happens if descriptors with short attributes are sanitized for candidateGen
const descriptors: ElementDescriptor[] = [
  { tag: 'input', role: 'textbox', id: 'field-foo', name: 'id' }
];

const norm = 'valid username';

const sanitizedDescriptors = descriptors.map((d) => ({
  ...d,
  id: d.id,
  name: d.name && (d.name.trim().length >= 4 || d.name.trim().toLowerCase() === norm) ? d.name : undefined,
  text: d.text && (d.text.trim().length >= 4 || d.text.trim().toLowerCase() === norm) ? d.text : undefined,
  aria_label: d.aria_label && (d.aria_label.trim().length >= 4 || d.aria_label.trim().toLowerCase() === norm) ? d.aria_label : undefined,
  placeholder: d.placeholder && (d.placeholder.trim().length >= 4 || d.placeholder.trim().toLowerCase() === norm) ? d.placeholder : undefined,
}));

console.log('Sanitized descriptors:', sanitizedDescriptors);

const v = new RequirementScenarioValidator();
const res = (v as any).candidateGen.generateCandidates('valid username', 'fill', sanitizedDescriptors);
const ranked = (v as any).ranker.rankCandidates(res);
console.log('Ranked candidates:', ranked.ranked);
