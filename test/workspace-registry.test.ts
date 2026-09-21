import { describe, expect, it } from 'vitest';
import {
  AmbiguousWorkspaceError,
  WorkspaceIdRequiredError,
  WorkspaceRegistry,
} from '../src/core/workspace-registry.js';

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

  it('a read with zero workspaces loaded is an error, not a silent empty', () => {
    const r = new WorkspaceRegistry();
    expect(() => r.resolve(undefined, { mutating: false })).toThrowError(/no workspace/i);
  });
});
