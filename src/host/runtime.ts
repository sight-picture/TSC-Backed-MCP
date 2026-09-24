import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { PathEscapeError, assertWithinRoot, normalizePath } from '../core/paths.js';
import { WorkspaceRegistry, type WorkspaceEntry } from '../core/workspace-registry.js';
import type { EditPreview } from '../core/types.js';
import type { FailedProject } from '../core/results.js';
import {
  commitEdit,
  commitEditWithVerify,
  revertEditBySequence,
  revertLastEdit,
  stagePreview,
  type ApplyDeps,
  type ApplyResult,
  type VerifyResult,
} from './apply.js';
import { EditStore, type EditIo } from './edit-store.js';
import { Supervisor } from './supervisor.js';
import { loadUndoState } from './undo-store.js';

export type ApplyIo = EditIo & { isReadOnly(): boolean };

export class WorkspaceLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkspaceLoadError';
  }
}

/** A preview reaches files outside the workspace root: FileWriter would refuse the write, so no editId is issued. */
export class RenameOutsideRootError extends PathEscapeError {
  constructor(readonly outside: string[], root: string) {
    super(outside.join(', '), root);
    this.name = 'RenameOutsideRootError';
    this.message =
      `Refusing rename_preview: ${outside.length} affected file(s) lie outside the workspace root ${root} and ` +
      `rename_apply could never write them: ${outside.join(', ')}. Load a workspace whose root contains them.`;
  }
}

const CONFIG_NAME = /^(ts|js)config(\..+)?\.json$/i;
const CONFIG_KEYS = ['compilerOptions', 'files', 'include', 'references', 'extends'] as const;

/**
 * Turn a workspace_load `path` into the project config it names, or refuse it. A directory resolves
 * to its own tsconfig.json; a file must be a TS/JS project config — `tsconfig*.json`/`jsconfig*.json`
 * by name, or JSON(C) carrying at least one config key. Anything else (e.g. package.json) would load
 * as a default-options project over the whole directory, so it is refused rather than guessed at.
 */
function resolveConfigPath(path: string): string {
  if (!existsSync(path)) throw new WorkspaceLoadError(`No tsconfig file at ${path}`);
  if (statSync(path).isDirectory()) {
    const candidate = join(path, 'tsconfig.json');
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    throw new WorkspaceLoadError(
      `${path} is a directory and ${candidate} does not exist; pass the absolute path of the workspace's tsconfig.json`,
    );
  }
  if (!statSync(path).isFile()) throw new WorkspaceLoadError(`No tsconfig file at ${path}`);
  if (CONFIG_NAME.test(basename(path))) return path;
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonc(readFileSync(path, 'utf8')));
  } catch {
    parsed = undefined;
  }
  const isConfig =
    parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) && CONFIG_KEYS.some((k) => k in parsed);
  if (!isConfig) {
    throw new WorkspaceLoadError(
      `${path} is not a TypeScript/JavaScript project config: expected a tsconfig*.json/jsconfig*.json file, ` +
        `or a JSON file with at least one of ${CONFIG_KEYS.join(', ')}`,
    );
  }
  return path;
}

/** Drop `//` and block comments (outside strings) and trailing commas so tsconfig-style JSONC parses. */
function stripJsonc(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 1;
    } else {
      out += c;
    }
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

export type ProjectInfo = { path: string; fileCount: number };
export type WorkspaceSummary = { workspaceId: string; configPath: string; rootDir: string; running: boolean };

// Everything the tool layer needs, in one place: the workspace table, the worker supervisor and
// one EditStore + write-io per workspace (amendments A3/A4). Tool handlers are thin calls into
// this class, so the whole surface is testable without an MCP transport.
export class Runtime {
  readonly registry = new WorkspaceRegistry();
  readonly supervisor: Supervisor;
  #stores = new Map<string, EditStore>();
  #ios = new Map<string, ApplyIo>();

  constructor(private readonly ioFactory: (rootDir: string) => ApplyIo, supervisor: Supervisor = new Supervisor()) {
    this.supervisor = supervisor;
  }

