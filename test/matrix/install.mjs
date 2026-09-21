// Installs each tested TypeScript into its own fixture tree so decision 3 (the workspace's OWN
// compiler) is exercised against real compilers rather than asserted. Idempotent: a tree that
// already has its typescript is left alone, so it is cheap to call from the vitest global setup.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERSIONS = ['5.6.3', '5.9.3', '6.0.3'];
const here = dirname(fileURLToPath(import.meta.url));

function installedVersion(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'node_modules', 'typescript', 'package.json'), 'utf8')).version;
  } catch {
    return undefined;
  }
}

export function installMatrix() {
  for (const v of VERSIONS) {
    const dir = join(here, `ts-${v}`);
    if (installedVersion(dir) !== v) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: `m${v.replace(/\./g, '')}`, private: true }, null, 2));
      execFileSync('npm', ['i', `typescript@${v}`, '--save-exact', '--no-audit', '--no-fund'], {
        cwd: dir,
        stdio: 'inherit',
        shell: true,
      });
      if (installedVersion(dir) !== v) throw new Error(`typescript@${v} did not install into ${dir}`);
    }
    // Fresh copy of the flat fixture each run (tests may leave scratch dirs beside it, never inside).
    cpSync(join(here, '..', 'fixtures', 'flat'), dir, { recursive: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  installMatrix();
  console.log('matrix ready');
}
