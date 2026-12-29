import { defineConfig } from 'vitest/config';

// npm run test:race. Kept apart from npm run test because each file starts a real Postgres server of its own.
export default defineConfig({ test: { include: ['tests/db/**/*.race.ts'], testTimeout: 60_000, hookTimeout: 120_000, maxWorkers: 2 } });
