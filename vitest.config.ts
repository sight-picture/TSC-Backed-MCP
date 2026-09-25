import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // test/smoke/ reads live sibling repos under C:/Code-Repo/: its own lane (vitest.smoke.config.ts,
    // `npm run test:smoke`), so the default suite stays hermetic and load-bounded.
    exclude: [...configDefaults.exclude, 'test/smoke/**'],
    testTimeout: 30_000,
    // Setup hooks spawn TypeScript workers; keep them on the same budget as tests
    // instead of vitest's 10s hook default, which flakes under load.
    hookTimeout: 30_000,
    globalSetup: ['test/setup/global-build.ts'],
    // Enables the worker's test-only `boom`/`crash` request kinds (src/worker/handlers.ts);
    // forked workers inherit it from the test process.
    env: { TS_MCP_DEBUG_KINDS: '1' },
  },
});
