import { configDefaults, defineConfig } from 'vitest/config';
import base from './vitest.config.js';

// The smoke lane (`npm run test:smoke`): test/smoke/ only, against the real repos under C:/Code-Repo/.
// Same build/setup as the default suite; its own per-test budgets live in the smoke files. Spread,
// not mergeConfig: mergeConfig concatenates arrays, which would keep the default lane's smoke exclude.
export default defineConfig({
  test: { ...base.test, include: ['test/smoke/**/*.test.ts'], exclude: configDefaults.exclude },
});
