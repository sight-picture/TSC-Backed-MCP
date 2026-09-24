import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { normalizePath } from '../src/core/paths.js';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';
import { callsResult, type RawCalls } from '../src/tools/shape.js';
import { at } from './helpers/at.js';

const oop = resolve('test/fixtures/oop/tsconfig.json');
const shapes = resolve('test/fixtures/oop/src/shapes.ts');
const use = resolve('test/fixtures/oop/src/use.ts');

let sup: Supervisor;
const scratch: string[] = [];
afterEach(() => {
  sup?.killAll();
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

type SideItem = { file: string; line: number; text: string; src: string; kind?: string; start: number; length: number };
type Side = { items: SideItem[]; total: number; omitted: number; truncated: boolean };
type Calls = { callers?: Side; callees?: Side; projects?: string[]; failed?: unknown[] };
async function calls(tsconfig: string, extra: Record<string, unknown>): Promise<Calls> {
  sup?.killAll();
  sup = new Supervisor();
  await sup.spawn('ws_1', tsconfig);
  return (await sup.request('ws_1', { kind: 'callersCallees', ...extra })) as Calls;
}
const names = (s: Side | undefined) => (s?.items ?? []).map((i) => i.text).sort();

/** A throwaway single-project workspace under test/fixtures, holding the given files. */
function scratchProject(files: Record<string, string>): string {
  const root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-calls-'));
  scratch.push(root);
  writeFileSync(
    join(root, 'tsconfig.json'),
    '{ "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }, "include": ["src"] }',
  );
  mkdirSync(join(root, 'src'), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, 'src', name), text);
  return root;
}

describe('callersCallees', () => {
  it('callers of a function are the functions that call it, as declaration-name hits', async () => {
    const r = await calls(oop, { ...at(use, 'use'), direction: 'callers' });
    expect(names(r.callers)).toEqual(['outer']);
    expect(r).not.toHaveProperty('callees');
  });

  it('callees of a function include a constructed class', async () => {
    const r = await calls(oop, { ...at(use, 'outer'), direction: 'callees' });
    expect(names(r.callees)).toEqual(['Derived', 'use']);
    expect(r).not.toHaveProperty('callers');
  });

  it('direction defaults to both', async () => {
    const r = await calls(oop, at(use, 'use'));
    expect(names(r.callers)).toEqual(['outer']);
    expect(names(r.callees)).toEqual(['greet']); // `use` calls b.greet()
  });

  it('callers of a method: the function that calls it', async () => {
    const r = await calls(oop, { ...at(shapes, 'greet'), direction: 'callers' });
    expect(names(r.callers)).toEqual(['use']);
  });

  it('a query made at a USAGE site answers for the declaration and never lists the queried symbol as its own caller', async () => {
    const r = await calls(oop, { ...at(use, 'use(new Derived', 1), direction: 'both' }); // the call inside `outer`
    expect(names(r.callers)).toEqual(['outer']);
    expect(names(r.callees)).toEqual(['greet']);
    expect(r.callers!.items.map((i) => i.text)).not.toContain('use');
  });

  it('hits carry the compiler kind of the caller/callee', async () => {
    const r = await calls(oop, { ...at(use, 'outer'), direction: 'callees' });
    const kinds = Object.fromEntries(r.callees!.items.map((i) => [i.text, i.kind]));
    expect(kinds).toMatchObject({ use: 'function', Derived: 'class' });
  });

  it('a non-callable position (a property) is a NotCallable error with a hint', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', oop);
    const err = (await sup.request('ws_1', { kind: 'callersCallees', ...at(shapes, 'name') }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('NotCallable');
    expect(err.message).toMatch(/function, method or class/);
  });

  it('an unknown direction is an InvalidArgument', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', oop);
    const err = (await sup.request('ws_1', { kind: 'callersCallees', ...at(use, 'use'), direction: 'sideways' }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('InvalidArgument');
  });

  it('a recursive function is legitimately its own caller and callee: one hit each, no loop', async () => {
    const root = scratchProject({ 'rec.ts': 'export function rec(n: number): number {\n  return n ? rec(n - 1) : 0;\n}\n' });
    const f = join(root, 'src/rec.ts');
    const r = await calls(join(root, 'tsconfig.json'), at(f, 'rec'));
    expect(names(r.callers)).toEqual(['rec']);
    expect(names(r.callees)).toEqual(['rec']);
  });

  it('callers that cannot be named are kept, not dropped: an anonymous default export and module-level code', async () => {
    const root = scratchProject({
      'lib.ts':
        'export function target(): void {}\n' +
        'target();\n' + // module-level call
        'export default function () {\n  target();\n}\n' + // anonymous default export
        'export const arrow = () => target();\n',
    });
    const f = join(root, 'src/lib.ts');
    const r = await calls(join(root, 'tsconfig.json'), { ...at(f, 'target'), direction: 'callers' });
    expect(r.callers!.total).toBe(3);
    const byText = Object.fromEntries(r.callers!.items.map((i) => [i.text, i]));
    // no name to chain from, but present, typed, and anchored at the call site (line 2), not line 1
    expect(byText['']).toMatchObject({ kind: 'module', line: 2, src: 'target();' });
    expect(byText['default']).toMatchObject({ kind: 'function' });
    expect(byText['arrow']).toMatchObject({ kind: 'function' });
  });

  it('a module-level caller below an import points at the call, not the import on line 1', async () => {
    const root = scratchProject({
      'lib.ts': 'export function target(): void {}\n',
      'main.ts': "import { target } from './lib';\n\nconst x = 1;\nif (x) target();\n",
    });
    const r = await calls(join(root, 'tsconfig.json'), { ...at(join(root, 'src/lib.ts'), 'target'), direction: 'callers' });
    expect(r.callers!.items).toHaveLength(1);
    expect(r.callers!.items[0]).toMatchObject({ kind: 'module', text: '', line: 4, src: 'if (x) target();' });
  });

  it('cap truncates a side and reports total and omitted', async () => {
    const root = scratchProject({
      'lib.ts':
        'export function target(): void {}\n' +
        'export function a(): void {\n  target();\n}\n' +
        'export function b(): void {\n  target();\n}\n' +
        'export function c(): void {\n  target();\n}\n',
    });
    const r = await calls(join(root, 'tsconfig.json'), { ...at(join(root, 'src/lib.ts'), 'target'), direction: 'callers', cap: 2 });
    expect(r.callers).toMatchObject({ total: 3, omitted: 1, truncated: true });
    expect(r.callers!.items).toHaveLength(2);
  });

  it('a callee declared in a library file is reported as external', async () => {
    const root = scratchProject({ 'lib.ts': 'export function biggest(): number {\n  return Math.max(1, 2);\n}\n' });
    const f = join(root, 'src/lib.ts');
    const raw = await calls(join(root, 'tsconfig.json'), { ...at(f, 'biggest'), direction: 'callees' });
    expect(names(raw.callees)).toEqual(['max']);
    const shaped = callsResult(raw as RawCalls, root, f);
    expect(shaped.callees!.external).toHaveLength(1);
    expect(shaped.callees!.external![0]).toMatch(/lib\.es5\.d\.ts$/);
  });

  it('direction both returns both sides for one query', async () => {
    const root = scratchProject({
      'lib.ts': 'export function leaf(): void {}\nexport function mid(): void {\n  leaf();\n}\nexport function top(): void {\n  mid();\n}\n',
    });
    const r = await calls(join(root, 'tsconfig.json'), { ...at(join(root, 'src/lib.ts'), 'mid'), direction: 'both' });
    expect(names(r.callers)).toEqual(['top']);
    expect(names(r.callees)).toEqual(['leaf']);
    expect(r.projects).toEqual([normalizePath(join(root, 'tsconfig.json'))]);
  });

  it('a class with no name-token callee (an anonymous default class) does not break the walk', async () => {
    const root = scratchProject({
      'lib.ts': 'export function target(): void {}\n',
      'anon.ts': "import { target } from './lib';\nexport default class {\n  run() {\n    target();\n  }\n}\n",
    });
    const r = await calls(join(root, 'tsconfig.json'), { ...at(join(root, 'src/lib.ts'), 'target'), direction: 'callers' });
    expect(names(r.callers)).toEqual(['run']);
  });

  it('callers are gathered across projects: a sibling that only IMPORTS the function still counts', async () => {
    const root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-calls-'));
    scratch.push(root);
    const opts = '{ "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }';
    mkdirSync(join(root, 'src/a'), { recursive: true });
    mkdirSync(join(root, 'src/b'), { recursive: true });
    writeFileSync(join(root, 'tsconfig.json'), '{ "files": [], "references": [{ "path": "./tsconfig.a.json" }, { "path": "./tsconfig.b.json" }] }');
    writeFileSync(join(root, 'tsconfig.a.json'), `{ "compilerOptions": ${opts}, "include": ["src/a"] }`);
    writeFileSync(join(root, 'tsconfig.b.json'), `{ "compilerOptions": ${opts}, "include": ["src/b"] }`);
    writeFileSync(join(root, 'src/a/lib.ts'), 'export function shared(): string {\n  return "a";\n}\n');
    writeFileSync(join(root, 'src/b/consumer.ts'), "import { shared } from '../a/lib';\nexport function run(): string {\n  return shared();\n}\n");
    const lib = join(root, 'src/a/lib.ts');
    const r = await calls(join(root, 'tsconfig.json'), { ...at(lib, 'shared'), direction: 'callers' });
    expect(r.callers!.items.map((i) => `${basename(i.file)}:${i.text}`)).toEqual(['consumer.ts:run']);
    expect(r.projects).toHaveLength(2);
    // callees are answered by the owning project alone, so no cross-project scan is reported
    const callees = await calls(join(root, 'tsconfig.json'), { ...at(lib, 'shared'), direction: 'callees' });
    expect(callees.projects).toEqual([normalizePath(join(root, 'tsconfig.a.json'))]);
  });
});
