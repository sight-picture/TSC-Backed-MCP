import type { ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Supervisor } from '../src/host/supervisor.js';

const workers = vi.hoisted(() => [] as { child: ChildProcess; closed: boolean }[]);
vi.mock(import('node:child_process'), async (importOriginal) => {
  const actual = await importOriginal();
  const fork = new Proxy(actual.fork, {
    apply(original, receiver, args) {
      const child = Reflect.apply(original, receiver, args) as ChildProcess;
      const worker = { child, closed: false };
      child.once('close', () => { worker.closed = true; });
      workers.push(worker);
      return child;
    },
  });
  return { ...actual, fork };
});

const oop = resolve('test/fixtures/oop/tsconfig.json');

const supervisors: Supervisor[] = [];
const scratch: string[] = [];
afterEach(async () => {
  const owned = workers.splice(0);
  const fixtures = scratch.splice(0);
  const failures: unknown[] = [];
  for (const supervisor of supervisors.splice(0)) {
    try {
      supervisor.killAll();
    } catch (error) {
      failures.push(error);
    }
  }

  // killAll signals the child. The close event also waits for its stdio to close.
  const pending = () => owned.filter((worker) => !worker.closed);
  const waitForClose = () => vi.waitFor(
    () => expect(pending().length, 'Symbol-search workers awaiting close').toBe(0),
    { timeout: 4_000 },
  );
  try {
    await waitForClose();
  } catch (error) {
    failures.push(error);
    // Reap only the captured handles even if normal teardown missed one.
    for (const { child } of pending()) {
      try {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      } catch (killError) {
        failures.push(killError);
      }
    }
    try {
      await waitForClose();
    } catch (reapError) {
      failures.push(reapError);
    }
  }

  if (pending().length === 0) {
    for (const fixture of fixtures) {
      try {
        rmSync(fixture, { recursive: true, force: true });
      } catch (error) {
        failures.push(error);
      }
    }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, 'Symbol-search teardown failed');
});

type Item = { name: string; kind: string; container?: string; file: string; line: number };
type Found = { items: Item[]; total: number; omitted: number; truncated: boolean; fetchLimited?: true; failed?: unknown[] };
async function startSearchWorker(tsconfig: string): Promise<Supervisor> {
  const sup = new Supervisor();
  supervisors.push(sup);
  await sup.spawn('ws_1', tsconfig);
  return sup;
}

async function search(tsconfig: string, extra: Record<string, unknown>): Promise<Found> {
  const sup = await startSearchWorker(tsconfig);
  return sup.request<Found>('ws_1', { kind: 'symbolSearch', ...extra });
}

const OPTS = '{ "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }';
// `extra` paths are relative to the project root (e.g. a synthetic `node_modules` package).
function singleProject(files: Record<string, string>, extra: Record<string, string> = {}): string {
  const root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-search-'));
  scratch.push(root);
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'tsconfig.json'), `{ "compilerOptions": ${OPTS}, "include": ["src"] }`);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, 'src', name), text);
  for (const [rel, text] of Object.entries(extra)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return join(root, 'tsconfig.json');
}

