import { defineConfig, devices } from '@playwright/test';

// npm run test:live: the real app in live mode, in a real browser, against Postgres and PostgREST on this laptop. See tests/live/setup.ts.
export default defineConfig({
  testDir: 'tests/live',
  outputDir: 'test-results/live',
  globalSetup: './tests/live/setup.ts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 4,
  use: { ...devices['Desktop Chrome'], trace: 'retain-on-failure' },
});
