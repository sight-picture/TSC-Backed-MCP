import { execFileSync } from 'node:child_process';

// The supervisor forks the COMPILED worker (dist/worker/entry.js), so the suite
// needs a fresh build. This also exercises the TS 7 native `tsc` emit end to end,
// which `tsc --noEmit` typechecking alone never does.
export default function setup(): void {
  execFileSync('npm', ['run', 'build', '--silent'], { stdio: 'inherit', shell: true });
}
