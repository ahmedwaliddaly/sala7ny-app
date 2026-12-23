import { defineConfig, devices } from '@playwright/test';

const PORT = 5199;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  // --mode demo keeps the test off a real database even when .env.local has Supabase keys.
  webServer: { command: `npx vite --mode demo --port ${PORT} --strictPort`, port: PORT, reuseExistingServer: false },
});
