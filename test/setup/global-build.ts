import { execFileSync } from 'node:child_process';
// @ts-expect-error -- plain .mjs script without a declaration file
import { installMatrix } from '../matrix/install.mjs';

// 1. The supervisor forks the COMPILED worker (dist/worker/entry.js), so the suite needs a fresh
//    build. This also exercises the TS 7 native `tsc` emit end to end, which `tsc --noEmit`
//    typechecking alone never does.
// 2. The version matrix needs each tested TypeScript installed; the installer is idempotent.
export default function setup(): void {
  execFileSync('npm', ['run', 'build', '--silent'], { stdio: 'inherit', shell: true });
  installMatrix();
}
