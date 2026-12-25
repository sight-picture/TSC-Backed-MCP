import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ScriptVersions, createHostConfig } from '../src/compiler/snapshot-host.js';

vi.mock('node:fs', { spy: true });

let dir: string;
let f: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'snap-'));
  f = join(dir, 'a.ts');
  writeFileSync(f, 'export const a = 1;');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('ScriptVersions', () => {
  it('stats and reads through one open handle, never re-resolving the path (CodeQL js/file-system-race)', () => {
    const statByPath = vi.spyOn(fs, 'statSync');
    const fstat = vi.spyOn(fs, 'fstatSync');
    const readByPath = vi.spyOn(fs, 'readFileSync');
    try {
      new ScriptVersions().version(f);
      expect(statByPath).not.toHaveBeenCalledWith(f);
      expect(readByPath).not.toHaveBeenCalledWith(f);
      expect(readByPath).toHaveBeenCalledWith(expect.any(Number));
      expect(fstat).toHaveBeenCalledTimes(1);
    } finally {
      fstat.mockRestore();
      statByPath.mockRestore();
      readByPath.mockRestore();
    }
  });

  it('reports a missing file and a directory as the MISSING sentinel version', () => {
    const v = new ScriptVersions();
    expect(v.version(join(dir, 'gone.ts'))).toBe(v.version(dir));
  });

  it('is stable across repeated reads of an unchanged file', () => {
    const v = new ScriptVersions();
    expect(v.version(f)).toBe(v.version(f));
  });

  it('changes when content length changes', () => {
    const v = new ScriptVersions();
    const first = v.version(f);
    writeFileSync(f, 'export const a = 1; // longer');
    expect(v.version(f)).not.toBe(first);
  });

  it('changes when size is identical but mtime moved', () => {
    const v = new ScriptVersions();
    const first = v.version(f);
    writeFileSync(f, 'export const b = 1;'); // same byte length
    const later = new Date(Date.now() + 5_000);
    utimesSync(f, later, later);
    expect(v.version(f)).not.toBe(first);
  });

  it('changes when mtime is identical but size differs', () => {
    const v = new ScriptVersions();
    const stamp = new Date(1_700_000_000_000);
    writeFileSync(f, 'aa');
    utimesSync(f, stamp, stamp);
    const first = v.version(f);
    writeFileSync(f, 'aaa');
    utimesSync(f, stamp, stamp);
    expect(v.version(f)).not.toBe(first);
  });

  it('reports a stable sentinel for a missing file', () => {
    const v = new ScriptVersions();
    expect(v.version(join(dir, 'gone.ts'))).toBe(v.version(join(dir, 'gone.ts')));
  });

  it('bump() forces a new version without touching disk', () => {
    const v = new ScriptVersions();
    const first = v.version(f);
    v.bump(f);
    expect(v.version(f)).not.toBe(first);
  });

  it('documents the mtime+size blind spot: identical mtime+size yields unchanged version', () => {
    const v = new ScriptVersions();
    const stamp = new Date(1_600_000_000_000);
    writeFileSync(f, 'aa');
    utimesSync(f, stamp, stamp);
    const first = v.version(f);
    // Write same-size content at the exact same mtime
    writeFileSync(f, 'bb');
    utimesSync(f, stamp, stamp);
    // Version is unchanged because mtime and size are identical
    expect(v.version(f)).toBe(first);
    // But bump() forces a change without touching disk
    v.bump(f);
    expect(v.version(f)).not.toBe(first);
  });

  it('is equal for byte-identical files at different paths with different mtimes (dedup redirects)', () => {
    const v = new ScriptVersions();
    const g = join(dir, 'copy.ts');
    writeFileSync(g, 'export const a = 1;');
    utimesSync(f, new Date(1_600_000_000_000), new Date(1_600_000_000_000));
    utimesSync(g, new Date(1_700_000_000_000), new Date(1_700_000_000_000));
    expect(v.version(g)).toBe(v.version(f));
    writeFileSync(g, 'export const a = 2;');
    expect(v.version(g)).not.toBe(v.version(f));
  });

  it('bump() drops the cached hash, so a blind-spot edit is re-read from disk', () => {
    const v = new ScriptVersions();
    const stamp = new Date(1_600_000_000_000);
    writeFileSync(f, 'aa');
    utimesSync(f, stamp, stamp);
    v.version(f);
    writeFileSync(f, 'bb');
    utimesSync(f, stamp, stamp);
    v.bump(f);
    const [hashAfterBump] = v.version(f).split(':');
    const [freshHash] = new ScriptVersions().version(f).split(':');
    expect(hashAfterBump).toBe(freshHash);
  });

  it('changes version when file transitions from missing to present', () => {
    const v = new ScriptVersions();
    const goneFile = join(dir, 'new.ts');
    const missingVersion = v.version(goneFile);
    writeFileSync(goneFile, 'export const x = 1;');
    const presentVersion = v.version(goneFile);
    expect(presentVersion).not.toBe(missingVersion);
  });

  it('changes version when file transitions from present to missing', () => {
    const v = new ScriptVersions();
    const beforeDelete = v.version(f);
    rmSync(f);
    const afterDelete = v.version(f);
    expect(afterDelete).not.toBe(beforeDelete);
  });
});

describe('createHostConfig', () => {
  it('returns an object with getScriptFileNames, getScriptVersion, and getCurrentDirectory', () => {
    const v = new ScriptVersions();
    const fileNames = [f, join(dir, 'b.ts')];
    const cwd = dir;
    const config = createHostConfig(() => fileNames, cwd, v);

    expect(config.getScriptFileNames()).toEqual(fileNames);
    expect(config.getCurrentDirectory()).toBe(cwd);
  });

  it('re-reads the file list on every call (never a captured array)', () => {
    let names = [f];
    const config = createHostConfig(() => names, dir, new ScriptVersions());
    expect(config.getScriptFileNames()).toEqual([f]);
    names = [f, join(dir, 'b.ts')];
    expect(config.getScriptFileNames()).toEqual(names);
  });

  it('getScriptVersion delegates to the ScriptVersions instance, including bump', () => {
    const v = new ScriptVersions();
    const config = createHostConfig(() => [f], dir, v);
    const first = config.getScriptVersion(f);
    v.bump(f);
    const second = config.getScriptVersion(f);
    expect(first).not.toBe(second);
  });
});
