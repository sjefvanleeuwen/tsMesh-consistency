import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    testTimeout: 30000,
    hookTimeout: 20000,
    include: ['e2e/**/*.e2e.test.ts'],
  },
});
