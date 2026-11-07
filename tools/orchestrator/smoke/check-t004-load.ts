// Acceptance check of task T-004-paths, part 2 (run from web-test-agent/):
//   npx ts-node -T ../tools/orchestrator/smoke/check-t004-load.ts
// Loads the three scenario files through the project's own ScenarioLoader (which resolves
// "{{DEMO_SITE}}") and checks every startUrl is this checkout's demo site, which exists.
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { ScenarioLoader } from '../../../web-test-agent/src/experiment/scenario-loader';
import { DEMO_SITE_URL } from '../../../web-test-agent/src/experiment/project-paths';

const files = ['experiments/mutations/mutation-suite.json', 'experiments/scenarios/login.json', 'experiments/scenarios/mutation.json'];
let bad = 0;
for (const f of files) {
  const suite = ScenarioLoader.loadFromPath(path.resolve(f));
  const urls = [...new Set(suite.map((s) => s.testCase.startUrl))];
  const ok = urls.length === 1 && urls[0] === DEMO_SITE_URL && fs.existsSync(fileURLToPath(urls[0]));
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${f}: ${suite.length} scenario(s), startUrl ${urls.join(', ')}`);
}
process.exit(bad ? 1 : 0);
