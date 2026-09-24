import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileWriter } from '../src/host/file-writer.js';
import { PathEscapeError } from '../src/core/paths.js';
import {
  AmbiguousWorkspaceError,
  NoWorkspaceLoadedError,
  UnknownWorkspaceError,
  WorkspaceIdRequiredError,
  WorkspaceRegistry,
  WorkspaceRegistryError,
} from '../src/core/workspace-registry.js';

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('should have thrown');
}

describe('WorkspaceRegistry', () => {
  it('a read may omit workspaceId when exactly one is loaded', () => {
    const r = new WorkspaceRegistry();
    const id = r.add('/a');
    expect(r.resolve(undefined, { mutating: false }).id).toBe(id);
  });

  it('a read must name the workspace when two are loaded', () => {
    const r = new WorkspaceRegistry();
    r.add('/a');
    r.add('/b');
    try {
      r.resolve(undefined, { mutating: false });
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(AmbiguousWorkspaceError);
      expect((e as AmbiguousWorkspaceError).candidates).toHaveLength(2);
    }
  });

  it('a mutation always requires workspaceId, even with one loaded', () => {
    const r = new WorkspaceRegistry();
    r.add('/a');
    expect(() => r.resolve(undefined, { mutating: true })).toThrowError(WorkspaceIdRequiredError);
  });

  it('rejects an unknown id', () => {
    const r = new WorkspaceRegistry();
    r.add('/a');
    expect(() => r.resolve('ws_nope', { mutating: false })).toThrowError(/ws_nope/);
  });

  it('re-adding the same root returns the same id', () => {
    const r = new WorkspaceRegistry();
    expect(r.add('/a')).toBe(r.add('/a'));
  });

  it('dedupes different spellings of the same tsconfig path (.. and separators)', () => {
    const r = new WorkspaceRegistry();
    const id = r.add('/r/tsconfig.json');
    expect(r.add('/r/sub/../tsconfig.json')).toBe(id);
    expect(r.add('\\r\\tsconfig.json')).toBe(id);
    expect(r.list()).toHaveLength(1);
  });

  it.skipIf(process.platform !== 'win32')('dedupes drive-letter and path case on win32', () => {
    const r = new WorkspaceRegistry();
    const id = r.add('C:/r/tsconfig.json');
    expect(r.add('c:\\r\\tsconfig.json')).toBe(id);
    expect(r.add('C:/R/TSCONFIG.json')).toBe(id);
  });

  it.skipIf(process.platform === 'win32')('keeps case-different paths distinct on POSIX', () => {
    const r = new WorkspaceRegistry();
    expect(r.add('/r/tsconfig.json')).not.toBe(r.add('/R/tsconfig.json'));
  });

  it('exposes configPath (the tsconfig) and rootDir (its directory, normalized)', () => {
    const r = new WorkspaceRegistry();
    const e = r.resolve(r.add('C:\\proj\\sub\\..\\tsconfig.json'), { mutating: true });
    expect(e.configPath).toBe('C:/proj/tsconfig.json');
    expect(e.rootDir).toBe('C:/proj');
  });

  // `C:` (no slash) realpaths to the PROCESS CWD, so a bare-dirname rootDir would silently
  // re-root containment onto the server's cwd: files under the real drive root refused,
  // files under the cwd accepted.
  it('derives the drive root itself for a tsconfig at the drive root', () => {
    const r = new WorkspaceRegistry();
    const e = r.resolve(r.add('C:/tsconfig.json'), { mutating: true });
    expect(e.configPath).toBe('C:/tsconfig.json');
    expect(e.rootDir).toBe('C:/');
  });

  it('derives the share root itself for a tsconfig at a UNC share root', () => {
    const r = new WorkspaceRegistry();
    const e = r.resolve(r.add('\\\\srv\\share\\tsconfig.json'), { mutating: true });
    expect(e.configPath).toBe('//srv/share/tsconfig.json');
    expect(e.rootDir).toBe('//srv/share/');
  });

  it('rootDir is a directory FileWriter accepts files under and refuses siblings of', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'reg-root-'));
    try {
      const proj = join(tmp, 'proj');
      mkdirSync(join(proj, 'src'), { recursive: true });
      writeFileSync(join(proj, 'tsconfig.json'), '{}');
      const r = new WorkspaceRegistry();
      const e = r.resolve(r.add(join(proj, 'tsconfig.json')), { mutating: true });
      const w = new FileWriter(e.rootDir);
      expect(() => w.write(join(proj, 'src', 'a.ts'), 'x')).not.toThrow();
      expect(readFileSync(join(proj, 'src', 'a.ts'), 'utf8')).toBe('x');
      // beside the workspace dir (in tsconfig's parent) is outside
      expect(() => w.write(join(tmp, 'beside.ts'), 'x')).toThrowError(PathEscapeError);
      expect(existsSync(join(tmp, 'beside.ts'))).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('a read with zero workspaces loaded is an error, not a silent empty', () => {
    const r = new WorkspaceRegistry();
    expect(() => r.resolve(undefined, { mutating: false })).toThrowError(/no workspace/i);
  });

  describe('every resolution failure is a coded WorkspaceRegistryError', () => {
    it('WorkspaceIdRequired', () => {
      const r = new WorkspaceRegistry();
      r.add('/a');
      const e = thrown(() => r.resolve(undefined, { mutating: true }));
      expect(e).toBeInstanceOf(WorkspaceRegistryError);
      expect(e).toBeInstanceOf(WorkspaceIdRequiredError);
      expect((e as WorkspaceRegistryError).code).toBe('WorkspaceIdRequired');
    });

    it('AmbiguousWorkspace', () => {
      const r = new WorkspaceRegistry();
      r.add('/a');
      r.add('/b');
      const e = thrown(() => r.resolve(undefined, { mutating: false }));
      expect(e).toBeInstanceOf(WorkspaceRegistryError);
      expect(e).toBeInstanceOf(AmbiguousWorkspaceError);
      expect((e as WorkspaceRegistryError).code).toBe('AmbiguousWorkspace');
    });

    it('UnknownWorkspace lists the loaded ids', () => {
      const r = new WorkspaceRegistry();
      const a = r.add('/a');
      const b = r.add('/b');
      const e = thrown(() => r.resolve('ws_nope', { mutating: false }));
      expect(e).toBeInstanceOf(WorkspaceRegistryError);
      expect(e).toBeInstanceOf(UnknownWorkspaceError);
      expect((e as UnknownWorkspaceError).code).toBe('UnknownWorkspace');
      expect((e as UnknownWorkspaceError).name).toBe('UnknownWorkspaceError');
      expect((e as UnknownWorkspaceError).loaded).toEqual([a, b]);
      expect((e as Error).message).toBe(`Unknown workspaceId: ws_nope. Loaded: ${a}, ${b}`);
    });

    it('UnknownWorkspace says none when nothing is loaded', () => {
      const r = new WorkspaceRegistry();
      const e = thrown(() => r.resolve('ws_nope', { mutating: true }));
      expect(e).toBeInstanceOf(UnknownWorkspaceError);
      expect((e as Error).message).toBe('Unknown workspaceId: ws_nope. Loaded: none');
    });

    it('NoWorkspaceLoaded', () => {
      const r = new WorkspaceRegistry();
      const e = thrown(() => r.resolve(undefined, { mutating: false }));
      expect(e).toBeInstanceOf(WorkspaceRegistryError);
      expect(e).toBeInstanceOf(NoWorkspaceLoadedError);
      expect((e as WorkspaceRegistryError).code).toBe('NoWorkspaceLoaded');
      expect((e as Error).name).toBe('NoWorkspaceLoadedError');
      expect((e as Error).message).toBe('No workspace is loaded; call workspace_load first.');
    });
  });
});
