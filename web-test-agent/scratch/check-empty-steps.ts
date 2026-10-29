import * as fs from 'fs';
const c1 = JSON.parse(JSON.parse(fs.readFileSync('experiments/generated/42bf8de9-5c50-4cdb-abc5-a5502523b7fa.meta.json', 'utf8')).rawResponse).scenarios[3];
const c2 = JSON.parse(JSON.parse(fs.readFileSync('experiments/generated/742d9ab3-8bdb-4824-9167-208331c941f0.meta.json', 'utf8')).rawResponse).scenarios[3];
const c3 = JSON.parse(JSON.parse(fs.readFileSync('experiments/generated/463f9084-994d-4be5-bcb2-cb8f4d075c0a.meta.json', 'utf8')).rawResponse).scenarios[3];

console.log('Call 1 scenario 4 steps:', JSON.stringify(c1.steps));
console.log('Call 2 scenario 4 steps:', JSON.stringify(c2.steps));
console.log('Call 3 scenario 4 steps:', JSON.stringify(c3.steps));
