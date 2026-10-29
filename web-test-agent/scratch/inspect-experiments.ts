import * as fs from 'fs';
import * as path from 'path';

const dir = path.resolve(__dirname, '../experiments/generated');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.meta.json'));
for (const f of files) {
  const data = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  let scenarios: any[] = [];
  try {
    const raw = JSON.parse(data.rawResponse);
    scenarios = raw.scenarios || [];
  } catch {}
  console.log(f, {
    promptVersion: data.promptVersion,
    generatedAt: data.generatedAt,
    promptRequirement: (data.prompt && data.prompt.requirement) ? data.prompt.requirement : (typeof data.prompt === 'string' ? data.prompt.slice(0, 30) : undefined),
    scenariosCount: scenarios.length,
    scenarioNames: scenarios.map((s: any) => s.name),
  });
}
