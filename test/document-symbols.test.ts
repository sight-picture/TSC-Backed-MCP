import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Supervisor } from '../src/host/supervisor.js';

const flat = resolve('test/fixtures/flat/tsconfig.json');
let sup: Supervisor;
afterEach(() => sup?.killAll());

describe('document_symbols', () => {
  it('lists the top-level symbols of a fixture file', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const r = (await sup.request('ws_1', {
      kind: 'documentSymbols',
      file: resolve('test/fixtures/flat/src/index.ts'),
    })) as { symbols: { name: string; kind: string }[] };
    const names = r.symbols.map((s) => s.name);
    expect(names).toContain('greet');
    expect(names).toContain('greeting');
    expect(r.symbols.find((s) => s.name === 'greet')?.kind).toBe('function');
  });

  it('reports where each symbol NAME starts (the offset find_references/rename take)', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const file = resolve('test/fixtures/flat/src/index.ts');
    const text = readFileSync(file, 'utf8');
    const r = (await sup.request('ws_1', { kind: 'documentSymbols', file })) as {
      symbols: { name: string; start: number }[];
    };
    expect(r.symbols.find((s) => s.name === 'greet')?.start).toBe(text.indexOf('greet'));
    expect(r.symbols.find((s) => s.name === 'greeting')?.start).toBe(text.indexOf('greeting'));
  });

  it('projects lists the file-bearing projects a workspace resolved to', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', resolve('test/fixtures/solution/tsconfig.json'));
    const r = (await sup.request('ws_1', { kind: 'projects' })) as { projects: { path: string; fileCount: number }[] };
    expect(r.projects.map((p) => p.path.split('/').pop()).sort()).toEqual(['tsconfig.app.json', 'tsconfig.node.json']);
    expect(r.projects.every((p) => p.fileCount > 0)).toBe(true);
  });

  it('errors with candidates when the file is owned by no project', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    await expect(
      sup.request('ws_1', { kind: 'documentSymbols', file: resolve('test/fixtures/flat/nope.ts') }),
    ).rejects.toThrowError(/No registered project owns/);
  });

  // Not OWNED (rename/diagnostics refuse it), but READ tools answer it from the program that
  // imports it: the hits they emit there must be valid input to the next read.
  it('a file reachable only by import (not a config root) is read through the importing program', async () => {
    sup = new Supervisor();
    const imports = resolve('test/fixtures/imports/tsconfig.json');
    await sup.spawn('ws_1', imports);
    const util = resolve('test/fixtures/imports/lib/util.ts');
    const read = (await sup.request('ws_1', { kind: 'documentSymbols', file: util })) as { symbols: { name: string }[] };
    expect(read.symbols.map((s) => s.name)).toEqual(['helper']);
    await expect(sup.request('ws_1', { kind: 'renamePreview', file: util, line: 1, text: 'helper', newName: 'h' })).rejects.toThrowError(
      /No registered project owns/,
    );
    const owned = (await sup.request('ws_1', {
      kind: 'documentSymbols',
      file: resolve('test/fixtures/imports/src/main.ts'),
    })) as { symbols: { name: string }[] };
    expect(owned.symbols.map((s) => s.name)).toContain('out');
  });

  it('omits import bindings from symbols and counts them in importsOmitted', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', resolve('test/fixtures/imports/tsconfig.json'));
    // main.ts is `import { helper } from '../lib/util';` + `export const out = helper();`:
    // one alias binding, one real declaration.
    const r = (await sup.request('ws_1', {
      kind: 'documentSymbols',
      file: resolve('test/fixtures/imports/src/main.ts'),
    })) as { symbols: { name: string; kind: string }[]; importsOmitted: number; total: number };
    expect(r.symbols.map((s) => s.name)).toEqual(['out']);
    expect(r.symbols.some((s) => s.kind === 'alias')).toBe(false);
    expect(r.importsOmitted).toBe(1);
    // `total` is the POST-filter count, so total + importsOmitted is the file's full item count.
    expect(r.total).toBe(1);
  });

  it('caps AFTER the import filter: total is the true declaration count', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const file = resolve('test/fixtures/flat/src/index.ts'); // greet + greeting, no imports
    const all = (await sup.request('ws_1', { kind: 'documentSymbols', file })) as {
      symbols: unknown[];
      total: number;
      truncated: boolean;
      omitted: number;
      importsOmitted: number;
    };
    expect(all).toMatchObject({ total: 2, truncated: false, omitted: 0, importsOmitted: 0 });
    expect(all.symbols).toHaveLength(2);

    const capped = (await sup.request('ws_1', { kind: 'documentSymbols', file, cap: 1 })) as {
      symbols: unknown[];
      total: number;
      cap: number;
      truncated: boolean;
      omitted: number;
      importsOmitted: number;
    };
    expect(capped).toMatchObject({ total: 2, cap: 1, truncated: true, omitted: 1, importsOmitted: 0 });
    expect(capped.symbols).toHaveLength(1);
  });

  it('routes each file in a solution-style workspace to its own project', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', resolve('test/fixtures/solution/tsconfig.json'));
    const app = (await sup.request('ws_1', {
      kind: 'documentSymbols',
      file: resolve('test/fixtures/solution/src/app.ts'),
    })) as { symbols: { name: string }[] };
    expect(app.symbols.map((s) => s.name)).toContain('appName');
    const vite = (await sup.request('ws_1', {
      kind: 'documentSymbols',
      file: resolve('test/fixtures/solution/vite.config.ts'),
    })) as { symbols: { name: string }[] };
    expect(vite.symbols.length).toBeGreaterThan(0);
  });
});
