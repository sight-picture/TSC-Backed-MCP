// @ts-expect-error -- plain .mjs script without a declaration file
import { installFixtures, installMatrix, runNpm } from '../matrix/install.mjs';

// 1. The supervisor forks the COMPILED worker (dist/worker/entry.js), so the suite needs a fresh
//    build. This also exercises the TS 7 native `tsc` emit end to end, which `tsc --noEmit`
//    typechecking alone never does.
// 2. Every fixture workspace resolves its own typescript (5.9.3) from test/fixtures/node_modules.
// 3. The version matrix needs each tested TypeScript installed; the installers are idempotent.
export default function setup(): void {
  runNpm(['run', 'build', '--silent']); // no shell: avoids the DEP0190 unescaped-args warning
  installFixtures();
  installMatrix();
}
