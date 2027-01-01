import { existsSync, statSync } from 'node:fs';
import { cancellationFor } from './request-cancellation.js';
import { withReadHandle } from '../core/read-handle.js';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { PathEscapeError, assertWithinRoot, normalizePath } from '../core/paths.js';
import { WorkspaceRegistry, type WorkspaceEntry } from '../core/workspace-registry.js';
import type { FixCandidate, ImportCandidate, FormatPreferences, RefactorCandidate, RenameSuggestion } from '../compiler/edits.js';
import type { EditPreview } from '../core/types.js';
import type { FailedProject } from '../core/results.js';
import { echo, InvalidArgumentError, WorkerNotRunningError } from '../core/request-errors.js';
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
import { EditStore, type EditIo, type EditOperation, type StagedEditPreview } from './edit-store.js';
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
  if (!existsSync(path)) throw new WorkspaceLoadError(`No tsconfig file at ${echo(path)}`);
  if (statSync(path).isDirectory()) {
    const candidate = join(path, 'tsconfig.json');
    if (!existsSync(candidate)) {
      throw new WorkspaceLoadError(
        `${echo(path)} is a directory and ${echo(candidate)} does not exist; pass the absolute path of the workspace's tsconfig.json`,
      );
    }
    path = candidate;
  }
  if (!statSync(path).isFile()) throw new WorkspaceLoadError(`${echo(path)} is not a regular file`);
  if (CONFIG_NAME.test(basename(path))) return path;
  let text: string;
  try {
    // The stat checks above only pick which path to open; the regular-file decision and the read both
    // use the one open handle, so a path swapped after those checks cannot change what is parsed.
    text = withReadHandle(path, (stat, read) => {
      if (!stat.isFile()) throw new WorkspaceLoadError(`${echo(path)} is not a regular file`);
      return read().toString('utf8');
    });
  } catch (error) {
    if (error instanceof WorkspaceLoadError) throw error;
    const reason =
      error instanceof Error
        ? 'code' in error && typeof error.code === 'string' ? error.code : error.message
        : String(error);
    throw new WorkspaceLoadError(`Cannot read config ${echo(path)}: ${echo(reason)}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonc(text));
  } catch {
    parsed = undefined;
  }
  const isConfig =
    parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) && CONFIG_KEYS.some((k) => k in parsed);
  if (!isConfig) {
    throw new WorkspaceLoadError(
      `${echo(path)} is not a TypeScript/JavaScript project config: expected a tsconfig*.json/jsconfig*.json file, ` +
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

export type CodeFixArgs = {
  workspaceId?: string; file: string; line: number; character: number; code: number; text?: string;
  actionId?: string; fixName?: string; cap?: number;
};
export type FixAllArgs = CodeFixArgs & { fixName: string; actionId: string };
export type AddImportArgs = Omit<CodeFixArgs, 'fixName'>;
type FixDiscovery<T = FixCandidate> = { fixes: T[]; total: number; omitted: number; truncated: boolean };

export type RefactorOperation = 'refactor' | 'extract_method' | 'extract_variable';
type Point = { line: number; character: number };
export type FormatOperation = 'format_document' | 'format_range';
export type FormatArgs = FormatPreferences & { workspaceId?: string; file: string; range?: { start: Point; end: Point } };
export type RefactorArgs = {
  workspaceId?: string; file: string; line?: number; text?: string; occurrence?: number;
  range?: { start: Point; end: Point }; actionId?: string; cap?: number;
};
type RefactorDiscovery = { actions: RefactorCandidate[]; total: number; omitted: number; truncated: boolean };
type RefactorResult = (EditPreview & { renameLocation?: RenameSuggestion }) | RefactorDiscovery;

type WorkspaceEdits = {
  store: EditStore;
  issuedThrough: number;
  pendingSequences: Set<number>;
  syncSequence: number;
};

// Everything the tool layer needs, in one place: the workspace table, the worker supervisor and
// one EditStore + write-io per workspace (amendments A3/A4). Tool handlers are thin calls into
// this class, so the whole surface is testable without an MCP transport.
export class Runtime {
  readonly registry = new WorkspaceRegistry();
  readonly supervisor: Supervisor;
  #stores = new Map<string, WorkspaceEdits>();
  #ios = new Map<string, ApplyIo>();

  constructor(private readonly ioFactory: (rootDir: string) => ApplyIo, supervisor: Supervisor = new Supervisor()) {
    this.supervisor = supervisor;
  }

  async load(path: string): Promise<WorkspaceSummary & { version: string; projects: ProjectInfo[]; failed?: FailedProject[] }> {
    if (typeof path !== 'string' || !isAbsolute(path)) {
      throw new WorkspaceLoadError(
        `workspace_load needs an ABSOLUTE path to a tsconfig.json; got ${JSON.stringify(typeof path === 'string' ? echo(path) : path)}`,
      );
    }
    path = resolveConfigPath(path);
    const existed = this.registry.list().length;
    const id = this.registry.add(path);
    const entry = this.registry.resolve(id, { mutating: false });
    const isNew = this.registry.list().length > existed;
    try {
      // spawn registers the worker before init resolves. A concurrent preview can issue
      // its sequence then, so install the edit state and write I/O before spawning.
      if (!this.#stores.has(id)) {
        // Restore by configPath because workspace IDs are reassigned on every restart.
        const restored = loadUndoState(entry.configPath);
        this.#stores.set(id, {
          store: new EditStore(id, restored?.records, restored?.seq),
          issuedThrough: 0,
          pendingSequences: new Set(),
          syncSequence: 0,
        });
      }
      if (!this.#ios.has(id)) this.#ios.set(id, this.ioFactory(entry.rootDir));

      let version: string;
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
      // Report skipped siblings on load, before the first fan-out.
      const listed = await this.supervisor.request<{ projects: ProjectInfo[]; failed?: FailedProject[] }>(id, { kind: 'projects' });
      return { ...this.#summary(entry), version, projects: listed.projects, ...(listed.failed ? { failed: listed.failed } : {}) };
    } catch (e) {
      // Only a first load owns the registration and host state. Preserve them on reload failure.
      if (isNew) this.#teardown(id);
      throw e;
    }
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

  /**
   * A read-only compiler question by AGENT-facing arguments: `file` may be workspace-relative
   * (resolved against the workspace root). workspaceId may be omitted when exactly one workspace is
   * loaded. Returns the worker's raw answer plus what the tool layer needs to shape it (outside-root
   * flagging happens there, in tools/shape.ts).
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
    const entryPoints = Array.isArray(rest.entryPoints) ? rest.entryPoints.map((f) => abs(String(f))) : undefined;
    const project = typeof rest.project === 'string' ? abs(rest.project) : undefined;
    const result = await this.supervisor.request<T>(entry.id, {
      ...rest,
      ...(file !== undefined ? { file } : {}),
      ...(files !== undefined ? { files } : {}),
      ...(entryPoints !== undefined ? { entryPoints } : {}),
      ...(project !== undefined ? { project } : {}),
      kind, // LAST: no argument (e.g. one named `kind`) can replace the request kind
    });
    return { result, rootDir: entry.rootDir, ...(file !== undefined ? { file } : {}) };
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
    return this.#preview('rename', args);
  }

  async organizeImportsPreview(args: { workspaceId?: string; file: string }): Promise<EditPreview> {
    return this.#preview('organize_imports', args);
  }

  async removeUnusedImportsPreview(args: { workspaceId?: string; file: string }): Promise<EditPreview> {
    return this.#preview('remove_unused_imports', args);
  }

  async fixAllPreview(args: FixAllArgs): Promise<EditPreview> {
    return this.#preview('fix_all', args);
  }

  async codeFixPreview(args: CodeFixArgs): Promise<EditPreview | FixDiscovery> {
    return this.#preview('code_fix', args);
  }

  async addImportPreview(args: AddImportArgs): Promise<EditPreview | FixDiscovery<ImportCandidate>> {
    return this.#preview('add_import', args);
  }

  async formatPreview(operation: FormatOperation, args: FormatArgs): Promise<EditPreview> {
    return this.#preview(operation, args);
  }

  async refactorPreview(operation: RefactorOperation, args: RefactorArgs): Promise<RefactorResult> {
    return this.#preview(operation, args);
  }

  #preview(operation: RefactorOperation, args: RefactorArgs): Promise<RefactorResult>;
  #preview(operation: 'add_import', args: AddImportArgs): Promise<EditPreview | FixDiscovery<ImportCandidate>>;
  #preview(operation: 'code_fix', args: CodeFixArgs): Promise<EditPreview | FixDiscovery>;
  #preview(operation: Exclude<EditOperation, 'code_fix' | 'add_import' | RefactorOperation>, args: { workspaceId?: string; file: string }): Promise<EditPreview>;
  async #preview(operation: EditOperation, args: { workspaceId?: string; file: string }): Promise<RefactorResult | FixDiscovery> {
    const { workspaceId, ...rest } = args;
    const entry = this.registry.resolve(workspaceId, { mutating: false });
    this.#requireRunning(entry);
    // `file` may be workspace-relative (agent input); the worker only ever sees absolute paths.
    const file = normalizePath(isAbsolute(rest.file) ? rest.file : resolve(entry.rootDir, rest.file));
    if (operation !== 'rename') assertWithinRoot(file, entry.rootDir);
    const kinds = {
      format_document: 'formatDocumentPreview', format_range: 'formatRangePreview',
      refactor: 'refactorPreview', extract_method: 'extractMethodPreview', extract_variable: 'extractVariablePreview',
      add_import: 'addImportPreview', code_fix: 'codeFixPreview', fix_all: 'fixAllPreview', rename: 'renamePreview', organize_imports: 'organizeImportsPreview', remove_unused_imports: 'removeUnusedImportsPreview',
    } as const;
    const edits = this.#stores.get(entry.id)!;
    const previewSequence = ++edits.issuedThrough;
    edits.pendingSequences.add(previewSequence);
    try {
      const preview = await this.supervisor.request<RefactorResult | FixDiscovery>(entry.id, {
        ...rest, file, kind: kinds[operation], previewSequence,
      });
      // Close can discard the store during dispatch. Recheck the original ID even for implicit routing.
      cancellationFor(kinds[operation])?.throwIfAborted();
      this.registry.resolve(entry.id, { mutating: false });
      if ('actions' in preview) {
        if (operation !== 'refactor' && operation !== 'extract_method' && operation !== 'extract_variable') {
          throw new InvalidArgumentError('Unexpected refactor discovery response');
        }
        return preview;
      }
      if ('fixes' in preview) {
        if (operation !== 'code_fix' && operation !== 'add_import') throw new InvalidArgumentError('Unexpected code fix discovery response');
        return preview;
      }
      // An editId that apply can never honour is worse than an error now: check BEFORE staging anything.
      const outside = preview.affectedFiles.filter((f) => this.#isOutsideRoot(f, entry.rootDir));
      if (outside.length > 0) {
        if (operation === 'rename') throw new RenameOutsideRootError(outside, entry.rootDir);
        throw new PathEscapeError(outside.join(', '), entry.rootDir);
      }
      const staged: StagedEditPreview = { ...preview, operation };
      stagePreview(this.#deps(entry), staged);
      return preview;
    } finally {
      // Staging or refusal and removal from pending are synchronous. A snapshot can see
      // this preview pending or see the final staging decision, never a gap between them.
      edits.pendingSequences.delete(previewSequence);
      await this.#syncPins(entry.id);
    }
  }

  async renameApply(args: { workspaceId?: string; editId: string }): Promise<ApplyResult> {
    return this.#pairedApply(args, 'rename');
  }

  async organizeImportsApply(args: { workspaceId?: string; editId: string }): Promise<ApplyResult> {
    return this.#pairedApply(args, 'organize_imports');
  }

  async removeUnusedImportsApply(args: { workspaceId?: string; editId: string }): Promise<ApplyResult> {
    return this.#pairedApply(args, 'remove_unused_imports');
  }

  async addImportApply(args: { workspaceId?: string; editId: string }): Promise<ApplyResult> {
    return this.#pairedApply(args, 'add_import');
  }

  async formatApply(operation: FormatOperation, args: { workspaceId: string; editId: string }): Promise<ApplyResult> {
    return this.#pairedApply(args, operation);
  }

  async refactorApply(operation: RefactorOperation, args: { workspaceId: string; editId: string }): Promise<ApplyResult> {
    return this.#pairedApply(args, operation);
  }

  async fixAllApply(args: { workspaceId: string; editId: string }): Promise<ApplyResult> {
    return this.#pairedApply(args, 'fix_all');
  }

  async codeFixApply(args: { workspaceId?: string; editId: string }): Promise<ApplyResult> {
    return this.#pairedApply(args, 'code_fix');
  }

  async #pairedApply(args: { workspaceId?: string; editId: string }, operation: EditOperation): Promise<ApplyResult> {
    const deps = this.#mutating(args.workspaceId);
    try {
      deps.store.requireOperation(args.editId, operation);
      return await commitEdit(deps, args.editId);
    } finally {
      await this.#syncPins(deps.workspaceId); // Read-only refusal leaves the edit staged.
    }
  }

  /** Generic verification of every staged operation, preserving the internal caller name. */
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
      store: this.#stores.get(entry.id)!.store,
      io: this.#ios.get(entry.id)!,
      configPath: entry.configPath,
    };
  }

  /**
   * Capture one complete snapshot before yielding. A pin can precede its reply, so staged IDs
   * alone cannot distinguish an outstanding preview from a retired one. A failed send can delay
   * release until the next successful snapshot. A dead worker has no pins to drop.
   */
  async #syncPins(id: string): Promise<void> {
    const edits = this.#stores.get(id);
    if (edits === undefined || !this.supervisor.has(id)) return;
    try {
      await this.supervisor.request(id, {
        kind: 'retainEdits',
        editIds: edits.store.liveEditIds(),
        issuedThrough: edits.issuedThrough,
        pendingSequences: [...edits.pendingSequences],
        syncSequence: ++edits.syncSequence,
      });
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
      throw new WorkerNotRunningError(
        `The worker for ${entry.id} is not running (it may have crashed). Call workspace_load again with ${entry.configPath}.`,
      );
    }
  }

  #summary(e: WorkspaceEntry): WorkspaceSummary {
    return { workspaceId: e.id, configPath: e.configPath, rootDir: e.rootDir, running: this.supervisor.has(e.id) };
  }
}
