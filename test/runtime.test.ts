import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { at } from './helpers/at.js';
import { gate } from './helpers/gate.js';
import { Runtime, WorkspaceLoadError } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import type { EditPreview } from '../src/core/types.js';
import { UnknownWorkspaceError, WorkspaceIdRequiredError } from '../src/core/workspace-registry.js';
import { EditStore, MAX_STAGED_PREVIEWS, PreconditionDriftError, UnknownEditIdError } from '../src/host/edit-store.js';
import { echo } from '../src/core/request-errors.js';
import { createRefusedWorkspace, REFUSED_TS_VERSION } from './helpers/refused-workspace.js';

vi.mock('node:fs', { spy: true });

function observePins() {
  const dispatch = rt.supervisor.request.bind(rt.supervisor);
  const counts: number[] = [];
  const request = vi.spyOn(rt.supervisor, 'request').mockImplementation(async (id, req) => {
    if (req.kind !== 'retainEdits') return dispatch(id, req);
    const result = await dispatch<{ pinned: number }>(id, req);
    counts.push(result.pinned);
    return result;
  });
  return { counts, request, dispatch };
}

let root: string;
let rt: Runtime;
let tsconfig: string;
const idx = () => join(root, 'src/index.ts');
const pos = (needle: string) => readFileSync(idx(), 'utf8').indexOf(needle);

beforeEach(({ onTestFinished }) => {
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-rt-'));
  cpSync(resolve('test/fixtures/flat'), root, { recursive: true });
  tsconfig = join(root, 'tsconfig.json');
  rt = new Runtime(createApplyIo);
  delete process.env.TS_MCP_READONLY;
  // Applies persist undo records outside the workspace, even when a later pin sync fails.
  const stateDir = mkdtempSync(join(tmpdir(), 'tsc-mcp-undo-rt-'));
  onTestFinished(() => rmSync(stateDir, { recursive: true, force: true }));
  process.env.TS_MCP_STATE_DIR = stateDir;
});
afterEach(() => {
  rt.dispose();
  rmSync(root, { recursive: true, force: true });
  delete process.env.TS_MCP_READONLY;
  delete process.env.TS_MCP_STATE_DIR;
});

