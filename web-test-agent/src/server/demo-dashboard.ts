import * as path from 'path';
import { PROJECT_ROOT } from '../experiment/project-paths';

// ============================================================
// Dashboard in demo mode – web-test-agent / src/server/demo-dashboard.ts
//   npm run dashboard:demo
// LLM calls are answered by a Claude Code session through demo-llm.ts (see
// docs/demo-claude-bridge.md). The DB, generated tests and generation
// records go to tmp/demo/ (git-ignored), never to data/ or experiments/.
// ============================================================

const root = path.join(PROJECT_ROOT, 'tmp', 'demo');
process.env['DEMO_LLM_BRIDGE_DIR'] = path.join(root, 'bridge');
process.env['DB_PATH'] = path.join(root, 'demo.db');
process.env['PRODUCT_GEN_OUT_ROOT'] = path.join(root, 'generated-product');

// Loaded after the variables above: some modules read them at import time
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('./app') as typeof import('./app');
const port = process.env['PORT'] ? parseInt(process.env['PORT'], 10) : 3001;
app.listen(port, () => {
  console.log(`DEMO dashboard API: http://localhost:${port} (LLM answers come from a Claude session, not Gemini)`);
  console.log(`bridge: ${process.env['DEMO_LLM_BRIDGE_DIR']}`);
});
