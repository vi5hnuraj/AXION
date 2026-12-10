import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['core/src/**/*.test.ts', 'backend/src/**/*.test.ts', 'sdk/src/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
  },
});
