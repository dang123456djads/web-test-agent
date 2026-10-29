import * as crypto from 'crypto';
import { RequirementTestGenerator } from '../src/generator/requirement-generator';

const prompt = RequirementTestGenerator.getSystemPrompt();
const sha256 = crypto.createHash('sha256').update(prompt).digest('hex');

console.log('--- SYSTEM PROMPT ---');
console.log(prompt);
console.log('--- SHA-256 ---');
console.log(sha256);
