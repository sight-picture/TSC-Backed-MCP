import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { handle, initState, type WorkerState } from '../src/worker/handlers.js';
import {
  DEFAULT_MAX_MATERIALIZED,
  MAX_MATERIALIZED_ENV,
  parseMaxMaterialized,
  projectsOf,
} from '../src/worker/context.js';
import { normalizePath, pathKey } from '../src/core/paths.js';
import type { ProjectHost } from '../src/compiler/project.js';
import { at } from './helpers/at.js';

// Three leaf projects (a, b, c) under one solution root, each with one file carrying one TS2322, so
// a diagnostics request touches exactly the owning project's LanguageService.
const NAMES = ['a', 'b', 'c'] as const;
type Name = (typeof NAMES)[number];

let root: string;
let state: WorkerState;

const file = (n: Name) => normalizePath(join(root, n, `${n}.ts`));
const project = (n: Name): ProjectHost =>
  projectsOf(state).find((p) => pathKey(p.node.path) === pathKey(join(root, `tsconfig.${n}.json`)))!;
const materialized = () => NAMES.filter((n) => project(n).materialized);
type Diags = { diagnostics: { file: string; code: number }[] };
const touch = async (n: Name) => (await handle(state, { kind: 'diagnostics', fileNames: [file(n)] })) as Diags;

function makeState(cap: string | undefined): WorkerState {
  if (cap === undefined) delete process.env[MAX_MATERIALIZED_ENV];
  else process.env[MAX_MATERIALIZED_ENV] = cap;
  return initState(join(root, 'tsconfig.json'), 'ws-lru');
}

beforeEach(() => {
  // under test/fixtures so the workspace resolves the fixtures' own TypeScript
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-lru-'));
  writeFileSync(
    join(root, 'tsconfig.json'),
    JSON.stringify({ files: [], references: NAMES.map((n) => ({ path: `./tsconfig.${n}.json` })) }),
  );
  for (const n of NAMES) {
    mkdirSync(join(root, n));
    writeFileSync(
      join(root, `tsconfig.${n}.json`),
      JSON.stringify({ compilerOptions: { strict: true, target: 'ES2022', noEmit: true }, include: [n] }),
    );
    writeFileSync(file(n), `export function ${n}Fn(): number {\n  return 1;\n}\nexport const ${n}Bad: number = 'x';\n`);
  }
});

afterEach(() => {
  delete process.env[MAX_MATERIALIZED_ENV];
  rmSync(root, { recursive: true, force: true });
});

describe('LRU eviction of materialized LanguageServices', () => {
  it('cap=2 over 3 projects evicts the least recently used one, and the next touch rebuilds a working LanguageService', async () => {
    state = makeState('2');
    await touch('a');
    await touch('b');
    const oldLs = project('a').getLanguageService();
    await touch('b'); // `a` stays the oldest: getLanguageService above stamped it, then b was re-used
    const dispose = vi.spyOn(oldLs, 'dispose');
    expect(materialized()).toEqual(['a', 'b']);

    await touch('c');
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(materialized()).toEqual(['b', 'c']);

    const again = await touch('a');
    expect(project('a').getLanguageService()).not.toBe(oldLs);
    expect(again.diagnostics.map((d) => [d.file, d.code])).toEqual([[file('a'), 2322]]);
    expect(materialized()).toEqual(['a', 'c']); // b became the oldest
  });

  it('a project pinned by an outstanding rename_preview editId is kept; the next-oldest is evicted instead', async () => {
    state = makeState('2');
    const preview = (await handle(state, { kind: 'renamePreview', ...at(file('a'), 'aFn'), newName: 'renamed' })) as {
      editId: string;
    };
    expect(state.pins.get(preview.editId)).toEqual(new Set([pathKey(project('a').node.path)]));
    await touch('b');
    await touch('c'); // a is the oldest but pinned: b goes
    expect(materialized()).toEqual(['a', 'c']);

    // `reload` keeps pins (staged previews live host-side)
    await handle(state, { kind: 'reload' });
    expect(state.pins.has(preview.editId)).toBe(true);
    await touch('a');
    await touch('b');
    await touch('c');
    expect(materialized()).toEqual(['a', 'c']);

    // the host dropped the editId: a is no longer protected
    expect(await handle(state, { kind: 'retainEdits', editIds: [] })).toEqual({ pinned: 0 });
    await touch('b');
    expect(materialized()).toEqual(['b', 'c']);
    // idempotent
    expect(await handle(state, { kind: 'retainEdits', editIds: [] })).toEqual({ pinned: 0 });
  });

  it('retainEdits keeps only the named editIds and rejects a non-array', async () => {
    state = makeState('2');
    const one = (await handle(state, { kind: 'renamePreview', ...at(file('a'), 'aFn'), newName: 'x1' })) as { editId: string };
    const two = (await handle(state, { kind: 'renamePreview', ...at(file('b'), 'bFn'), newName: 'x2' })) as { editId: string };
    expect(await handle(state, { kind: 'retainEdits', editIds: [two.editId] })).toEqual({ pinned: 1 });
    expect([...state.pins.keys()]).toEqual([two.editId]);
    expect(state.pins.has(one.editId)).toBe(false);
    await expect(handle(state, { kind: 'retainEdits' })).rejects.toThrowError(/editIds: string\[\]/);
  });

  it('never evicts while another request is paused mid-flight', async () => {
    state = makeState('1');
    await touch('c'); // {c}
    // diagnostics over three files yields between files. After `a` it is paused holding {c, a},
    // over the cap: the ping finishing meanwhile must not evict anything under the paused pass.
    const pass = handle(state, { kind: 'diagnostics', fileNames: NAMES.map(file) }) as Promise<Diags>;
    await handle(state, { kind: 'ping' });
    expect(materialized()).toEqual(['a', 'c']);
    const r = await pass;
    expect(r.diagnostics.map((d) => d.file).sort()).toEqual(NAMES.map(file).sort());
    expect(materialized()).toEqual(['c']); // the pass's own boundary enforced the cap afterwards
  });

  it('under the cap nothing is evicted', async () => {
    state = makeState(undefined);
    expect(state.maxMaterialized).toBe(DEFAULT_MAX_MATERIALIZED);
    for (const n of NAMES) await touch(n);
    expect(materialized()).toEqual(['a', 'b', 'c']);
  });
});

describe(`${MAX_MATERIALIZED_ENV} parsing`, () => {
  it('unset or empty means the default; a positive integer is taken as is', () => {
    expect(parseMaxMaterialized(undefined)).toBe(DEFAULT_MAX_MATERIALIZED);
    expect(parseMaxMaterialized('')).toBe(DEFAULT_MAX_MATERIALIZED);
    expect(parseMaxMaterialized('1')).toBe(1);
    expect(parseMaxMaterialized('64')).toBe(64);
  });

  it.each(['0', '-1', 'abc', '1.5', ' 3', '03', '1e3', '99999999999999999999'])('refuses %j and fails worker init', (raw) => {
    expect(() => parseMaxMaterialized(raw)).toThrowError(new RegExp(`${MAX_MATERIALIZED_ENV} must be a positive integer`));
    expect(() => makeState(raw)).toThrowError(/must be a positive integer/);
  });
});