describe('Runtime workspace lifecycle', () => {
  it('loads a workspace and reports its compiler and projects', async () => {
    const r = await rt.load(tsconfig);
    expect(r.workspaceId).toBe('ws_1');
    expect(r.version).toMatch(/^5\.9\./);
    expect(r.running).toBe(true);
    expect(r.projects).toHaveLength(1);
    expect(r.projects[0]!.fileCount).toBeGreaterThan(0);
    expect(r.rootDir.replace(/\\/g, '/')).toBe(root.replace(/\\/g, '/'));
  });

  it('stages and pins a preview started before the first load resolves', async () => {
    const { counts } = observePins();
    const load = rt.load(tsconfig);
    const preview = rt.renamePreview({ file: idx(), position: pos('greet'), newName: 'salute' });
    const [workspace, edit] = await Promise.all([load, preview]);
    expect(edit.workspaceId).toBe(workspace.workspaceId);
    expect(counts).toEqual([1]);
  });

  it('removes the first registration if write I/O setup fails', async () => {
    rt = new Runtime(() => { throw new Error('write I/O unavailable'); });
    await expect(rt.load(tsconfig)).rejects.toThrow('write I/O unavailable');
    expect(rt.list()).toEqual([]);
    expect(rt.supervisor.has('ws_1')).toBe(false);
  });

  it('loading the same path again reuses the workspace (no second worker)', async () => {
    const a = await rt.load(tsconfig);
    const b = await rt.load(tsconfig);
    expect(b.workspaceId).toBe(a.workspaceId);
    expect(rt.list()).toHaveLength(1);
    if (process.platform === 'win32') {
      // another spelling of the same file (drive-letter case, backslashes) is the same workspace
      const c = await rt.load(tsconfig.replace(/^([A-Za-z]):/, (_m, d: string) => d.toLowerCase() + ':').replace(/\//g, '\\'));
      expect(c.workspaceId).toBe(a.workspaceId);
      expect(rt.list()).toHaveLength(1);
    }
  });

  it.each([
    ['relative config', 'relative/tsconfig.json'],
    ['bare config', 'tsconfig.json'],
    ['empty path', ''],
    ['100000-character path', 'x'.repeat(100000)],
    ['escaped path', 'relative/"quoted"\\path\n'.repeat(8)],
  ] as const)('rejects a non-absolute path with bounded text: %s', async (_label, p) => {
    const spawn = vi.spyOn(rt.supervisor, 'spawn');
    try {
      const err = await rt.load(p).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(WorkspaceLoadError);
      const message = (err as Error).message;
      expect(Buffer.byteLength(message, 'utf8')).toBeLessThan(1024);
      expect(message).toBe(`workspace_load needs an ABSOLUTE path to a tsconfig.json; got ${JSON.stringify(echo(p))}`);
      if (p.length > 80) expect(message).toContain(`… (${p.length} chars)`);
      expect(rt.list()).toEqual([]);
      expect(spawn).not.toHaveBeenCalled();
    } finally {
      spawn.mockRestore();
    }
  });

  it.each(['missing', 'directory', 'non-file', 'invalid config', 'short missing'] as const)(
    'bounds absolute path diagnostics: %s', async (kind) => {
      const path = resolve('/', kind === 'short missing' ? 'nope.json' : `${'x'.repeat(100)}-custom.json`);
      const candidate = join(path, 'tsconfig.json');
      const actual = await vi.importActual<typeof import('node:fs')>('node:fs');
      const stat = actual.statSync(tsconfig);
      const isDirectory = vi.spyOn(stat, 'isDirectory').mockReturnValue(kind === 'directory');
      const isFile = vi.spyOn(stat, 'isFile').mockReturnValue(kind !== 'non-file');
      const exists = vi.spyOn(fs, 'existsSync').mockImplementation((p) => {
        if (p === path) return kind !== 'missing' && kind !== 'short missing';
        if (p === candidate) return false;
        return actual.existsSync(p);
      });
      const metadata = vi.spyOn(fs, 'statSync').mockImplementation((...args) =>
        args[0] === path ? stat : actual.statSync(...args),
      );
      // The config is read through an opened handle: hand back a real handle for a stand-in file and
      // serve `{}` for reads of exactly that handle.
      let standIn: number | undefined;
      const open = vi.spyOn(fs, 'openSync').mockImplementation((...args) =>
        args[0] === path ? (standIn = actual.openSync(tsconfig, 'r')) : actual.openSync(...args),
      );
      const read = vi.spyOn(fs, 'readFileSync').mockImplementation((...args) =>
        standIn !== undefined && args[0] === standIn ? Buffer.from('{}') : actual.readFileSync(...args),
      );
      const spawn = vi.spyOn(rt.supervisor, 'spawn');
      try {
        const err = await rt.load(path).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(WorkspaceLoadError);
        const message = (err as Error).message;
        expect(Buffer.byteLength(message, 'utf8')).toBeLessThan(1024);
        const expected = {
          missing: `No tsconfig file at ${echo(path)}`,
          directory: `${echo(path)} is a directory and ${echo(candidate)} does not exist; pass the absolute path of the workspace's tsconfig.json`,
          'non-file': `${echo(path)} is not a regular file`,
          'invalid config': `${echo(path)} is not a TypeScript/JavaScript project config: expected a tsconfig*.json/jsconfig*.json file, ` +
            'or a JSON file with at least one of compilerOptions, files, include, references, extends',
          'short missing': `No tsconfig file at ${path}`,
        };
        expect(message).toBe(expected[kind]);
        expect(rt.list()).toEqual([]);
        expect(spawn).not.toHaveBeenCalled();
      } finally {
        spawn.mockRestore();
        read.mockRestore();
        open.mockRestore();
        metadata.mockRestore();
        exists.mockRestore();
        isFile.mockRestore();
        isDirectory.mockRestore();
      }
    },
  );

  it('rejects a missing file', async () => {
    await expect(rt.load(join(root, 'nope.json'))).rejects.toThrowError(/No tsconfig file/);
    expect(rt.list()).toEqual([]);
  });

  it('a directory resolves to its own tsconfig.json (same workspace as the file path)', async () => {
    const a = await rt.load(root);
    expect(a.configPath.replace(/\\/g, '/')).toBe(tsconfig.replace(/\\/g, '/'));
    const b = await rt.load(tsconfig);
    expect(b.workspaceId).toBe(a.workspaceId);
    expect(rt.list()).toHaveLength(1);
  });

  it.each([
    ['missing', 'does not exist'],
    ['directory', 'is not a regular file'],
  ])('a directory with a %s tsconfig.json fails naming the candidate and reason', async (kind, reason) => {
    const dir = join(root, 'src');
    const candidate = join(dir, 'tsconfig.json');
    if (kind === 'directory') mkdirSync(candidate);
    const spawn = vi.spyOn(rt.supervisor, 'spawn');
    try {
      const err = await rt.load(dir).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(WorkspaceLoadError);
      expect((err as Error).message).toContain(echo(candidate));
      if (kind === 'missing') {
        expect((err as Error).message).toContain(echo(dir));
        expect((err as Error).message).toContain("pass the absolute path of the workspace's tsconfig.json");
      }
      expect((err as Error).message).toContain(reason);
      expect(rt.list()).toEqual([]);
      expect(spawn).not.toHaveBeenCalled();
    } finally {
      spawn.mockRestore();
    }
  });

  it('reads a custom config through the handle it validated, never re-resolving the path (CodeQL js/file-system-race)', async () => {
    const custom = join(root, 'build-config.json');
    writeFileSync(custom, JSON.stringify({ extends: './tsconfig.json' }));
    const readByPath = vi.spyOn(fs, 'readFileSync');
    const spawn = vi.spyOn(rt.supervisor, 'spawn');
    try {
      await rt.load(custom).catch(() => undefined);
      expect(readByPath).not.toHaveBeenCalledWith(custom, expect.anything());
      expect(readByPath).toHaveBeenCalledWith(expect.any(Number));
    } finally {
      spawn.mockRestore();
      readByPath.mockRestore();
    }
  });

  it('rejects a direct non-file input naming its path and kind', async () => {
    const stat = fs.statSync(tsconfig);
    const isFile = vi.spyOn(stat, 'isFile').mockReturnValue(false);
    const { statSync } = await vi.importActual<typeof import('node:fs')>('node:fs');
    const metadata = vi.spyOn(fs, 'statSync').mockImplementation((...args) =>
      args[0] === tsconfig ? stat : statSync(...args),
    );
    const spawn = vi.spyOn(rt.supervisor, 'spawn');
    try {
      const err = await rt.load(tsconfig).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(WorkspaceLoadError);
      expect((err as Error).message).toContain(echo(tsconfig));
      expect((err as Error).message).toContain('is not a regular file');
      expect(rt.list()).toEqual([]);
      expect(spawn).not.toHaveBeenCalled();
    } finally {
      spawn.mockRestore();
      metadata.mockRestore();
      isFile.mockRestore();
    }
  });

  it.each([
    ['OS code', Object.assign(new Error('permission denied'), { code: 'EACCES' }), 'EACCES'],
    ['long OS code', Object.assign(new Error('read failed'), { code: 'EIO'.repeat(100) }), 'EIO'.repeat(100)],
    ['message fallback', new Error('device read failed '.repeat(100)), 'device read failed '.repeat(100)],
    ['non-Error fallback', 'read failure '.repeat(100), 'read failure '.repeat(100)],
  ])('reports a custom config read failure using bounded %s', async (_label, failure, reason) => {
    const custom = join(root, 'build-config.json');
    writeFileSync(custom, JSON.stringify({ extends: './tsconfig.json' }));
    const { openSync: actualOpen } = await vi.importActual<typeof import('node:fs')>('node:fs');
    const read = vi.spyOn(fs, 'openSync').mockImplementation((...args) => {
      if (args[0] === custom) throw failure;
      return actualOpen(...args);
    });
    const spawn = vi.spyOn(rt.supervisor, 'spawn');
    try {
      const err = await rt.load(custom).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(WorkspaceLoadError);
      expect((err as Error).name).toBe('WorkspaceLoadError');
      expect((err as Error).message).toBe(`Cannot read config ${echo(custom)}: ${echo(reason)}`);
      expect((err as Error).message).not.toContain('not a TypeScript/JavaScript project config');
      if (echo(reason) !== reason) {
        expect((err as Error).message).toContain(`… (${reason.length} chars)`);
        expect((err as Error).message).not.toContain(reason);
      }
      if (echo(custom) !== custom) expect((err as Error).message).not.toContain(custom);
      expect(rt.list()).toEqual([]);
      expect(spawn).not.toHaveBeenCalled();
    } finally {
      spawn.mockRestore();
      read.mockRestore();
    }
  });

  it('refuses a file that is not a TS/JS project config (e.g. package.json)', async () => {
    const pkg = join(root, 'package.json');
    writeFileSync(pkg, JSON.stringify({ name: 'x', version: '1.0.0' }));
    const err = await rt.load(pkg).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WorkspaceLoadError);
    expect((err as Error).message).toContain(echo(pkg));
    expect((err as Error).message).toMatch(/not a TypeScript\/JavaScript project config.*compilerOptions/);
    const txt = join(root, 'notes.txt');
    writeFileSync(txt, 'not json at all');
    await expect(rt.load(txt)).rejects.toThrowError(/not a TypeScript\/JavaScript project config/);
    expect(rt.list()).toEqual([]);
  });

  it('accepts a differently-named config by name (tsconfig.*.json) and by content (JSONC with config keys)', async () => {
    const named = join(root, 'tsconfig.app.json');
    cpSync(tsconfig, named);
    const byName = await rt.load(named);
    expect(byName.projects.length).toBeGreaterThan(0);
    const custom = join(root, 'build-config.json');
    writeFileSync(custom, `// comment\n{\n  /* block */ "extends": "./tsconfig.json",\n  "include": ["src/**/*.ts",],\n}\n`);
    const byContent = await rt.load(custom);
    expect(byContent.projects.length).toBeGreaterThan(0);
    expect(rt.list()).toHaveLength(2);
  });

  it('a workspace whose TypeScript is refused is NOT left registered', async ({ onTestFinished }) => {
    const refused = createRefusedWorkspace();
    onTestFinished(() => rmSync(refused.root, { recursive: true, force: true }));
    const load = rt.load(refused.tsconfigPath);
    await expect(load).rejects.toThrowError(/supported range/);
    await expect(load).rejects.toThrowError(`; found ${REFUSED_TS_VERSION} (`);
    expect(rt.list()).toEqual([]);
    expect(rt.supervisor.has('ws_1')).toBe(false);
  });

  it('a crashed worker is visible in the listing and a repeat load respawns it under the SAME id', async () => {
    const { workspaceId } = await rt.load(tsconfig);
    await rt.supervisor.request(workspaceId, { kind: 'crash' }).catch(() => undefined);
    expect(rt.list()).toEqual([expect.objectContaining({ workspaceId, running: false })]);
    const dead = await rt.query('documentSymbols', { workspaceId, file: idx() }).catch((e: unknown) => e);
    expect(dead).toMatchObject({ name: 'WorkerNotRunningError', message: expect.stringMatching(/not running.*workspace_load/s) });
    const again = await rt.load(tsconfig);
    expect(again.workspaceId).toBe(workspaceId);
    expect(again.running).toBe(true);
    const syms = (await rt.query<{ symbols: { name: string }[] }>('documentSymbols', { workspaceId, file: idx() })).result;
    expect(syms.symbols.map((s) => s.name)).toContain('greet');
  });

  it('status reports the resolved compiler location and projects; close unloads and discards', async () => {
    const { workspaceId } = await rt.load(tsconfig);
    const st = await rt.status(workspaceId);
    expect(st.resolvedFrom?.replace(/\\/g, '/')).toContain('/test/fixtures/node_modules/typescript/');
    expect(st.projects).toHaveLength(1);
    expect(rt.close(workspaceId)).toEqual({ closed: workspaceId });
    expect(rt.list()).toEqual([]);
    expect(() => rt.registry.resolve(workspaceId, { mutating: false })).toThrowError(/Unknown workspaceId/);
  });

  it('workspace_status doubles as the health check: liveness, queue depth, compiler, projects', async () => {
    const { workspaceId } = await rt.load(tsconfig);
    const s = await rt.status(workspaceId);
    expect(s).toMatchObject({ workspaceId, running: true, pendingRequests: 0 });
    expect(s.version).toMatch(/^5\.9\./);
    expect(s.projects).toHaveLength(1);
    expect(s).not.toHaveProperty('failed');
  });

  it('a crashed worker is visible in status without a worker round trip', async () => {
    const { workspaceId } = await rt.load(tsconfig);
    rt.supervisor.kill(workspaceId);
    const s = await rt.status(workspaceId);
    expect(s.running).toBe(false);
    expect(s).not.toHaveProperty('pendingRequests');
    expect(s).not.toHaveProperty('version');
  });

  it('close discards staged previews but NOT the undo history: re-loading the same tsconfig restores it', async () => {
    // Pins the workspace_close description (tools/workspace.ts): close deletes the in-memory
    // EditStore (runtime.ts close()), yet every apply/revert already persisted the undo stack to
    // the scratchpad keyed by configPath (host/apply.ts), so the next load of that same tsconfig
    // restores it — under a NEW ws_N, because WorkspaceRegistry.add never reuses ids.
    const stateDir = mkdtempSync(join(tmpdir(), 'tsc-mcp-undo-close-'));
    process.env.TS_MCP_STATE_DIR = stateDir;
    try {
      const { workspaceId } = await rt.load(tsconfig);
      const original = readFileSync(idx());
      const staged = await rt.renamePreview({ workspaceId, file: idx(), position: pos('greet'), newName: 'staged' });
      const p = await rt.renamePreview({ workspaceId, file: idx(), position: pos('greet'), newName: 'salute' });
      expect((await rt.renameApply({ workspaceId, editId: p.editId })).sequence).toBe(1);
      expect(readFileSync(idx(), 'utf8')).toContain('salute');

      rt.close(workspaceId);
      const after = await rt.load(tsconfig);
      expect(after.workspaceId).not.toBe(workspaceId);

      // the staged, un-applied preview did NOT survive the close
      await expect(rt.renameApply({ workspaceId: after.workspaceId, editId: staged.editId })).rejects.toThrowError(/unknown editId/);

      // the applied edit's undo record DID: it is still revertible, and the counter was not reissued
      expect((await rt.revertLast({ workspaceId: after.workspaceId })).sequence).toBe(1);
      expect(readFileSync(idx()).equals(original)).toBe(true);
      const p2 = await rt.renamePreview({ workspaceId: after.workspaceId, file: idx(), position: pos('greet'), newName: 'salute' });
      expect((await rt.renameApply({ workspaceId: after.workspaceId, editId: p2.editId })).sequence).toBe(2);
    } finally {
      rmSync(stateDir, { recursive: true, force: true });
    }
  });

  it('a new workspace whose first projects listing throws leaves nothing registered and no worker running', async () => {
    // Solution-style root: `tsconfig.json` itself contributes no files, so a broken worker.spawn()
    // (which only resolves the TS version) succeeds; the broken reference graph only surfaces on
    // the later, lazy `projects` request (buildProjects), reproducing the bug's exact ordering.
    const solutionRoot = mkdtempSync(join(resolve('test/fixtures'), '.tmp-rt-'));
    cpSync(resolve('test/fixtures/solution'), solutionRoot, { recursive: true });
    const rootConfig = join(solutionRoot, 'tsconfig.json');
    writeFileSync(rootConfig, JSON.stringify({ files: [], references: [{ path: './tsconfig.missing.json' }] }));
    try {
      await expect(rt.load(rootConfig)).rejects.toThrow();
      expect(rt.list()).toEqual([]);
      expect(rt.supervisor.has('ws_1')).toBe(false);
    } finally {
      rmSync(solutionRoot, { recursive: true, force: true });
    }
  });

  it('a repeat load on an already-registered workspace whose projects request fails does NOT remove or kill it', async () => {
    const solutionRoot = mkdtempSync(join(resolve('test/fixtures'), '.tmp-rt-'));
    cpSync(resolve('test/fixtures/solution'), solutionRoot, { recursive: true });
    const rootConfig = join(solutionRoot, 'tsconfig.json');
    try {
      const { workspaceId } = await rt.load(rootConfig);
      // Break the reference graph AFTER the first successful load, then reload: `reload` discards
      // the worker's cached project table (rebuilt lazily), so the next `projects` request throws.
      writeFileSync(rootConfig, JSON.stringify({ files: [], references: [{ path: './tsconfig.missing.json' }] }));
      await expect(rt.load(rootConfig)).rejects.toThrow();
      expect(rt.list()).toEqual([expect.objectContaining({ workspaceId, running: true })]);
      expect(rt.supervisor.has(workspaceId)).toBe(true);
    } finally {
      rmSync(solutionRoot, { recursive: true, force: true });
    }
  });
});

describe('Runtime routing rules', () => {
  it('a read may omit workspaceId when exactly one workspace is loaded', async () => {
    await rt.load(tsconfig);
    const r = (await rt.query<{ symbols: unknown[] }>('documentSymbols', { file: idx() })).result;
    expect(r.symbols.length).toBeGreaterThan(0);
  });

  it('a tool argument named `kind` can never replace the request kind', async () => {
    await rt.load(tsconfig);
    // `boom` is a debug kind that throws: were the argument to win, this would reject
    const q = await rt.query<{ symbols: unknown[] }>('documentSymbols', { file: idx(), kind: 'boom' });
    expect(q.result.symbols.length).toBeGreaterThan(0);
  });

  it('reads with no workspace loaded say so', async () => {
    await expect(rt.query('documentSymbols', { file: idx() })).rejects.toThrowError(/workspace_load/);
  });

  it('two workspaces make an omitted workspaceId ambiguous for reads', async () => {
    const other = mkdtempSync(join(resolve('test/fixtures'), '.tmp-rt-'));
    try {
      cpSync(resolve('test/fixtures/flat'), other, { recursive: true });
      await rt.load(tsconfig);
      await rt.load(join(other, 'tsconfig.json'));
      await expect(rt.query('documentSymbols', { file: idx() })).rejects.toThrowError(/pass workspaceId/);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it('mutating tools require an explicit workspaceId even with one workspace loaded', async () => {
    await rt.load(tsconfig);
    await expect(rt.renameApply({ editId: 'x' })).rejects.toThrowError(WorkspaceIdRequiredError);
    await expect(rt.revertLast({})).rejects.toThrowError(WorkspaceIdRequiredError);
    await expect(rt.revertBySequence({ sequence: 1 })).rejects.toThrowError(WorkspaceIdRequiredError);
  });

  it('an editId from one workspace cannot be applied through another', async () => {
    const other = mkdtempSync(join(resolve('test/fixtures'), '.tmp-rt-'));
    try {
      cpSync(resolve('test/fixtures/flat'), other, { recursive: true });
      const a = await rt.load(tsconfig);
      const b = await rt.load(join(other, 'tsconfig.json'));
      const p = await rt.renamePreview({ workspaceId: a.workspaceId, file: idx(), position: pos('greet'), newName: 'salute' });
      await expect(rt.renameApply({ workspaceId: b.workspaceId, editId: p.editId })).rejects.toThrowError(/unknown editId/);
      // and it is still applicable where it belongs
      await expect(rt.renameApply({ workspaceId: a.workspaceId, editId: p.editId })).resolves.toMatchObject({ sequence: 1 });
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });
});

describe('Runtime apply lifecycle', () => {
  it('preview -> apply -> revert round trip, with drift refusal and closed-workspace safety', async () => {
    const { workspaceId } = await rt.load(tsconfig);
    const original = readFileSync(idx());
    const p = await rt.renamePreview({ workspaceId, file: idx(), position: pos('greet'), newName: 'salute' });
    const applied = await rt.renameApply({ workspaceId, editId: p.editId });
    expect(applied.sequence).toBe(1);
    expect(readFileSync(idx(), 'utf8')).toContain('salute');
    const reverted = await rt.revertLast({ workspaceId });
    expect(reverted.sequence).toBe(1);
    expect(readFileSync(idx()).equals(original)).toBe(true);

    const p2 = await rt.renamePreview({ workspaceId, file: idx(), position: pos('greet'), newName: 'hello' });
    writeFileSync(idx(), '// changed by a peer\n');
    await expect(rt.renameApply({ workspaceId, editId: p2.editId })).rejects.toThrowError(PreconditionDriftError);
    expect(readFileSync(idx(), 'utf8')).toBe('// changed by a peer\n');

    rt.close(workspaceId);
    await expect(rt.renameApply({ workspaceId, editId: p2.editId })).rejects.toThrowError(/Unknown workspaceId/);
  });

  it('keeps both worker pins while B awaits staging and allows B to apply after A is consumed', async () => {
    const solution = join(root, 'solution');
    cpSync(resolve('test/fixtures/solution'), solution, { recursive: true });
    vi.stubEnv('TS_MCP_MAX_MATERIALIZED_PROJECTS', '1');
    const { workspaceId } = await rt.load(join(solution, 'tsconfig.json'));
    const aReady = gate();
    const sendA = gate();
    const sendB = gate();
    const bPinned = gate();
    const returnB = gate();
    const { counts, request, dispatch } = observePins();
    const forward = request.getMockImplementation()!;
    request.mockImplementation(async (id, req) => {
      if (req.kind === 'renamePreview' && req.newName === 'renamedB') {
        await sendB.wait;
        const preview = await dispatch(id, req);
        bPinned.open();
        await returnB.wait;
        return preview;
      }
      if (req.kind === 'retainEdits' && counts.length === 0) {
        // B is held before dispatch, so this is A's snapshot.
        aReady.open();
        await sendA.wait;
      }
      return forward(id, req);
    });
    const a = rt.renamePreview({ workspaceId, ...at(join(solution, 'vite.config.ts'), 'root'), newName: 'renamedA' });
    const b = rt.renamePreview({ workspaceId, ...at(join(solution, 'src/app.ts'), 'appName'), newName: 'renamedB' });
    try {
      await aReady.reached(a);
      sendB.open();
      await bPinned.reached(b);
      sendA.open();
      const first = await a;
      expect(counts).toEqual([2]);
      returnB.open();
      const second = await b;
      expect(counts).toEqual([2, 2]);
      await rt.renameApply({ workspaceId, editId: first.editId });
      expect(counts).toEqual([2, 2, 1]);
      await rt.renameApply({ workspaceId, editId: second.editId });
      expect(counts).toEqual([2, 2, 1, 0]);
      expect(readFileSync(join(solution, 'src/app.ts'), 'utf8')).toContain('renamedB');
    } finally {
      sendA.open();
      sendB.open();
      returnB.open();
      await Promise.allSettled([a, b]);
      vi.unstubAllEnvs();
    }
  });

  it('reconciles refused pins across a failed sync while an earlier reply is pending', async () => {
    const { workspaceId } = await rt.load(tsconfig);
    const { counts, request, dispatch } = observePins();
    const forward = request.getMockImplementation()!;
    const replyReady = gate();
    const release = gate();
    let failSync = false;
    request.mockImplementation(async (id, req) => {
      if (req.kind === 'renamePreview' && req.newName === 'held') {
        const preview = await dispatch(id, req);
        replyReady.open();
        await release.wait;
        return preview;
      }
      if (req.kind === 'retainEdits' && failSync) {
        failSync = false;
        throw new Error('failed delivery');
      }
      return forward(id, req);
    });
    const preview = (newName: string) => rt.renamePreview({ workspaceId, file: idx(), position: pos('greet'), newName });
    const live = await preview('live');
    const held = preview('held');
    const stage = vi.spyOn(EditStore.prototype, 'stage');
    try {
      await replyReady.reached(held);
      failSync = true;
      stage.mockImplementationOnce(() => { throw new Error('refused staging'); });
      await expect(preview('refused')).rejects.toThrowError('refused staging');
      expect(counts).toEqual([1]);
      await preview('another');
      // live, held and another are pinned. The rejected preview is gone despite the gap.
      expect(counts).toEqual([1, 3]);
      release.open();
      await held;
      expect(counts).toEqual([1, 3, 3]);
      failSync = true;
      await expect(rt.renameApply({ workspaceId, editId: live.editId })).resolves.toMatchObject({ sequence: 1 });
      await rt.renamePreview({ workspaceId, file: idx(), position: pos('live'), newName: 'renamed' });
      expect(counts).toEqual([1, 3, 3, 3]);
    } finally {
      stage.mockRestore();
      release.open();
      await Promise.allSettled([held]);
    }
  });

  it('releases the oldest pin when staging exceeds the preview cap', async () => {
    const { workspaceId } = await rt.load(tsconfig);
    const { counts, request } = observePins();
    const ids: string[] = [];
    for (let i = 0; i <= MAX_STAGED_PREVIEWS; i++) {
      const preview = await rt.renamePreview({ workspaceId, file: idx(), position: pos('greet'), newName: 'name' + i });
      ids.push(preview.editId);
    }
    expect(counts.at(-1)).toBe(MAX_STAGED_PREVIEWS);
    expect(request.mock.calls.at(-1)?.[1].editIds).toEqual(ids.slice(1));
    await expect(rt.renameApply({ workspaceId, editId: ids[0]! })).rejects.toThrowError(/evicted/);
    await rt.renameApply({ workspaceId, editId: ids[1]! });
    expect(counts.at(-1)).toBe(MAX_STAGED_PREVIEWS - 1);
  });

  it.each([
    ['reply', 'close alone'],
    ['reply', 'close and reload with a sibling'],
    ['sync', 'close alone'],
  ] as const)('closing during a held %s leaves no old workspace or later sync (%s)', async (phase, scenario) => {
    const { workspaceId } = await rt.load(tsconfig);
    const reload = scenario === 'close and reload with a sibling';
    const dispatch = rt.supervisor.request.bind(rt.supervisor);
    const ready = gate();
    const release = gate();
    let heldEditId: string | undefined;
    const stage = vi.spyOn(EditStore.prototype, 'stage');
    const request = vi.spyOn(rt.supervisor, 'request').mockImplementation(async (id, req) => {
      if (id !== workspaceId || req.kind !== (phase === 'reply' ? 'renamePreview' : 'retainEdits')) {
        return dispatch(id, req);
      }
      const result = await dispatch<EditPreview | { pinned: number }>(id, req);
      if ('editId' in result) heldEditId = result.editId;
      ready.open();
      await release.wait;
      return result;
    });
    const syncs = () => request.mock.calls.filter(([, req]) => req.kind === 'retainEdits');
    const rename = { file: idx(), position: pos('greet'), newName: 'salute' };
    const preview = rt.renamePreview(reload ? rename : { ...rename, workspaceId });
    let other: string | undefined;
    let sibling: EditPreview | undefined;
    try {
      await ready.reached(preview);
      if (reload) {
        other = mkdtempSync(join(resolve('test/fixtures'), '.tmp-rt-'));
        cpSync(resolve('test/fixtures/flat'), other, { recursive: true });
        const loaded = await rt.load(join(other, 'tsconfig.json'));
        sibling = await rt.renamePreview({
          workspaceId: loaded.workspaceId, ...at(join(other, 'src/index.ts'), 'greet'), newName: 'hello',
        });
      }
      rt.close(workspaceId);
      const replacement = reload ? await rt.load(tsconfig) : undefined;
      const loaded = sibling && replacement ? [sibling.workspaceId, replacement.workspaceId] : [];
      const stagedBefore = stage.mock.calls.length;
      const syncedBefore = syncs().length;
      release.open();
      if (phase === 'reply') {
        await expect(preview).rejects.toBeInstanceOf(UnknownWorkspaceError);
        await expect(preview).rejects.toMatchObject({ code: 'UnknownWorkspace', workspaceId, loaded });
        expect(heldEditId).toEqual(expect.any(String));
        expect(stagedBefore).toBe(reload ? 1 : 0);
      } else {
        await Promise.allSettled([preview]);
      }
      expect(rt.list()).toEqual(loaded.map(id => expect.objectContaining({ workspaceId: id, running: true })));
      expect(rt.supervisor.has(workspaceId)).toBe(false);
      expect(syncs().filter(([id]) => id === workspaceId)).toHaveLength(phase === 'reply' ? 0 : 1);
      expect(syncs()).toHaveLength(syncedBefore);
      expect(stage.mock.calls).toHaveLength(stagedBefore);

      if (sibling && replacement && other) {
        expect(replacement.workspaceId).not.toBe(workspaceId);
        const apply = rt.renameApply({ workspaceId: replacement.workspaceId, editId: heldEditId! });
        await expect(apply).rejects.toBeInstanceOf(UnknownEditIdError);
        await expect(apply).rejects.toMatchObject({ reason: 'unknown', editId: heldEditId });
        const fresh = await rt.renamePreview({ ...rename, workspaceId: replacement.workspaceId });
        expect(syncs().at(-1)).toEqual([replacement.workspaceId, expect.objectContaining({ editIds: [fresh.editId] })]);
        await rt.renameApply({ workspaceId: sibling.workspaceId, editId: sibling.editId });
        expect(readFileSync(join(other, 'src/index.ts'), 'utf8')).toContain('function hello(');
      }
    } finally {
      release.open();
      await Promise.allSettled([preview]);
      stage.mockRestore();
      request.mockRestore();
      if (other) {
        rt.dispose();
        rmSync(other, { recursive: true, force: true });
      }
    }
  });

  it('keeps the worker pins in step with the staged editIds: preview pins, apply (even a refused one) unpins', async () => {
    const { workspaceId } = await rt.load(tsconfig);
    const request = vi.spyOn(rt.supervisor, 'request');
    const retained = () =>
      request.mock.calls.filter(([, req]) => req.kind === 'retainEdits').map(([, req]) => req.editIds as string[]);

    const p1 = await rt.renamePreview({ workspaceId, file: idx(), position: pos('greet'), newName: 'salute' });
    const p2 = await rt.renamePreview({ workspaceId, file: idx(), position: pos('greet'), newName: 'hello' });
    expect(retained()).toEqual([[p1.editId], [p1.editId, p2.editId]]);

    await rt.renameApply({ workspaceId, editId: p1.editId });
    expect(retained().at(-1)).toEqual([p2.editId]);
    await expect(rt.renameApplyWithVerify({ workspaceId, editId: p2.editId })).rejects.toThrowError(PreconditionDriftError);
    expect(retained().at(-1)).toEqual([]);
    // the worker's answer mirrors it
    expect(await rt.supervisor.request(workspaceId, {
      kind: 'retainEdits', editIds: [], issuedThrough: 2, pendingSequences: [], syncSequence: 5,
    })).toEqual({ pinned: 0 });
  });

  it('read-only mode refuses apply and revert but still previews', async () => {
    const { workspaceId } = await rt.load(tsconfig);
    const p = await rt.renamePreview({ workspaceId, file: idx(), position: pos('greet'), newName: 'salute' });
    const { counts } = observePins();
    process.env.TS_MCP_READONLY = '1';
    await expect(rt.renameApply({ workspaceId, editId: p.editId })).rejects.toThrowError(/TS_MCP_READONLY/);
    await expect(rt.revertLast({ workspaceId })).rejects.toThrowError(/TS_MCP_READONLY/);
    const again = await rt.renamePreview({ workspaceId, file: idx(), position: pos('greet'), newName: 'x1' });
    expect(again.editId).not.toBe(p.editId);
    expect(counts).toEqual([1, 2]);
  });

  it('undo state persisted by one Runtime is restored by the next, so sequences are not reissued', async () => {
    const stateDir = mkdtempSync(join(tmpdir(), 'tsc-mcp-undo-rt-'));
    process.env.TS_MCP_STATE_DIR = stateDir;
    // Stands in for the server restart: a second Runtime has its own registry (ws_N restarts at 1)
    // and its own EditStore, so the only thing it can carry over is what reached disk.
    const restarted = new Runtime(createApplyIo);
    try {
      const { workspaceId } = await rt.load(tsconfig);
      const p = await rt.renamePreview({ workspaceId, file: idx(), position: pos('greet'), newName: 'salute' });
      expect((await rt.renameApply({ workspaceId, editId: p.editId })).sequence).toBe(1);
      expect((await rt.revertLast({ workspaceId })).sequence).toBe(1);
      rt.dispose();

      // The revert spliced record #1 out of the undo stack without lowering the counter
      // (edit-store.ts:104-116), so the persisted state is `{ records: [], seq: 1 }`. A cold
      // EditStore — or one that dropped `initialSeq` and re-derived from the empty record set —
      // reissues 1; only an honoured `initialSeq` yields 2.
      const after = await restarted.load(tsconfig);
      const p2 = await restarted.renamePreview({
        workspaceId: after.workspaceId,
        file: idx(),
        position: pos('greet'),
        newName: 'salute',
      });
      const reapplied = await restarted.renameApply({ workspaceId: after.workspaceId, editId: p2.editId });
      expect(reapplied.sequence).toBe(2);
    } finally {
      restarted.dispose();
      rmSync(stateDir, { recursive: true, force: true });
    }
  });
});
