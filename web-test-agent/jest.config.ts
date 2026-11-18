import type { Config } from 'jest';

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: [
    '**/tests/**/*.test.ts',
  ],
  // The browser e2e of the dashboard testData UI needs web/node_modules, a UI build and Chromium:
  // it is NOT part of `npm test`; run it with `npm run test:ui-e2e` (builds the UI, runs it, deletes dist/).
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/tests/e2e/testdata-ui-e2e.test.ts'],
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: {
          // Allow tests to import from src
          rootDir: '.',
          paths: {},
        },
      },
    ],
  },
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.d.ts',
  ],
  // Each test file gets its own temporary SQLite database (never data/agent.db)
  setupFilesAfterEnv: ['<rootDir>/tests/setup/isolated-db.ts'],
  testTimeout: 60000,  // 60s for Playwright smoke test
  verbose: true,
};

export default config;
