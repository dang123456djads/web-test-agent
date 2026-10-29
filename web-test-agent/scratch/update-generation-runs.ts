import fs from 'fs';
import path from 'path';

const runsDir = path.resolve('data/generation-runs');

const updates: Record<string, { requestedModel: string | null; recoveredFromSource: string }> = {
  '2026-10-22T03-28-19.392Z_rq1-slice1-v1.2_call1.json': {
    requestedModel: 'gemini-3.5-flash',
    recoveredFromSource: 'C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/tasks/task-261.log:4',
  },
  '2026-10-22T03-28-45.192Z_rq1-slice1-v1.2_call2.json': {
    requestedModel: 'gemini-3.5-flash',
    recoveredFromSource: 'C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/tasks/task-261.log:18',
  },
  '2026-10-22T03-29-10.310Z_rq1-slice1-v1.2_call3.json': {
    requestedModel: 'gemini-3.5-flash',
    recoveredFromSource: 'C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/tasks/task-261.log:32',
  },
  '2026-10-22T03-38-25.696Z_rq1-slice1-v1.2_call4.json': {
    requestedModel: 'gemini-3.5-flash',
    recoveredFromSource: 'C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/tasks/task-366.log:7',
  },
  '2026-10-22T07-49-52.096Z_rq1-slice1-v1.3_callA.json': {
    requestedModel: 'gemini-3.6-flash',
    recoveredFromSource: 'C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/tasks/task-654.log:12',
  },
  '2026-10-22T07-50-18.472Z_rq1-slice1-v1.3_callB.json': {
    requestedModel: 'gemini-3.6-flash',
    recoveredFromSource: 'C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/tasks/task-654.log:33',
  },
};

for (const [file, info] of Object.entries(updates)) {
  const filePath = path.join(runsDir, file);
  const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const before = data.requestedModel;
  data.requestedModel = info.requestedModel;
  data.requestedModelRecoveredFrom = info.recoveredFromSource;
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  console.log(`Updated ${file}: requestedModel [${before} -> ${data.requestedModel}], source: ${info.recoveredFromSource}`);
}
