import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { normalizePath } from '../src/core/paths.js';
import { relativizer, symbolsResult, usageResult, writerResult } from '../src/tools/shape.js';
import type { RawHit } from '../src/core/results.js';

const root = resolve('test/fixtures/flat');
const inside = normalizePath(resolve('test/fixtures/flat/src/index.ts'));
const outside = normalizePath(resolve('test/fixtures/solution/src/app.ts'));

const rawHit = (file: string): RawHit => ({ file, start: 0, length: 5, line: 1, character: 1, text: 'greet', src: 'x' });

describe('relativizer', () => {
  it('turns an in-root file into a workspace-relative /-separated path', () => {
    expect(relativizer(root)(inside)).toEqual({ path: 'src/index.ts', external: false });
  });

  it('keeps an out-of-root file absolute and flags it external', () => {
    expect(relativizer(root)(outside)).toEqual({ path: outside, external: true });
  });

  it('accepts a backslash spelling of the same file', () => {
    expect(relativizer(root)(inside.replace(/\//g, '\\')).path).toBe('src/index.ts');
  });
});

describe('usageResult', () => {
  const raw = {
    items: [rawHit(inside), rawHit(outside)],
    total: 2,
    omitted: 0,
    truncated: false,
    at: { line: 1, character: 17 },
    projects: [normalizePath(resolve('test/fixtures/flat/tsconfig.json'))],
    failed: [{ project: normalizePath(resolve('test/fixtures/flat/tsconfig.c.json')), code: 'InvalidTsconfig', message: 'bad' }],
  };

  it('groups by relative path, lists external files, echoes `at`, and relativizes project paths', () => {
    const r = usageResult(raw, root);
    expect(Object.keys(r.results)).toEqual(['src/index.ts', outside]);
    expect(r.external).toEqual([outside]);
    expect(r.at).toEqual({ line: 1, character: 17 });
    expect(r.projects).toEqual(['tsconfig.json']);
    expect(r.failed![0]!.project).toBe('tsconfig.c.json');
  });

  it('flags a queried file that lies outside the workspace root, and only then', () => {
    expect(usageResult(raw, root, outside).queriedFileExternal).toBe(true);
    expect(usageResult(raw, root, inside)).not.toHaveProperty('queriedFileExternal');
  });

  it('a single-project answer (`project`) becomes a one-element `projects`', () => {
    const r = usageResult({ items: [rawHit(inside)], total: 1, omitted: 0, truncated: false, project: raw.projects[0]! }, root);
    expect(r.projects).toEqual(['tsconfig.json']);
  });
});

describe('symbolsResult', () => {
  it('drops the internal offset and keeps line/text/occ, flagging an external queried file', () => {
    const r = symbolsResult(
      {
        symbols: [{ name: 'greet', kind: 'function', start: 16, line: 1, text: 'greet' }, { name: 'a', kind: 'const', start: 40, line: 2, text: 'a', occ: 2 }],
        importsOmitted: 1,
        total: 2,
        omitted: 0,
        truncated: false,
      },
      root,
      outside,
    );
    expect(r.symbols).toEqual([
      { name: 'greet', kind: 'function', line: 1, text: 'greet' },
      { name: 'a', kind: 'const', line: 2, text: 'a', occ: 2 },
    ]);
    expect(r).toMatchObject({ importsOmitted: 1, total: 2, queriedFileExternal: true });
  });
});

describe('writerResult', () => {
  const diag = (file: string, line: number) => ({ file, code: 2451, message: "Cannot redeclare block-scoped variable 'x'.", start: 35, line, character: 14 });

  it('relativizes files, lists out-of-root ones in external, and reshapes delta entries without start', () => {
    const r = writerResult(
      { sequence: 3, files: [inside, outside], warnings: ['w'], diagnosticsDelta: { added: [diag(inside, 4)], removed: [diag(outside, 2)] } },
      root,
    );
    expect(r).toEqual({
      sequence: 3,
      files: ['src/index.ts', outside],
      warnings: ['w'],
      diagnosticsDelta: {
        added: [{ file: 'src/index.ts', line: 4, character: 14, code: 2451, message: "Cannot redeclare block-scoped variable 'x'." }],
        removed: [{ file: outside, line: 2, character: 14, code: 2451, message: "Cannot redeclare block-scoped variable 'x'." }],
      },
      external: [outside],
    });
  });

  it('reshapes apply_with_verify addedDiagnostics and keeps reverted', () => {
    const r = writerResult({ sequence: 2, files: [inside], warnings: [], reverted: true, addedDiagnostics: [diag(inside, 4)] }, root);
    expect(r).toEqual({
      sequence: 2,
      files: ['src/index.ts'],
      warnings: [],
      reverted: true,
      addedDiagnostics: [{ file: 'src/index.ts', line: 4, character: 14, code: 2451, message: "Cannot redeclare block-scoped variable 'x'." }],
    });
    expect(r.addedDiagnostics![0]).not.toHaveProperty('start');
  });

  it('passes a null delta through and omits an absent one (reverts)', () => {
    expect(writerResult({ sequence: 1, files: [inside], warnings: [], diagnosticsDelta: null }, root).diagnosticsDelta).toBeNull();
    const revert = writerResult({ sequence: 1, files: [inside], warnings: [] }, root);
    expect(revert).toEqual({ sequence: 1, files: ['src/index.ts'], warnings: [] });
  });
});
