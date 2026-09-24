// `prepare` (runs on `npm install`): point git at the versioned hooks in .githooks/. Best-effort:
// outside a git checkout (e.g. an installed tarball) there is nothing to configure, and a failure
// here must never fail the install.
import { execFileSync } from 'node:child_process';

try {
  execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { stdio: 'ignore' });
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'ignore' });
} catch {
  // not a git checkout, or git is unavailable: nothing to install
}
