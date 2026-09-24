import { readFileSync } from 'node:fs';
// @ts-expect-error -- plain .mjs script without a declaration file
import { installFixtures, installMatrix, runNpm } from '../matrix/install.mjs';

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
}
