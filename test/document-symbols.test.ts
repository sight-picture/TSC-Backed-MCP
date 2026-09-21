import { afterEach, describe, expect, it } from 'vitest';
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

  it('errors with candidates when the file is owned by no project', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    await expect(
      sup.request('ws_1', { kind: 'documentSymbols', file: resolve('test/fixtures/flat/nope.ts') }),
    ).rejects.toThrowError(/No registered project owns/);
  });

  it('a file reachable only by import (not a config root) is NOT owned', async () => {
    sup = new Supervisor();
    const imports = resolve('test/fixtures/imports/tsconfig.json');
    await sup.spawn('ws_1', imports);
    await expect(
      sup.request('ws_1', { kind: 'documentSymbols', file: resolve('test/fixtures/imports/lib/util.ts') }),
    ).rejects.toThrowError(/No registered project owns/);
    const owned = (await sup.request('ws_1', {
      kind: 'documentSymbols',
      file: resolve('test/fixtures/imports/src/main.ts'),
    })) as { symbols: { name: string }[] };
    expect(owned.symbols.map((s) => s.name)).toContain('out');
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
