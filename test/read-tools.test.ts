import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Supervisor } from '../src/host/supervisor.js';
import { normalizePath } from '../src/core/paths.js';

const flat = resolve('test/fixtures/flat/tsconfig.json');
const idx = resolve('test/fixtures/flat/src/index.ts');
const posOf = (needle: string) => readFileSync(idx, 'utf8').indexOf(needle);

let sup: Supervisor;
afterEach(() => sup?.killAll());

type Refs = {
  items: { file: string; start: number; length: number }[];
  total: number;
  truncated: boolean;
  cap: number;
  omitted: number;
};

describe('read tools', () => {
  it('find_references locates both the declaration and the call of greet', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const r = (await sup.request('ws_1', { kind: 'findReferences', file: idx, position: posOf('greet') })) as Refs;
    expect(r.total).toBe(2);
    expect(r.truncated).toBe(false);
    const starts = r.items.map((i) => i.start).sort((a, b) => a - b);
    expect(starts).toEqual([posOf('greet('), posOf("greet('world')")]);
    expect(r.items.every((i) => i.length === 'greet'.length)).toBe(true);
  });

  it('find_references honours an explicit cap and reports the true total', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const r = (await sup.request('ws_1', { kind: 'findReferences', file: idx, position: posOf('greet'), cap: 1 })) as Refs;
    expect(r.items).toHaveLength(1);
    expect(r.truncated).toBe(true);
    expect(r.total).toBe(2);
    expect(r.cap).toBe(1);
    expect(r.omitted).toBe(1);
  });

  it('find_references rejects a nonsensical cap instead of returning an empty list', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    await expect(
      sup.request('ws_1', { kind: 'findReferences', file: idx, position: posOf('greet'), cap: 0 }),
    ).rejects.toThrowError(/cap must be a positive integer/);
  });

  it('a position outside the file is an attributable error, not a compiler assertion or an empty result', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const len = readFileSync(idx, 'utf8').length;
    for (const position of [-1, len + 5, 1.5, Number.NaN]) {
      await expect(sup.request('ws_1', { kind: 'findReferences', file: idx, position })).rejects.toThrowError(
        /position/,
      );
      await expect(sup.request('ws_1', { kind: 'gotoDefinition', file: idx, position })).rejects.toThrowError(/position/);
    }
    // worker survived
    await expect(sup.request('ws_1', { kind: 'ping' })).resolves.toEqual({ ok: true });
  });

  it('a position with no symbol under it (end of file) yields an empty, well-formed result', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const r = (await sup.request('ws_1', { kind: 'findReferences', file: idx, position: readFileSync(idx, 'utf8').length })) as Refs;
    expect(r.items).toEqual([]);
    expect(r.total).toBe(0);
    expect(r.truncated).toBe(false);
  });

  it('goto_definition resolves the greet call to its declaration', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const r = (await sup.request('ws_1', { kind: 'gotoDefinition', file: idx, position: posOf("greet('world')") })) as {
      items: { file: string; start: number }[];
    };
    expect(r.items).toHaveLength(1);
    expect(r.items[0]!.file).toBe(normalizePath(idx));
    expect(r.items[0]!.start).toBe(posOf('greet('));
  });

  it('goto_definition follows an @/* alias import into the aliased module (solution fixture)', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', resolve('test/fixtures/solution/tsconfig.json'));
    const aliased = resolve('test/fixtures/solution/src/aliased.ts');
    const text = readFileSync(aliased, 'utf8');
    const r = (await sup.request('ws_1', {
      kind: 'gotoDefinition',
      file: aliased,
      position: text.indexOf('appName', text.indexOf('=')),
    })) as { items: { file: string }[] };
    expect(r.items.map((i) => i.file)).toEqual([normalizePath(resolve('test/fixtures/solution/src/app.ts'))]);
  });

  it('find_references reports every project consulted', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', resolve('test/fixtures/solution/tsconfig.json'));
    const app = resolve('test/fixtures/solution/src/app.ts');
    const r = (await sup.request('ws_1', {
      kind: 'findReferences',
      file: app,
      position: readFileSync(app, 'utf8').indexOf('appName'),
    })) as Refs & { projects: string[] };
    expect(r.projects).toEqual([normalizePath(resolve('test/fixtures/solution/tsconfig.app.json'))]);
    expect(r.total).toBe(3); // declaration + the import binding + the use, all within the app project
  });
});
