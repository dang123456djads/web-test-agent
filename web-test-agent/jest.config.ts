import type { Config } from 'jest';

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: [
    '**/tests/**/*.test.ts',
  ],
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
