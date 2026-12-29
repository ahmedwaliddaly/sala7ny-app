import { defineConfig } from 'vitest/config';

// The rules run on Cairo time. Testing from another timezone catches anything that uses the device's clock instead.
process.env.TZ = 'America/Los_Angeles';

export default defineConfig({ test: { include: ['tests/unit/**/*.test.ts', 'tests/db/**/*.test.ts'] } });
