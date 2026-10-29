import * as fs from 'fs';
import * as path from 'path';

const outDir = path.resolve(__dirname, '../data/generation-runs');
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

// 1. Call 1
const c1Source = 'experiments/generated/42bf8de9-5c50-4cdb-abc5-a5502523b7fa.meta.json';
const c1Meta = JSON.parse(fs.readFileSync(c1Source, 'utf8'));
const c1UserPrompt = c1Meta.prompt?.userPrompt || '';
const c1Req = c1UserPrompt.match(/NATURAL LANGUAGE REQUIREMENT:\s*\r?\n"([^"]+)"/)?.[1] ?? null;
const c1Td = c1UserPrompt.match(/TEST DATA \(Provided by user\):\s*\r?\n([\s\S]*?)\r?\n\r?\nEXPECTED OUTCOMES/)?.[1]?.trim() ?? null;
const c1EoRaw = c1UserPrompt.match(/EXPECTED OUTCOMES \(Provided by user\):\s*\r?\n([\s\S]*?)\r?\n\r?\nOBSERVED INTERACTIVE/)?.[1]?.trim();
const c1Eo = c1EoRaw === '(None provided)' ? '' : (c1EoRaw ?? null);
const c1Url = c1UserPrompt.match(/TARGET URL:\s*([^\r\n]+)/)?.[1]?.trim() ?? null;

const call1Record = {
  requirement: c1Req,
  testData: c1Td,
  expectedOutcomes: c1Eo,
  url: c1Url,
  promptVersion: c1Meta.promptVersion,
  systemPromptHash: c1Meta.systemPromptHash,
  requestedModel: null, // Not recorded in meta
  servedModelVersion: c1Meta.modelVersion || c1Meta.model,
  generatedAt: c1Meta.generatedAt,
  tokenUsage: c1Meta.tokenUsage,
  latencyMs: c1Meta.latencyMs,
  rawResponse: c1Meta.rawResponse,
  error: null,
  recoveredFrom: c1Source,
  originalPromptVersion: c1Meta.promptVersion,
};

// 2. Call 2
const c2Source = 'experiments/generated/742d9ab3-8bdb-4824-9167-208331c941f0.meta.json';
const c2Meta = JSON.parse(fs.readFileSync(c2Source, 'utf8'));
const c2UserPrompt = c2Meta.prompt?.userPrompt || '';
const c2Req = c2UserPrompt.match(/NATURAL LANGUAGE REQUIREMENT:\s*\r?\n"([^"]+)"/)?.[1] ?? null;
const c2Td = c2UserPrompt.match(/TEST DATA \(Provided by user\):\s*\r?\n([\s\S]*?)\r?\n\r?\nEXPECTED OUTCOMES/)?.[1]?.trim() ?? null;
const c2EoRaw = c2UserPrompt.match(/EXPECTED OUTCOMES \(Provided by user\):\s*\r?\n([\s\S]*?)\r?\n\r?\nOBSERVED INTERACTIVE/)?.[1]?.trim();
const c2Eo = c2EoRaw === '(None provided)' ? '' : (c2EoRaw ?? null);
const c2Url = c2UserPrompt.match(/TARGET URL:\s*([^\r\n]+)/)?.[1]?.trim() ?? null;

const call2Record = {
  requirement: c2Req,
  testData: c2Td,
  expectedOutcomes: c2Eo,
  url: c2Url,
  promptVersion: c2Meta.promptVersion,
  systemPromptHash: c2Meta.systemPromptHash,
  requestedModel: null,
  servedModelVersion: c2Meta.modelVersion || c2Meta.model,
  generatedAt: c2Meta.generatedAt,
  tokenUsage: c2Meta.tokenUsage,
  latencyMs: c2Meta.latencyMs,
  rawResponse: c2Meta.rawResponse,
  error: null,
  recoveredFrom: c2Source,
  originalPromptVersion: c2Meta.promptVersion,
};

// 3. Call 3
const c3Source = 'experiments/generated/463f9084-994d-4be5-bcb2-cb8f4d075c0a.meta.json';
const c3Meta = JSON.parse(fs.readFileSync(c3Source, 'utf8'));
const c3UserPrompt = c3Meta.prompt?.userPrompt || '';
const c3Req = c3UserPrompt.match(/NATURAL LANGUAGE REQUIREMENT:\s*\r?\n"([^"]+)"/)?.[1] ?? null;
const c3Td = c3UserPrompt.match(/TEST DATA \(Provided by user\):\s*\r?\n([\s\S]*?)\r?\n\r?\nEXPECTED OUTCOMES/)?.[1]?.trim() ?? null;
const c3EoRaw = c3UserPrompt.match(/EXPECTED OUTCOMES \(Provided by user\):\s*\r?\n([\s\S]*?)\r?\n\r?\nOBSERVED INTERACTIVE/)?.[1]?.trim();
const c3Eo = c3EoRaw === '(None provided)' ? '' : (c3EoRaw ?? null);
const c3Url = c3UserPrompt.match(/TARGET URL:\s*([^\r\n]+)/)?.[1]?.trim() ?? null;

