import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join } from 'node:path';
import { TsResolutionError } from '../compiler/resolve-typescript.js';
import { pathKey } from '../core/paths.js';

const VERIFIED_VERSION = '7.1.1-rc';
const workspaceRequire = createRequire(import.meta.url);

interface Manifest {
  name?: unknown;
  version?: unknown;
  optionalDependencies?: Record<string, unknown>;
}

export interface NativeTsProcess {
  child: ChildProcessWithoutNullStreams;
  version: string;
}

function resolvesLocally(manifest: string, specifier: string, from: string): boolean {
  const resolvedKey = pathKey(realpathSync(manifest));
  let directory = from;
  for (;;) {
    // Resolve the actual on-disk candidate so normal npm hoists and directory links work.
    try {
      const local = realpathSync(join(directory, 'node_modules', specifier));
      if (pathKey(local) === resolvedKey) return true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
    }
    const parent = dirname(directory);
    if (parent === directory) return false;
    directory = parent;
  }
}

function resolveManifest(name: string, from: string, chain: string[]): { path: string; data: Manifest } {
  const specifier = `${name}/package.json`;
  chain.push(`Node package lookup for ${specifier} from ${from}`);
  let path: string;
  try {
    path = workspaceRequire.resolve(specifier, { paths: [from] });
  } catch (error) {
    throw new TsResolutionError(`Cannot resolve ${specifier} from ${from}: ${String(error)}`, chain);
  }
  if (!resolvesLocally(path, specifier, from)) {
    throw new TsResolutionError(`Cannot resolve ${name} from local package lookup for ${from}`, chain);
  }
  const data = JSON.parse(readFileSync(path, 'utf8')) as Manifest | null;
  if (data?.name !== name) {
    throw new TsResolutionError(`Expected package ${name} at ${path}`, chain);
  }
  return { path, data };
}

export function resolveNativeTypeScript(tsconfigDir: string): { executable: string; version: string } {
  const chain: string[] = [];
  try {
    if (!isAbsolute(tsconfigDir)) {
      throw new TsResolutionError(`Expected an absolute tsconfig directory, got ${tsconfigDir}`, chain);
    }
    const ts = resolveManifest('typescript', tsconfigDir, chain);
    // The client verifies the initialization-time acquisition opt-out for this release.
    const version = ts.data.version;
    if (version !== VERIFIED_VERSION) {
      throw new TsResolutionError(
        `Workspace TypeScript version ${typeof version === 'string' ? version : '(missing)'} is unverified for LSP; expected ${VERIFIED_VERSION}`,
        chain,
      );
    }

    const platformName = `@typescript/typescript-${process.platform}-${process.arch}`;
    if (ts.data.optionalDependencies?.[platformName] !== version) {
      throw new TsResolutionError(`TypeScript ${version} must declare ${platformName} at the same version`, chain);
    }
    const platform = resolveManifest(platformName, dirname(ts.path), chain);
    if (platform.data.version !== version) {
      throw new TsResolutionError(`Expected ${platformName} version ${version} at ${platform.path}`, chain);
    }
    const executable = join(dirname(platform.path), 'lib', process.platform === 'win32' ? 'tsc.exe' : 'tsc');
    chain.push(executable);
    if (!statSync(executable).isFile()) {
      throw new TsResolutionError(`Native TypeScript executable is not a regular file: ${executable}`, chain);
    }
    return { executable, version };
  } catch (error) {
    if (error instanceof TsResolutionError) throw error;
    throw new TsResolutionError(`Cannot resolve native TypeScript from ${tsconfigDir}: ${String(error)}`, chain);
  }
}

export function spawnNativeTypeScript(tsconfigDir: string): NativeTsProcess {
  const { executable, version } = resolveNativeTypeScript(tsconfigDir);
  try {
    // The native compiler resolves bundled libraries relative to its own executable.
    const child = spawn(executable, ['--lsp', '--stdio'], {
      cwd: tsconfigDir,
      stdio: 'pipe',
      shell: false,
      windowsHide: true,
    });
    return { child, version };
  } catch (error) {
    throw new TsResolutionError(`Cannot start native TypeScript: ${String(error)}`, [executable]);
  }
}
