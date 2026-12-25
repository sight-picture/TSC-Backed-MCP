import { availableParallelism } from 'node:os';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // test/smoke/ reads live sibling repos under D:/: its own lane (vitest.smoke.config.ts,
    // `npm run test:smoke`), so the default suite stays hermetic and load-bounded.
    exclude: [...configDefaults.exclude, 'test/smoke/**'],
    testTimeout: 30_000,
    // Setup hooks spawn TypeScript workers; keep them on the same budget as tests
    // instead of vitest's 10s hook default, which flakes under load.
    hookTimeout: 30_000,
    // Each fork also spawns TypeScript worker processes, and the shared Windows host runs up to 4 suites
    // at once, so one run takes at most a quarter of its 24 threads. Smaller machines keep cores - 1.
    maxWorkers: Math.max(1, Math.min(availableParallelism() - 1, 6)),
    globalSetup: ['test/setup/global-build.ts'],
    // Enables the worker's test-only `boom`/`crash` request kinds (src/worker/handlers.ts);
    // forked workers inherit it from the test process.
    env: { TS_MCP_DEBUG_KINDS: '1' },
  },
});
