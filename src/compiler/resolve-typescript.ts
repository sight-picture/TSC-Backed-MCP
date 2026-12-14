import { createRequire } from 'node:module';
import { TS_API_MEMBERS } from './ts-api.js';
import type { TsModule } from './ts-types.js';

export { TS_API_MEMBERS };
export const MIN_TS_VERSION = '5.6.0';
// Exclusive. Verified against the installed typescript@7.0.2: it exports two
// keys total plus `./unstable/*` subpaths — createLanguageService,
// createProgram, sys, readConfigFile and ScriptSnapshot are all undefined.
// TS 7 is the native Go port with a wholly different API, not an incremental
// revision, so a target workspace on 7.x must be refused at load rather than
// pass range/floor checks and fail deep inside an unrelated tool.
export const MAX_TS_VERSION = '7.0.0';

export class TsResolutionError extends Error {
  constructor(
    message: string,
    readonly chain: string[],
  ) {
    super(message);
    this.name = 'TsResolutionError';
  }
}

// The workspace's typescript resolved, but its version is outside the supported range. A
// separate `name` (hence a separate error code) from the other resolution failures: nothing
// about the install is broken, so the caller has to fall back rather than repair and retry.
export class TsUnsupportedVersionError extends TsResolutionError {
  constructor(message: string, chain: string[]) {
    super(message, chain);
    this.name = 'TsUnsupportedVersionError';
  }
}

interface ParsedVersion {
  parts: number[];
  prerelease: boolean;
}

function parseVersion(v: string): ParsedVersion {
  const [core, ...rest] = v.split('-');
  const parts = (core ?? '').split('.').map((seg) => {
    const n = parseInt(seg, 10);
    return Number.isNaN(n) ? 0 : n;
  });
  return { parts, prerelease: rest.length > 0 };
}

// Compares release cores numerically (leading-digit parse per segment, so a
// dotted prerelease tag like the patch of "5.6.0-beta" never feeds a bare
// `Number()` — that yields NaN, and `NaN < 0` is false, so a below-floor
// prerelease would otherwise slip through). Equal cores then fall back to
// semver precedence: a prerelease sorts below a release of the same core
// (1.0.0-beta < 1.0.0).
function cmpSemver(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let i = 0; i < 3; i++) {
    const d = (pa.parts[i] ?? 0) - (pb.parts[i] ?? 0);
    if (d !== 0) return d;
  }
  if (pa.prerelease && !pb.prerelease) return -1;
  if (!pa.prerelease && pb.prerelease) return 1;
  return 0;
}

// A minimal ts.LanguageServiceHost reporting zero files — enough for
// ts.createLanguageService to return a usable instance for member probing,
// without touching any real project state. Covers every non-optional member
// of LanguageServiceHost (incl. its ModuleResolutionHost/MinimalResolutionCacheHost
// parents): getCompilationSettings, getScriptFileNames, getScriptVersion,
// getScriptSnapshot, getCurrentDirectory, getDefaultLibFileName, readFile,
// fileExists.
function createStubHost() {
  return {
    getCompilationSettings: () => ({}),
    getScriptFileNames: () => [] as string[],
    getScriptVersion: () => '0',
    getScriptSnapshot: () => undefined,
    getCurrentDirectory: () => process.cwd(),
    getDefaultLibFileName: () => 'lib.d.ts',
    readFile: () => undefined,
    fileExists: () => false,
  };
}

export function resolveTypeScript(
  tsconfigDir: string,
  opts: { typescriptPath?: string } = {},
): { ts: TsModule; version: string; resolvedFrom: string } {
  const require = createRequire(import.meta.url);
  const chain: string[] = [];
  let resolvedFrom: string;

  if (opts.typescriptPath) {
    // Test-harness only; never a production fallback. Production callers
    // never pass this — resolution failures are always thrown, not silently
    // routed to the server's own TypeScript.
    resolvedFrom = opts.typescriptPath;
  } else {
    try {
      chain.push(`require.resolve('typescript', { paths: ['${tsconfigDir}'] })`);
      resolvedFrom = require.resolve('typescript', { paths: [tsconfigDir] });
    } catch {
      throw new TsResolutionError(
        `Cannot resolve 'typescript' from ${tsconfigDir}. Run npm install in that project.`,
        chain,
      );
    }
  }

  const mod = require(resolvedFrom) as {
    version?: string;
    __ls?: Record<string, unknown>;
    createLanguageService?: (host: ReturnType<typeof createStubHost>) => unknown;
  };
  const version = mod.version ?? '0.0.0';

  // 1. Range, checked first so a version change is attributable immediately —
  // before the API surface is touched at all, which matters because a 7.x
  // package doesn't just lack a member here or there, it lacks the shape
  // entirely.
  if (cmpSemver(version, MIN_TS_VERSION) < 0 || cmpSemver(version, MAX_TS_VERSION) >= 0) {
    throw new TsUnsupportedVersionError(
      `typescript supported range is >=${MIN_TS_VERSION} <${MAX_TS_VERSION}; found ${version} (resolved from ${resolvedFrom}). ` +
        'Semantic tools cannot analyse this project; use `tsc --noEmit` and text search instead. ' +
        'Retrying workspace_load will not help while this TypeScript version is installed.',
      chain,
    );
  }

  // Test-harness shape only (see fakeTsPath in test/resolve-typescript.test.ts):
  // a `__ls` object stands in for a constructed LanguageService instance, so
  // the manifest check is exercisable without a full createLanguageService
  // round-trip. Never present on a real `typescript` package.
  const ls = mod.__ls;
  if (ls) {
    const missing = TS_API_MEMBERS.filter((m) => typeof ls[m] !== 'function');
    if (missing.length > 0) {
      throw new TsResolutionError(
        `typescript ${version} is missing required members: ${missing.join(', ')}`,
        chain,
      );
    }
    return { ts: mod as unknown as TsModule, version, resolvedFrom };
  }

  // 2. Factory presence. The classic API exposes LanguageService members on
  // *instances*, not on the module, but the factory producing one must exist
  // first — this is the check that actually catches a TS-7-shaped module
  // that happens to carry an in-range version string.
  const createLanguageService = mod.createLanguageService;
  if (typeof createLanguageService !== 'function') {
    throw new TsResolutionError(
      `typescript ${version} does not export createLanguageService (resolved from ${resolvedFrom}); supported range is >=${MIN_TS_VERSION} <${MAX_TS_VERSION}.`,
      chain,
    );
  }

  // 3. Validate the port EAGERLY, against a constructed LanguageService
  // INSTANCE (a minimal stub host reporting zero files is sufficient) — not
  // merely the factory's presence. Real TypeScript always exposes
  // createLanguageService, so a factory-presence check validates nothing:
  // it would report a clean `missing: []` for every genuine package
  // regardless of which LanguageService members that release actually
  // carries. Checked lazily instead of eagerly, a removed member surfaces as
  // an obscure failure inside an unrelated tool several calls later.
  const service = createLanguageService(createStubHost()) as Record<string, unknown>;
  const missing = TS_API_MEMBERS.filter((m) => typeof service[m] !== 'function');
  if (missing.length > 0) {
    throw new TsResolutionError(
      `typescript ${version} is missing required members: ${missing.join(', ')}`,
      chain,
    );
  }

  return { ts: mod as unknown as TsModule, version, resolvedFrom };
}
