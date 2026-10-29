import * as fs from 'fs';
import * as path from 'path';

function inspectSources() {
  console.log('=== CALL 1 ===');
  const c1 = JSON.parse(fs.readFileSync('experiments/generated/42bf8de9-5c50-4cdb-abc5-a5502523b7fa.meta.json', 'utf8'));
  console.log('C1 keys:', Object.keys(c1));
  console.log('C1 model:', c1.model, 'modelVersion:', c1.modelVersion, 'promptVersion:', c1.promptVersion);
  console.log('C1 generatedAt:', c1.generatedAt, 'latencyMs:', c1.latencyMs, 'usage:', c1.tokenUsage);
  console.log('C1 prompt keys:', c1.prompt ? Object.keys(c1.prompt) : null);
  if (c1.prompt?.userPrompt) {
    console.log('C1 userPrompt slice:', c1.prompt.userPrompt.slice(0, 150));
  }

  console.log('\n=== CALL 2 ===');
  const c2 = JSON.parse(fs.readFileSync('experiments/generated/742d9ab3-8bdb-4824-9167-208331c941f0.meta.json', 'utf8'));
  console.log('C2 keys:', Object.keys(c2));
  console.log('C2 model:', c2.model, 'modelVersion:', c2.modelVersion, 'promptVersion:', c2.promptVersion);
  console.log('C2 generatedAt:', c2.generatedAt, 'latencyMs:', c2.latencyMs, 'usage:', c2.tokenUsage);

  console.log('\n=== CALL 3 ===');
  const c3 = JSON.parse(fs.readFileSync('experiments/generated/463f9084-994d-4be5-bcb2-cb8f4d075c0a.meta.json', 'utf8'));
  console.log('C3 keys:', Object.keys(c3));
  console.log('C3 model:', c3.model, 'modelVersion:', c3.modelVersion, 'promptVersion:', c3.promptVersion);
  console.log('C3 generatedAt:', c3.generatedAt, 'latencyMs:', c3.latencyMs, 'usage:', c3.tokenUsage);

  console.log('\n=== CALL 4 (task-366.log) ===');
  const logPath = 'C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/tasks/task-366.log';
  const logContent = fs.readFileSync(logPath, 'utf8');
  console.log('Log snippet:');
  console.log(logContent.slice(0, 600));

  console.log('\n=== CALL A ===');
  const ca = JSON.parse(fs.readFileSync('scratch/step2-call-a.json', 'utf8'));
  console.log('CA keys:', Object.keys(ca));
  console.log('CA metrics:', ca.metrics);
  console.log('CA model:', ca.model);

  console.log('\n=== CALL B ===');
  const cb = JSON.parse(fs.readFileSync('scratch/step2-call-b.json', 'utf8'));
  console.log('CB keys:', Object.keys(cb));
  console.log('CB metrics:', cb.metrics);
  console.log('CB model:', cb.model);
}

inspectSources();