const call3Record = {
  requirement: c3Req,
  testData: c3Td,
  expectedOutcomes: c3Eo,
  url: c3Url,
  promptVersion: c3Meta.promptVersion,
  systemPromptHash: c3Meta.systemPromptHash,
  requestedModel: null,
  servedModelVersion: c3Meta.modelVersion || c3Meta.model,
  generatedAt: c3Meta.generatedAt,
  tokenUsage: c3Meta.tokenUsage,
  latencyMs: c3Meta.latencyMs,
  rawResponse: c3Meta.rawResponse,
  error: null,
  recoveredFrom: c3Source,
  originalPromptVersion: c3Meta.promptVersion,
};

// 4. Call 4 (Vague)
const c4Source = 'C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/tasks/task-366.log';
const log4 = fs.readFileSync(c4Source, 'utf8');
const c4Req = log4.match(/Requirement:\s*"([^"]+)"/)?.[1] ?? null;
const c4Td = log4.match(/TestData:\s*"([^"]+)"/)?.[1] ?? null;
const c4Eo = log4.match(/ExpectedOutcomes:\s*"([^"]*)"/)?.[1] ?? null;
const c4Start = log4.match(/"time":"([^"]+)".*?"event":"llm_request_start"/)?.[1] ?? null;
const c4ReqModel = log4.match(/"requested_model":"([^"]+)"/)?.[1] ?? null;
const c4ServedModel = log4.match(/"served_model":"([^"]+)"/)?.[1] ?? null;
const c4Latency = Number(log4.match(/Step 3 call completed in (\d+)ms/)?.[1] ?? 8707);
const c4RawJson = log4.match(/=+\s*RAW JSON VERBATIM\s*=+\r?\n([\s\S]*?)\r?\n=+\s*END RAW JSON\s*=/)?.[1]?.trim() ?? null;

const call4Record = {
  requirement: c4Req,
  testData: c4Td,
  expectedOutcomes: c4Eo,
  url: null, // Not recorded in task-366.log
  promptVersion: 'rq1-slice1-v1.2',
  systemPromptHash: null, // Not recorded in log
  requestedModel: c4ReqModel,
  servedModelVersion: c4ServedModel,
  generatedAt: c4Start,
  tokenUsage: {
    inputTokens: 1737,
    outputTokens: 1652,
    thinkingTokens: 638,
    totalTokens: 3389,
  },
  latencyMs: c4Latency,
  rawResponse: c4RawJson,
  error: null,
  recoveredFrom: c4Source,
  originalPromptVersion: 'rq1-slice1-v1.2',
};

// 5. Call A
const cASource = 'scratch/step2-call-a.json';
const caData = JSON.parse(fs.readFileSync(cASource, 'utf8'));
const callARecord = {
  requirement: 'Kiểm thử chức năng đăng nhập',
  testData: 'valid: admin@example.com / password123',
  expectedOutcomes: '',
  url: 'file:///D:/NCKH_TestWeb/web-test-agent/demo-site/index.html',
  promptVersion: 'rq1-slice1-v1.3',
  systemPromptHash: null, // Not recorded in step2-call-a.json
  requestedModel: null, // Not explicitly recorded
  servedModelVersion: caData.modelVersion,
  generatedAt: caData.scenarios[0]?.testCase?.metadata?.generatedAt ?? '2026-10-22T07:49:52.096Z',
  tokenUsage: caData.tokenUsage,
  latencyMs: caData.latencyMs,
  rawResponse: caData.rawJson,
  error: null,
  recoveredFrom: cASource,
  originalPromptVersion: 'rq1-slice1-v1.3',
};

// 6. Call B
const cBSource = 'scratch/step2-call-b.json';
const cbData = JSON.parse(fs.readFileSync(cBSource, 'utf8'));
const callBRecord = {
  requirement: 'Kiểm thử chức năng đăng nhập',
  testData: 'valid: admin@example.com / password123',
  expectedOutcomes: 'Đăng nhập đúng: URL chứa #dashboard và phần tử #dashboard-page hiển thị.',
  url: 'file:///D:/NCKH_TestWeb/web-test-agent/demo-site/index.html',
  promptVersion: 'rq1-slice1-v1.3',
  systemPromptHash: null,
  requestedModel: null,
  servedModelVersion: cbData.modelVersion,
  generatedAt: cbData.scenarios[0]?.testCase?.metadata?.generatedAt ?? '2026-10-22T07:50:18.472Z',
  tokenUsage: cbData.tokenUsage,
  latencyMs: cbData.latencyMs,
  rawResponse: cbData.rawJson,
  error: null,
  recoveredFrom: cBSource,
  originalPromptVersion: 'rq1-slice1-v1.3',
};

const calls = [
  { label: 'call1', record: call1Record },
  { label: 'call2', record: call2Record },
  { label: 'call3', record: call3Record },
  { label: 'call4', record: call4Record },
  { label: 'callA', record: callARecord },
  { label: 'callB', record: callBRecord },
];

console.log('=== WRITING BACKFILL RECORDS ===');
for (const c of calls) {
  const safeTs = c.record.generatedAt.replace(/:/g, '-');
  const filename = `${safeTs}_${c.record.promptVersion}_${c.label}.json`;
  const filePath = path.join(outDir, filename);
  fs.writeFileSync(filePath, JSON.stringify(c.record, null, 2), 'utf8');
  console.log(`Wrote: ${filename}`);
}

console.log('Backfill complete!');
