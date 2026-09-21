import { createRequire } from 'node:module';
import { TS_API_MEMBERS } from './ts-api.js';

export { TS_API_MEMBERS };
export const MIN_TS_VERSION = '5.6.0';

export class TsResolutionError extends Error {
  constructor(
    message: string,
    readonly chain: string[],
  ) {
    super(message);
    this.name = 'TsResolutionError';
  }
}

function cmpSemver(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function resolveTypeScript(
  tsconfigDir: string,
  opts: { typescriptPath?: string } = {},
): { ts: unknown; version: string; resolvedFrom: string } {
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

  const mod = require(resolvedFrom) as { version?: string; __ls?: Record<string, unknown> };
  const version = mod.version ?? '0.0.0';

  if (cmpSemver(version, MIN_TS_VERSION) < 0) {
    throw new TsResolutionError(
      `typescript version floor is ${MIN_TS_VERSION}; found ${version} (resolved from ${resolvedFrom}).`,
      chain,
    );
  }

  // Validate the port EAGERLY. Checked lazily, a removed member surfaces as an
  // obscure failure inside an unrelated tool several calls later.
  const probe = (mod.__ls ?? mod) as Record<string, unknown>;
  const missing = TS_API_MEMBERS.filter(
    (m) => typeof probe[m] !== 'function' && !hasLanguageServiceMember(mod, m),
  );
  if (missing.length > 0) {
    throw new TsResolutionError(
      `typescript ${version} is missing required members: ${missing.join(', ')}`,
      chain,
    );
  }

  return { ts: mod, version, resolvedFrom };
}

// Real `typescript` exposes LanguageService members on instances, not on the
// module. Treat presence of the factory as satisfying those names.
function hasLanguageServiceMember(mod: unknown, member: string): boolean {
  const m = mod as { createLanguageService?: unknown; __ls?: Record<string, unknown> };
  if (m.__ls) return typeof m.__ls[member] === 'function';
  return typeof m.createLanguageService === 'function';
}
