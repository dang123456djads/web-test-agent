import type { Config } from 'jest';
import base from './jest.config';

// Browser e2e of the dashboard testData UI only (tests/e2e/testdata-ui-e2e.test.ts).
// The default config (jest.config.ts) ignores this file; run it with `npm run test:ui-e2e`,
// which builds the UI, runs this config and deletes dist/ afterwards.
const config: Config = {
  ...base,
  testMatch: ['**/tests/e2e/testdata-ui-e2e.test.ts'],
  testPathIgnorePatterns: ['/node_modules/'],
};

export default config;
