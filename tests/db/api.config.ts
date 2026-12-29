import { defineConfig } from 'vitest/config';

// npm run test:api. Kept apart from npm run test because it starts Postgres and PostgREST, which is a separate download (see api.ts).
export default defineConfig({ test: { include: ['tests/db/**/*.apitest.ts'], testTimeout: 60_000, hookTimeout: 120_000, fileParallelism: false } });
