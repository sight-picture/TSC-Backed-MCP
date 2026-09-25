import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error -- plain .mjs script without a declaration file
import { VERSIONS, installFixtures, installMatrix, runNpm } from '../matrix/install.mjs';

// package.json `engines.node` is the single source of the supported range; it must stay a plain
// `>=<major>` so this check can compare majors without a semver dependency.
export function assertSupportedNode(nodeVersion: string, enginesNode: unknown): void {
  const floor = typeof enginesNode === 'string' ? /^>=\s*(\d+)$/.exec(enginesNode.trim()) : null;
  if (!floor) {
    throw new Error(`package.json engines.node must be a ">=<major>" range; got ${JSON.stringify(enginesNode)}`);
  }
  const major = Number(nodeVersion.split('.')[0]);
  if (!(major >= Number(floor[1]))) {
    throw new Error(
      `Unsupported Node ${nodeVersion}: this repo requires node ${enginesNode} (package.json engines). ` +
        'Switch Node versions before running the suite.',
    );
  }
}

// 0. Fail fast and clearly on an unsupported Node, before the build or installs obscure the cause.
// 1. The supervisor forks the COMPILED worker (dist/worker/entry.js), so the suite needs a fresh
//    build. This also exercises the TS 7 native `tsc` emit end to end, which `tsc --noEmit`
//    typechecking alone never does.
// 2. Every fixture workspace resolves its own typescript (5.9.3) from test/fixtures/node_modules.
// 3. The version matrix needs each tested TypeScript installed; the installers are idempotent.
export default function setup(): void {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assertSupportedNode(process.versions.node, pkg.engines?.node);
  runNpm(['run', 'build', '--silent']); // no shell: avoids the DEP0190 unescaped-args warning
  installFixtures();
  installMatrix();
  const purged = purgeStaleScratch();
  // Evidence for backlog row test-scratch-leak-trigger: a leak means a previous run skipped cleanup.
  if (purged.length > 0) console.warn(`[global-setup] purged ${purged.length} scratch dir(s) leaked by a previous run:\n  ${purged.join('\n  ')}`);
}

// 4. Scratch copies a PREVIOUS run leaked (its process died before afterEach, or cleanup failed)
//    are gone before this run starts. Otherwise one leak fails `versions.test.ts`'s no-stray-dirs
//    check on every later run, and stale trees sit beside the fixtures. The patterns are the
//    gitignored scratch shapes: `test/fixtures/.tmp-*`, and any dot-dir inside a matrix tree
//    (`matrixCopy` prefixes: `.tmp-`, `.rs-`). The full suite is not parallel-safe within one
//    checkout (AGENTS.md Validation runtime), so no concurrent run owns these.
export function purgeStaleScratch(root = new URL('../', import.meta.url)): string[] {
  const purged: string[] = [];
  const purge = (dir: string, match: (name: string) => boolean): void => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory() || !match(e.name)) continue;
      const p = join(dir, e.name);
      rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      purged.push(p);
    }
  };
  const test = fileURLToPath(root);
  purge(join(test, 'fixtures'), (n) => n.startsWith('.tmp-'));
  for (const v of VERSIONS as string[]) purge(join(test, 'matrix', `ts-${v}`), (n) => n.startsWith('.'));
  return purged;
}
