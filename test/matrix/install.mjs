// Installs each tested TypeScript into its own fixture tree so decision 3 (the workspace's OWN
// compiler) is exercised against real compilers rather than asserted. Idempotent: a tree that
// already has its typescript is left alone, so it is cheap to call from the vitest global setup.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERSIONS = ['5.6.3', '5.9.3', '6.0.3'];
export const FIXTURES_TYPESCRIPT = '5.9.3';
const here = dirname(fileURLToPath(import.meta.url));

// npm's own entry script, found next to the running node (Windows keeps it beside node.exe, unix under ../lib).
function npmCli() {
  const bin = dirname(process.execPath);
  const candidates = [
    join(bin, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(bin, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    ...(process.env.npm_execpath && /npm-cli\.c?js$/.test(process.env.npm_execpath) ? [process.env.npm_execpath] : []),
  ];
  return candidates.find((c) => existsSync(c));
}

/**
 * Run npm directly through npm-cli.js when available. The shell fallback supports
 * Windows installs where only npm.cmd is on PATH.
 * @param {readonly string[]} args
 * @param {import('node:child_process').ExecFileSyncOptions} [options]
 * @returns {string | Buffer | null} Captured stdout follows the encoding option.
 * Inherited stdout returns null.
 */
export function runNpm(args, options = {}) {
  const cli = npmCli();
  if (cli) return execFileSync(process.execPath, [cli, ...args], { stdio: 'inherit', ...options });
  return execFileSync('npm', args, { stdio: 'inherit', shell: true, ...options });
}

function installedVersion(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'node_modules', 'typescript', 'package.json'), 'utf8')).version;
  } catch {
    return undefined;
  }
}

// test/fixtures/node_modules gives every fixture workspace its OWN typescript (the repo root only has
// the TS 7 build compiler, which the version ceiling refuses). Nothing else installs it, so a fresh
// clone would otherwise fail deep inside worker spawn with a confusing "cannot resolve typescript".
export function installFixtures() {
  const dir = join(here, '..', 'fixtures');
  if (installedVersion(dir) === FIXTURES_TYPESCRIPT) return;
  try {
    runNpm(['ci', '--no-audit', '--no-fund'], { cwd: dir });
  } catch (cause) {
    throw new Error(
      `test/fixtures needs typescript@${FIXTURES_TYPESCRIPT} in test/fixtures/node_modules and "npm ci" failed ` +
        `(${cause instanceof Error ? cause.message : String(cause)}). Run "npm ci" in ${dir} (network needed once).`,
    );
  }
  if (installedVersion(dir) !== FIXTURES_TYPESCRIPT) {
    throw new Error(`npm ci in ${dir} did not produce typescript@${FIXTURES_TYPESCRIPT}; got ${installedVersion(dir) ?? 'nothing'}`);
  }
}

export function installMatrix() {
  for (const v of VERSIONS) {
    const dir = join(here, `ts-${v}`);
    if (installedVersion(dir) !== v) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: `m${v.replace(/\./g, '')}`, private: true }, null, 2));
      runNpm(['i', `typescript@${v}`, '--save-exact', '--no-audit', '--no-fund'], { cwd: dir });
      if (installedVersion(dir) !== v) throw new Error(`typescript@${v} did not install into ${dir}`);
    }
    // Fresh copy of the flat fixture each run (tests may leave scratch dirs beside it, never inside).
    cpSync(join(here, '..', 'fixtures', 'flat'), dir, { recursive: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  installFixtures();
  installMatrix();
  console.log('matrix ready');
}
