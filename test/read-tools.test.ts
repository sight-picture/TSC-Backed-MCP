import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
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

  // The bounds come from the owner's program snapshot. A config root the owner lists but whose
  // snapshot is undefined used to collapse to `len = 0`, so `position: 0` silently passed and
  // every other offset was rejected against the fabricated range [0, 0].
  it('an owned file with no source text is a cannot-read error, not the fabricated range [0, 0]', async () => {
    const dir = mkdtempSync(join(resolve('test/fixtures'), '.tmp-unreadable-'));
    try {
      const missing = join(dir, 'src/gone.ts');
      writeFileSync(
        join(dir, 'tsconfig.json'),
        JSON.stringify({ compilerOptions: { strict: true, noEmit: true }, files: ['src/gone.ts'] }),
      );
      sup = new Supervisor();
      await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
      for (const kind of ['findReferences', 'gotoDefinition', 'renamePreview']) {
        await expect(sup.request('ws_1', { kind, file: missing, position: 0, newName: 'x' })).rejects.toThrowError(
          /cannot read .*gone\.ts: project .*tsconfig\.json lists it but no source text is available/,
        );
      }
      await expect(sup.request('ws_1', { kind: 'ping' })).resolves.toEqual({ ok: true });
    } finally {
      sup?.killAll();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Owner resolution runs BEFORE the position check on all three read paths, so a file the
  // workspace does not own reports that, rather than a byte range that means nothing for it.
  it('an unowned file reports the owner error, not the position error, when both are wrong', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const unowned = resolve('test/fixtures/solution/src/app.ts'); // exists on disk; flat owns only src/
    for (const kind of ['findReferences', 'gotoDefinition', 'renamePreview']) {
      await expect(sup.request('ws_1', { kind, file: unowned, position: -1, newName: 'x' })).rejects.toThrowError(
        /No registered project owns/,
      );
    }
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
