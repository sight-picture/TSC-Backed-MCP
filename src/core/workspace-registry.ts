import { normalizePath, parentDir, pathKey } from './paths.js';

export type WorkspaceId = string;
/** configPath: the root tsconfig.json file. rootDir: its containing directory (what FileWriter needs as root). */
export type WorkspaceEntry = { id: WorkspaceId; configPath: string; rootDir: string };

export class WorkspaceIdRequiredError extends Error {
  constructor() {
    super('workspaceId is required for mutating tools.');
    this.name = 'WorkspaceIdRequiredError';
  }
}

export class AmbiguousWorkspaceError extends Error {
  constructor(readonly candidates: WorkspaceId[]) {
    super(`${candidates.length} workspaces loaded; pass workspaceId. Candidates: ${candidates.join(', ')}`);
    this.name = 'AmbiguousWorkspaceError';
  }
}

export class WorkspaceRegistry {
  #byId = new Map<WorkspaceId, WorkspaceEntry>();
  #seq = 0;

  /** `configPath` is the workspace's root tsconfig.json (a FILE); `rootDir` is derived from it. */
  add(configPath: string): WorkspaceId {
    const key = pathKey(configPath);
    for (const e of this.#byId.values()) if (pathKey(e.configPath) === key) return e.id;
    const id = `ws_${++this.#seq}`;
    const normalized = normalizePath(configPath);
    // parentDir, not posix.dirname: a drive-root tsconfig must yield `C:/`, not `C:` (which
    // realpaths to the process cwd and would re-root containment off the workspace).
    this.#byId.set(id, { id, configPath: normalized, rootDir: parentDir(normalized) });
    return id;
  }

  remove(id: WorkspaceId): void {
    this.#byId.delete(id);
  }

  list(): WorkspaceEntry[] {
    return [...this.#byId.values()];
  }

  // Roslyn's rule, verbatim: mutating tools require an explicit id; reads may
  // omit it only when exactly one workspace is loaded.
  resolve(id: WorkspaceId | undefined, opts: { mutating: boolean }): WorkspaceEntry {
    if (id !== undefined) {
      const e = this.#byId.get(id);
      if (!e) throw new Error(`Unknown workspaceId: ${id}`);
      return e;
    }
    if (opts.mutating) throw new WorkspaceIdRequiredError();
    const all = this.list();
    if (all.length === 0) throw new Error('No workspace is loaded; call workspace_load first.');
    if (all.length > 1) throw new AmbiguousWorkspaceError(all.map((e) => e.id));
    return all[0]!;
  }
}
