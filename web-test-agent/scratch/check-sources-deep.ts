import * as fs from 'fs';

function examine() {
  // Call 1
  const c1 = JSON.parse(fs.readFileSync('experiments/generated/42bf8de9-5c50-4cdb-abc5-a5502523b7fa.meta.json', 'utf8'));
  console.log('--- CALL 1 ---');
  console.log('promptVersion:', c1.promptVersion);
  console.log('systemPromptHash:', c1.systemPromptHash);
  console.log('model:', c1.model, 'modelVersion:', c1.modelVersion);
  console.log('generatedAt:', c1.generatedAt);
  console.log('tokenUsage:', c1.tokenUsage);
  console.log('latencyMs:', c1.latencyMs);
  console.log('has rawResponse:', Boolean(c1.rawResponse));

  // Extract requirement, testData, expectedOutcomes, url from userPrompt if present
  const u1 = c1.prompt?.userPrompt || '';
  const urlMatch1 = u1.match(/TARGET URL:\s*([^\r\n]+)/);
  const reqMatch1 = u1.match(/NATURAL LANGUAGE REQUIREMENT:\s*\r?\n"([^"]+)"/);
  const tdMatch1 = u1.match(/TEST DATA \(Provided by user\):\s*\r?\n([\s\S]*?)\r?\n\r?\nEXPECTED OUTCOMES/);
  const eoMatch1 = u1.match(/EXPECTED OUTCOMES \(Provided by user\):\s*\r?\n([\s\S]*?)\r?\n\r?\nOBSERVED INTERACTIVE/);
  console.log('C1 parsed url:', urlMatch1?.[1]);
  console.log('C1 parsed req:', reqMatch1?.[1]);
  console.log('C1 parsed testData:', tdMatch1?.[1]?.trim());
  console.log('C1 parsed expectedOutcomes:', eoMatch1?.[1]?.trim());

  // Call 4
  const log4 = fs.readFileSync('C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/tasks/task-366.log', 'utf8');
  console.log('--- CALL 4 (log) ---');
  const req4 = log4.match(/Requirement:\s*"([^"]+)"/);
  const td4 = log4.match(/TestData:\s*"([^"]+)"/);
  const eo4 = log4.match(/ExpectedOutcomes:\s*"([^"]*)"/);
  const start4 = log4.match(/"time":"([^"]+)".*?"event":"llm_request_start"/);
  const reqModel4 = log4.match(/"requested_model":"([^"]+)"/);
  const servedModel4 = log4.match(/"served_model":"([^"]+)"/);
  const latency4 = log4.match(/Step 3 call completed in (\d+)ms/);
  const tokenUsage4Match = log4.match(/"Token Usage":\s*(\{[\s\S]*?\})/);
  const rawJson4Match = log4.match(/=+\s*RAW JSON VERBATIM\s*=+\r?\n([\s\S]*?)\r?\n=+\s*END RAW JSON\s*=/);
  console.log('C4 req:', req4?.[1]);
  console.log('C4 td:', td4?.[1]);
  console.log('C4 eo:', eo4?.[1]);
  console.log('C4 start:', start4?.[1]);
  console.log('C4 reqModel:', reqModel4?.[1]);
  console.log('C4 servedModel:', servedModel4?.[1]);
  console.log('C4 latencyMs:', latency4?.[1]);
  console.log('C4 tokenUsage:', tokenUsage4Match?.[1]);
  console.log('C4 has rawJson:', Boolean(rawJson4Match?.[1]));

  // Call A & B
  const ca = JSON.parse(fs.readFileSync('scratch/step2-call-a.json', 'utf8'));
  const cb = JSON.parse(fs.readFileSync('scratch/step2-call-b.json', 'utf8'));
  console.log('--- CALL A ---');
  console.log('CA keys:', Object.keys(ca));
  console.log('CA modelVersion:', ca.modelVersion, 'latencyMs:', ca.latencyMs, 'tokenUsage:', ca.tokenUsage);
  console.log('--- CALL B ---');
  console.log('CB keys:', Object.keys(cb));
  console.log('CB modelVersion:', cb.modelVersion, 'latencyMs:', cb.latencyMs, 'tokenUsage:', cb.tokenUsage);
}

examine();