describe('symbolSearch', () => {
  it('finds workspace symbols by name with kind and container, and never returns library declarations', async () => {
    const r = await search(oop, { query: 'greet' });
    expect(r.items.map((i) => `${i.container}.${i.name}:${i.kind}`).sort()).toEqual(['Base.greet:method', 'Derived.greet:method']);
    expect(r.items.every((i) => !i.file.includes('node_modules'))).toBe(true);
  });

  it('a prefix does not drag in lib.dom symbols', async () => {
    const r = await search(oop, { query: 'Bas' });
    expect(r.items.map((i) => i.name)).toEqual(['Base']);
  });

  // Temp fixtures also see repo-root @types/* (node), so these assert by name+file, never totals.
  const reactDts = /node_modules[\\/]@types[\\/]react[\\/]index\.d\.ts$/;
  function withReactTypes(): string {
    return singleProject(
      { 'app.ts': "import { useState } from 'react';\nexport const initial = useState;\n" },
      { 'node_modules/@types/react/index.d.ts': 'export declare function useState<S>(initial: S): [S, (next: S) => void];\n' },
    );
  }

  it('includeDeclarations searches node_modules packages (@types included)', async () => {
    const r = await search(withReactTypes(), { query: 'useState', includeDeclarations: true });
    expect(r.items.some((i) => i.name === 'useState' && reactDts.test(i.file))).toBe(true);
  });

  it('without includeDeclarations no node_modules declaration is returned', async () => {
    const r = await search(withReactTypes(), { query: 'useState' });
    expect(r.items.some((i) => /node_modules/.test(i.file))).toBe(false);
  });

  it('includeDeclarations searches the compiler default lib; without it the lib is excluded', async () => {
    const ts = singleProject({ 'main.ts': 'export const x = 1;\n' });
    const isLib = (i: Item) => /(^|[\\/])lib\.[^\\/]*\.d\.ts$/.test(i.file);
    const on = await search(ts, { query: 'Promise', kinds: ['interface'], includeDeclarations: true });
    expect(on.items.some((i) => i.name === 'Promise' && isLib(i))).toBe(true);
    const off = await search(ts, { query: 'Promise', kinds: ['interface'] });
    expect(off.items.some(isLib)).toBe(false);
    expect(workers).toHaveLength(2);
  });

  it('kinds keeps only the listed compiler kinds; the same query without it returns the others too', async () => {
    const ts = singleProject({
      'kinds.ts': 'export class Widget {}\nexport interface WidgetOpts {}\nexport function makeWidget(): void {}\nexport const widgetCount = 1;\nexport type WidgetId = number;\n',
    });
    const every = await search(ts, { query: 'Widget' });
    expect(every.items.map((i) => `${i.name}:${i.kind}`).sort()).toEqual([
      'Widget:class',
      'WidgetId:type',
      'WidgetOpts:interface',
      'makeWidget:function',
      'widgetCount:const',
    ]);
    const only = await search(ts, { query: 'Widget', kinds: ['class', 'function'] });
    expect(only.items.map((i) => `${i.name}:${i.kind}`).sort()).toEqual(['Widget:class', 'makeWidget:function']);
    expect(only.total).toBe(2);
    const guessed = await search(ts, { query: 'Widget', kinds: ['variable'] }); // not a compiler kind: matches nothing
    expect(guessed.items).toEqual([]);
  });

  it('an empty kinds list means no filter, not "match nothing"', async () => {
    const r = await search(oop, { query: 'greet', kinds: [] });
    expect(r.items).toHaveLength(2);
  });

  it('reports the true total and truncates to cap', async () => {
    const r = await search(oop, { query: 'a', cap: 2 });
    expect(r.items).toHaveLength(2);
    expect(r.truncated).toBe(true);
    expect(r.total).toBeGreaterThan(2);
    expect(r.omitted).toBe(r.total - 2);
  });

  it('an empty query is an InvalidArgument, not a dump of the workspace', async () => {
    const sup = await startSearchWorker(oop);
    await expect(sup.request('ws_1', { kind: 'symbolSearch', query: '  ' })).rejects.toMatchObject({
      code: 'InvalidArgument',
    });
  });

  it('an anonymous default export does not break the search', async () => {
    const ts = singleProject({ 'anon.ts': 'export default class {\n  run(): void {}\n}\nexport const keep = 1;\n' });
    const r = await search(ts, { query: 'keep' });
    expect(r.items.map((i) => i.name)).toEqual(['keep']);
    // The compiler indexes no name for an anonymous default export: it is simply not findable by name.
    const anon = await search(ts, { query: 'default' });
    expect(anon.items).toEqual([]);
    expect(anon.total).toBe(0);
  });

  it('two distinct symbols sharing a name in one file are both kept', async () => {
    const ts = singleProject({ 'dup.ts': 'export class Box {\n  size = 1;\n}\nexport interface Other {\n  size: number;\n}\n' });
    const r = await search(ts, { query: 'size' });
    expect(r.items.map((i) => `${i.container}.${i.name}:${i.kind}`).sort()).toEqual(['Box.size:property', 'Other.size:property']);
    expect(r.total).toBe(2);
  });

  it('a project that fills the compiler fetch limit says so instead of silently truncating', async () => {
    const body = Array.from({ length: 1100 }, (_, i) => `export const item${i} = ${i};`).join('\n');
    const ts = singleProject({ 'many.ts': body });
    const r = await search(ts, { query: 'item', cap: 5 });
    expect(r.fetchLimited).toBe(true);
    expect(r.truncated).toBe(true);
    expect(r.items).toHaveLength(5);
  });

  it('ranks across projects: an exact match in a later project beats a substring match in an earlier one under cap', async () => {
    const root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-search-'));
    scratch.push(root);
    for (const d of ['a', 'b']) mkdirSync(join(root, 'src', d), { recursive: true });
    writeFileSync(join(root, 'tsconfig.json'), '{ "files": [], "references": [{ "path": "./tsconfig.a.json" }, { "path": "./tsconfig.b.json" }] }');
    for (const d of ['a', 'b']) writeFileSync(join(root, `tsconfig.${d}.json`), `{ "compilerOptions": ${OPTS}, "include": ["src/${d}"] }`);
    writeFileSync(join(root, 'src/a/first.ts'), 'export const reShared = 1;\n');
    writeFileSync(join(root, 'src/b/second.ts'), 'export const shared = 2;\n');
    const all = await search(join(root, 'tsconfig.json'), { query: 'shared' });
    expect(all.items.map((i) => i.name)).toEqual(['shared', 'reShared']);
    expect(all.items[0]).not.toHaveProperty('matchKind');
    const one = await search(join(root, 'tsconfig.json'), { query: 'shared', cap: 1 });
    expect(one.items.map((i) => i.name)).toEqual(['shared']);
    expect(one.total).toBe(2);
    expect(one.truncated).toBe(true);
  });

  it('a symbol seen by two projects (one imports the file of the other) is reported once', async () => {
    const root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-search-'));
    scratch.push(root);
    for (const d of ['a', 'b', 'c']) mkdirSync(join(root, 'src', d), { recursive: true });
    writeFileSync(join(root, 'tsconfig.json'), '{ "files": [], "references": [{ "path": "./tsconfig.a.json" }, { "path": "./tsconfig.b.json" }, { "path": "./tsconfig.c.json" }] }');
    for (const d of ['a', 'b', 'c']) writeFileSync(join(root, `tsconfig.${d}.json`), `{ "compilerOptions": ${OPTS}, "include": ["src/${d}"] }`);
    writeFileSync(join(root, 'src/a/lib.ts'), 'export function shared(): string {\n  return "a";\n}\n');
    writeFileSync(join(root, 'src/b/consumer.ts'), "import { shared } from '../a/lib';\nexport const label = shared();\n");
    writeFileSync(join(root, 'src/c/other.ts'), 'export function shared(): string {\n  return "c";\n}\n');
    const r = await search(join(root, 'tsconfig.json'), { query: 'shared' });
    expect(r.items.map((i) => basename(i.file)).sort()).toEqual(['lib.ts', 'other.ts']); // lib.ts once, though A and B both see it
    expect(r.total).toBe(2);
  });
});
