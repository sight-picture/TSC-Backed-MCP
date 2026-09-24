import type { ConfigNode } from './tsconfig-graph.js';
import { pathKey } from './paths.js';

export class NoOwnerError extends Error {
  constructor(file: string, readonly registered: string[]) {
    super(`No registered project owns ${file}. Registered: ${registered.join(', ')}`);
    this.name = 'NoOwnerError';
  }
}

/**
 * THE owner rule, for writers (rename) and diagnostics: a file is owned by a project that lists it as a CONFIG-DERIVED
 * root (files pulled in transitively as imports are deliberately not counted), and a file listed by
 * several projects (tsconfig.json + tsconfig.test.json) is owned by the FIRST of them in `projects`
 * order, which callers pass in workspace graph order. No tool takes a `project` to break the tie,
 * so a deterministic owner, never an error, is the only answer an agent can act on.
 * Keyed by `pathKey`, never the raw string. `rootsOf` reads a project's config-derived fileNames
 * (the worker passes its live ProjectHosts, whose node is swapped on refresh).
 * Read tools apply it first, then fall back to program MEMBERSHIP (a lib `.d.ts`, an import-only
 * file): see `resolveReader` in src/worker/context.ts.
 */
export function ownerMap<P>(projects: readonly P[], rootsOf: (p: P) => readonly string[]): Map<string, P> {
  const owners = new Map<string, P>();
  for (const p of projects) {
    for (const f of rootsOf(p)) {
      const k = pathKey(f);
      if (!owners.has(k)) owners.set(k, p);
    }
  }
  return owners;
}

export function resolveOwner(file: string, projects: ConfigNode[]): ConfigNode {
  const owner = ownerMap(projects, (p) => p.fileNames).get(pathKey(file));
  if (owner === undefined) throw new NoOwnerError(file, projects.map((p) => p.path));
  return owner;
}