  async load(path: string): Promise<WorkspaceSummary & { version: string; projects: ProjectInfo[]; failed?: FailedProject[] }> {
    if (typeof path !== 'string' || !isAbsolute(path)) {
      throw new WorkspaceLoadError(`workspace_load needs an ABSOLUTE path to a tsconfig.json; got ${JSON.stringify(path)}`);
    }
    path = resolveConfigPath(path);
    const existed = this.registry.list().length;
    const id = this.registry.add(path);
    const entry = this.registry.resolve(id, { mutating: false });
    const isNew = this.registry.list().length > existed;
    let version: string;
    try {
      // A registered workspace whose worker died is respawned by a repeat load with the same path.
      if (this.supervisor.has(id)) {
        // A repeat load is the caller saying "the graph may have changed" (new references, new
        // projects): drop the worker's project table so it is rebuilt from disk. Staged edits and
        // undo history live host-side and are untouched.
        version = ((await this.supervisor.request(id, { kind: 'info' })) as { version: string }).version;
        await this.supervisor.request(id, { kind: 'reload' });
      } else {
        version = (await this.supervisor.spawn(id, entry.configPath)).version;
      }
    } catch (e) {
      if (isNew) this.registry.remove(id); // never leave a workspace that cannot answer registered
      throw e;
    }
    if (!this.#stores.has(id)) {
      // Restore prior undo state keyed by configPath, not `id`: `ws_N` is an in-process counter
      // reassigned from 0 on every restart (workspace-registry.ts) and would not identify the same
      // workspace across processes.
      const restored = loadUndoState(entry.configPath);
      this.#stores.set(id, new EditStore(id, restored?.records, restored?.seq));
    }
    if (!this.#ios.has(id)) this.#ios.set(id, this.ioFactory(entry.rootDir));
    // `failed`: a sibling project whose tsconfig cannot be read is skipped, not fatal; the caller
    // learns about it here rather than from the first fan-out.
    let listed: { projects: ProjectInfo[]; failed?: FailedProject[] };
    try {
      listed = await this.supervisor.request<{ projects: ProjectInfo[]; failed?: FailedProject[] }>(id, { kind: 'projects' });
    } catch (e) {
      // Unlike the spawn/reload failure above (no worker to kill), the worker DID spawn here: a
      // brand-new workspace whose first project listing throws (e.g. a broken tsconfig reference)
      // must not leave a live worker running with nothing registered to reach it. A re-load of an
      // EXISTING workspace (isNew === false) is left running untouched, mirroring the asymmetry above.
      if (isNew) this.#teardown(id);
      throw e;
    }
    return { ...this.#summary(entry), version, projects: listed.projects, ...(listed.failed ? { failed: listed.failed } : {}) };
  }

  list(): WorkspaceSummary[] {
    return this.registry.list().map((e) => this.#summary(e));
  }

  async status(
    workspaceId?: string,
  ): Promise<
    WorkspaceSummary & {
      pendingRequests?: number;
      version?: string;
      resolvedFrom?: string;
      projects?: ProjectInfo[];
      failed?: FailedProject[];
    }
  > {
    const entry = this.registry.resolve(workspaceId, { mutating: false });
    const base = this.#summary(entry);
    if (!base.running) return base;
    const info = await this.supervisor.request<{ version: string; resolvedFrom: string }>(entry.id, { kind: 'info' });
    const listed = await this.supervisor.request<{ projects: ProjectInfo[]; failed?: FailedProject[] }>(entry.id, { kind: 'projects' });
    return {
      ...base,
      pendingRequests: this.supervisor.pendingCount(entry.id),
      version: info.version,
      resolvedFrom: info.resolvedFrom,
      projects: listed.projects,
      ...(listed.failed ? { failed: listed.failed } : {}),
    };
  }

  close(workspaceId: string): { closed: string } {
    const entry = this.registry.resolve(workspaceId, { mutating: true });
    this.#teardown(entry.id);
    return { closed: entry.id };
  }

  /** A read-only compiler question. workspaceId may be omitted when exactly one workspace is loaded. */
  async read<T>(kind: string, args: { workspaceId?: string } & Record<string, unknown>): Promise<T> {
    const { workspaceId, ...rest } = args;
    const entry = this.registry.resolve(workspaceId, { mutating: false });
    this.#requireRunning(entry);
    // `kind` LAST: no argument (e.g. one named `kind`) can replace the request kind
    const result = await this.supervisor.request<Record<string, unknown>>(entry.id, { ...rest, kind });
    return this.#flagExternal(result, rest.file, entry.rootDir) as T;
  }

  /**
   * A read-only compiler question by AGENT-facing arguments: `file` may be workspace-relative
   * (resolved against the workspace root). Returns the worker's raw answer plus what the tool layer
   * needs to shape it. `read` (raw pass-through) stays for internal callers and tests.
   */
  async query<T>(
    kind: string,
    args: { workspaceId?: string; file?: string } & Record<string, unknown>,
  ): Promise<{ result: T; rootDir: string; file?: string }> {
    const { workspaceId, ...rest } = args;
    const entry = this.registry.resolve(workspaceId, { mutating: false });
    this.#requireRunning(entry);
    const abs = (p: string): string => normalizePath(isAbsolute(p) ? p : resolve(entry.rootDir, p));
    const file = typeof rest.file === 'string' ? abs(rest.file) : undefined;
    const files = Array.isArray(rest.files) ? (rest.files as unknown[]).map((f) => abs(String(f))) : undefined;
    const project = typeof rest.project === 'string' ? abs(rest.project) : undefined;
    const result = await this.supervisor.request<T>(entry.id, {
      ...rest,
      ...(file !== undefined ? { file } : {}),
      ...(files !== undefined ? { files } : {}),
      ...(project !== undefined ? { project } : {}),
      kind, // LAST: no argument (e.g. one named `kind`) can replace the request kind
    });
    return { result, rootDir: entry.rootDir, ...(file !== undefined ? { file } : {}) };
  }

  // Reads, unlike writes, are ANSWERED for files outside the workspace root (a legitimate
  // monorepo-leaf sibling-include shape, e.g. a leaf tsconfig `include: ["src", "../shared"]`) but
  // flagged, so a caller can tell the difference: `queriedFileExternal` for the file the caller
  // asked about, and per-item `external` for any `items[].file` the worker returned (hits that may
  // resolve into a sibling project outside root). Only the raw `read` path (tests) uses this now:
  // every agent-facing read tool goes through `query` and flags externals in tools/shape.ts.
  // Same containment rule as writes (assertWithinRoot/PathEscapeError); only the miss action
  // differs (flag here, refuse for writes).
  #flagExternal(result: Record<string, unknown>, queriedFile: unknown, rootDir: string): Record<string, unknown> {
    const isExternal = (f: string): boolean => this.#isOutsideRoot(f, rootDir);
    const out: Record<string, unknown> = { ...result };
    if (typeof queriedFile === 'string') out.queriedFileExternal = isExternal(queriedFile);
    if (Array.isArray(out.items)) {
      out.items = (out.items as Record<string, unknown>[]).map((item) =>
        typeof item.file === 'string' ? { ...item, external: isExternal(item.file) } : item,
      );
    }
    return out;
  }

  async renamePreview(args: {
    workspaceId?: string;
    file: string;
    newName: string;
    position?: number;
    line?: number;
    text?: string;
    occurrence?: number;
  }): Promise<EditPreview> {
    const { workspaceId, ...rest } = args;
    const entry = this.registry.resolve(workspaceId, { mutating: false });
    this.#requireRunning(entry);
    // `file` may be workspace-relative (agent input); the worker only ever sees absolute paths.
    const file = normalizePath(isAbsolute(rest.file) ? rest.file : resolve(entry.rootDir, rest.file));
    try {
      const preview = await this.supervisor.request<EditPreview>(entry.id, { ...rest, file, kind: 'renamePreview' });
      // An editId that apply can never honour is worse than an error now: check BEFORE staging anything.
      const outside = preview.affectedFiles.filter((f) => this.#isOutsideRoot(f, entry.rootDir));
      if (outside.length > 0) throw new RenameOutsideRootError(outside, entry.rootDir);
      return stagePreview(this.#deps(entry), preview);
    } finally {
      // Staging may evict the oldest staged preview, and a refused preview is never staged: either
      // way the worker's pins must drop to what the store still holds.
      await this.#syncPins(entry.id);
    }
  }

  async renameApply(args: { workspaceId?: string; editId: string }): Promise<ApplyResult> {
    const deps = this.#mutating(args.workspaceId);
    try {
      return await commitEdit(deps, args.editId);
    } finally {
      await this.#syncPins(deps.workspaceId); // every commit outcome consumes the editId
    }
  }

  async renameApplyWithVerify(args: { workspaceId?: string; editId: string }): Promise<VerifyResult> {
    const deps = this.#mutating(args.workspaceId);
    try {
      return await commitEditWithVerify(deps, args.editId);
    } finally {
      await this.#syncPins(deps.workspaceId);
    }
  }

  async revertLast(args: { workspaceId?: string }): Promise<ApplyResult> {
    return revertLastEdit(this.#mutating(args.workspaceId));
  }

  async revertBySequence(args: { workspaceId?: string; sequence: number }): Promise<ApplyResult> {
    return revertEditBySequence(this.#mutating(args.workspaceId), args.sequence);
  }

  dispose(): void {
    this.supervisor.killAll();
  }

  // Mutating tools require an EXPLICIT workspaceId (registry rule): an apply must never land in
  // "whichever workspace happens to be the only one loaded".
  #mutating(workspaceId: string | undefined): ApplyDeps {
    const entry = this.registry.resolve(workspaceId, { mutating: true });
    this.#requireRunning(entry);
    return this.#deps(entry);
  }

  #deps(entry: WorkspaceEntry): ApplyDeps {
    return {
      workspaceId: entry.id,
      supervisor: this.supervisor,
      store: this.#stores.get(entry.id)!,
      io: this.#ios.get(entry.id)!,
      configPath: entry.configPath,
    };
  }

  /**
   * Tell the worker which editIds are still staged, so it unpins the projects of every other
   * preview (LRU eviction, worker/context.ts enforceCap). The host's EditStore is the only
   * authority on editId liveness. A failed send is deliberately not surfaced (the same stance as
   * apply.ts `invalidate`): the stale pins only keep projects materialized longer (over-pinning,
   * never under-pinning), the next sync corrects them, and a dead worker has no pins to drop.
   */
  async #syncPins(id: string): Promise<void> {
    const store = this.#stores.get(id);
    if (store === undefined || !this.supervisor.has(id)) return;
    try {
      await this.supervisor.request(id, { kind: 'retainEdits', editIds: store.liveEditIds() });
    } catch {
      /* over-pinning only; see above */
    }
  }

  /** Kill the worker and drop every host-side trace of workspace `id` (registry, EditStore, write-io). */
  #teardown(id: string): void {
    this.supervisor.kill(id);
    this.registry.remove(id);
    this.#stores.delete(id);
    this.#ios.delete(id);
  }

  /** The shared containment rule: true when `file` escapes `root` (PathEscapeError); any other error propagates. */
  #isOutsideRoot(file: string, root: string): boolean {
    try {
      assertWithinRoot(file, root);
      return false;
    } catch (e) {
      if (e instanceof PathEscapeError) return true;
      throw e;
    }
  }

  #requireRunning(entry: WorkspaceEntry): void {
    if (!this.supervisor.has(entry.id)) {
      throw new Error(
        `The worker for ${entry.id} is not running (it may have crashed). Call workspace_load again with ${entry.configPath}.`,
      );
    }
  }

  #summary(e: WorkspaceEntry): WorkspaceSummary {
    return { workspaceId: e.id, configPath: e.configPath, rootDir: e.rootDir, running: this.supervisor.has(e.id) };
  }
}
