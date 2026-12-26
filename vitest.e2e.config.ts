import { defineConfig } from 'vitest/config';

/** Browser tests: build the app, serve it, and drive it in a real Chromium. See "Testing" in README.md. */
export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.e2e.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
