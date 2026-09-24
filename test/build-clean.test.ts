import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The global setup builds dist/ via `npm run build`, whose `prebuild` empties dist/ first. So every
// emitted file must trace back to a source under src/: an orphan (output of a deleted or renamed
// source, like the stale dist/host/rogue.js the 2026-09-24 surface audit found) means the clean
// step is gone.
const relFiles = (dir: string): string[] =>
  readdirSync(fileURLToPath(new URL(dir, import.meta.url)), { recursive: true })
    .map((f) => String(f).replace(/\\/g, '/'))
    .filter((f) => /\.(ts|js|map)$/.test(f));

describe('build: dist/ is clean', () => {
  it('every emitted file has a source under src/', () => {
    const sources = new Set(relFiles('../src/').map((f) => f.replace(/\.ts$/, '')));
    const emitted = relFiles('../dist/');
    expect(emitted.length).toBeGreaterThan(0);
    const orphans = emitted.filter((f) => !sources.has(f.replace(/(\.d\.ts\.map|\.js\.map|\.d\.ts|\.js)$/, '')));
    expect(orphans).toEqual([]);
  });
});
