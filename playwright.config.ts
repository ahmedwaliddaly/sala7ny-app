import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Two agents can run this at the same time from two folders: give each its own E2E_PORT.
const PORT = Number(process.env.E2E_PORT) || 5199;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  // --mode demo keeps the test off a real database even when .env.local has Supabase keys.
  // Never reuse a running server: it could be serving the other folder's code. A busy port fails instead.
  webServer: [
    { command: `npx vite --mode demo --port ${PORT} --strictPort`, port: PORT, reuseExistingServer: false },
    // dev:shared for shared.spec.ts, only on this laptop and with its own data, never the real .demo-data.
    { command: `npx vite --mode shared --port ${PORT + 100} --strictPort`, port: PORT + 100, reuseExistingServer: false,
      env: { SHARED_DEMO_DIR: join(tmpdir(), `sala7ny-e2e-${PORT}`) } },
  ],
});
