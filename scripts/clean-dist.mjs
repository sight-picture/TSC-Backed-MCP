// `prebuild`: empty dist/ so every build is clean. `tsc` only adds and overwrites, so a deleted or
// renamed source file otherwise leaves its compiled output behind in dist/ indefinitely.
import { rmSync } from 'node:fs';

rmSync(new URL('../dist/', import.meta.url), { recursive: true, force: true });
