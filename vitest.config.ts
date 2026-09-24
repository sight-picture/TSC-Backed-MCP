import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
    // Setup hooks spawn TypeScript workers; keep them on the same budget as tests
    // instead of vitest's 10s hook default, which flakes under load.
    hookTimeout: 30_000,
    globalSetup: ['test/setup/global-build.ts'],
  },
});
