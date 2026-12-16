import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { Supervisor, type WorkerRemoteError } from '../src/host/supervisor.js';
import { at } from './helpers/at.js';
import { cleanupSupervisorFixtures, type ObservedWorker } from './helpers/supervisor-cleanup.js';

const workers = vi.hoisted(() => [] as ObservedWorker[]);
vi.mock(import('node:child_process'), async (importOriginal) => {
  const actual = await importOriginal();
  const { observeWorkerFork } = await import('./helpers/supervisor-cleanup.js');
  return { ...actual, fork: observeWorkerFork(actual.fork, workers) };
});

const oop = resolve('test/fixtures/oop/tsconfig.json');
const hier = resolve('test/fixtures/oop/src/hier.ts');

let sup: Supervisor | undefined;
let nextWorkspace = 0;
const scratch: string[] = [];
beforeEach(() => {
  sup = new Supervisor();
  nextWorkspace = 0;
});
afterEach(() => {
  const supervisors = sup ? [sup] : [];
  sup = undefined;
  return cleanupSupervisorFixtures(supervisors, workers.splice(0), scratch.splice(0));
});

type Ref = { name?: string; text: string; kind: string; file: string; line: number; rel?: string; depth?: number };
type Hier = { supers: Ref[]; subs: { items: Ref[]; total: number } };

async function hierarchy(tsconfig: string, extra: Record<string, unknown>): Promise<Hier> {
  const owner = sup!;
  const workspaceId = `ws_${++nextWorkspace}`;
  await owner.spawn(workspaceId, tsconfig);
  return owner.request<Hier>(workspaceId, { kind: 'typeHierarchy', ...extra });
}
const supers = (h: Hier) => h.supers.map((s) => `${s.text}(${s.kind},${s.rel},d${s.depth})`);
const subs = (h: Hier) => h.subs.items.map((s) => s.text).sort();

describe('typeHierarchy', () => {
  it('a class: generic base and multiple implemented interfaces, nearest first, each once', async () => {
    const h = await hierarchy(oop, at(hier, 'Multi'));
    expect(supers(h)).toEqual(['Generic(class,extends,d1)', 'A(interface,implements,d1)', 'B(interface,implements,d1)']);
    expect(subs(h)).toEqual(['Deep']);
  });

  it('supers are transitive with depth, and implements/extends are told apart', async () => {
    const h = await hierarchy(oop, at(hier, 'Deep'));
    expect(supers(h)).toEqual([
      'Multi(class,extends,d1)',
      'Generic(class,extends,d2)',
      'A(interface,implements,d2)',
      'B(interface,implements,d2)',
    ]);
    expect(subs(h)).toEqual([]);
  });

  it('an interface: its extended interfaces as supers; extending interfaces AND implementing classes as subs', async () => {
    const c = await hierarchy(oop, at(hier, 'C'));
    expect(supers(c)).toEqual(['A(interface,extends,d1)', 'B(interface,extends,d1)']);
    expect(subs(c)).toEqual([]);
    const a = await hierarchy(oop, at(hier, 'A'));
    expect(supers(a)).toEqual([]);
    expect(subs(a)).toEqual(['C', 'Deep', 'Multi']);
    expect(workers).toHaveLength(2);
  });

  it('the queried type is never its own sub, and a class with nothing above it has no supers', async () => {
    const g = await hierarchy(oop, at(hier, 'Generic'));
    expect(supers(g)).toEqual([]);
    expect(subs(g)).toEqual(['Deep', 'Multi']);
  });

  it('a reference cycle terminates: each declaration appears once and the walk ends', async () => {
    const dir = mkdtempSync(join(resolve('test/fixtures'), '.tmp-hier-'));
    scratch.push(dir);
    cpSync(resolve('test/fixtures/flat/tsconfig.json'), join(dir, 'tsconfig.json'));
    writeFileSync(join(dir, 'tsconfig.json'), '{ "compilerOptions": { "strict": false, "noEmit": true }, "include": ["src"] }');
    const src = join(dir, 'src');
    cpSync(resolve('test/fixtures/flat/src'), src, { recursive: true });
    writeFileSync(join(src, 'cyc.ts'), 'export interface X extends Y {}\nexport interface Y extends X {}\n');
    const h = await hierarchy(join(dir, 'tsconfig.json'), { ...at(join(src, 'cyc.ts'), 'X'), file: join(src, 'cyc.ts') });
    expect(supers(h)).toEqual(['Y(interface,extends,d1)']);
    expect(basename(h.supers[0]!.file)).toBe('cyc.ts');
  });
});

// A throwaway project (removed by afterEach) so shapes the oop fixture must not carry can be tested.
function tmpProject(files: Record<string, string>): { tsconfig: string; src: string } {
  const dir = mkdtempSync(join(resolve('test/fixtures'), '.tmp-hier-'));
  scratch.push(dir);
  writeFileSync(join(dir, 'tsconfig.json'), '{ "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }, "include": ["src"] }');
  const src = join(dir, 'src');
  mkdirSync(src);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(src, name), text);
  return { tsconfig: join(dir, 'tsconfig.json'), src };
}

describe('typeHierarchy: nearest-first depth (breadth-first walk)', () => {
  it('a diamond: a direct `implements I` is depth 1 even when I is also reachable through a deeper base', async () => {
    const p = tmpProject({
      'd.ts': 'export interface I {}\nexport class C implements I {}\nexport class B extends C {}\nexport class D extends B implements I {}\n',
    });
    const file = join(p.src, 'd.ts');
    const h = await hierarchy(p.tsconfig, at(file, 'D extends'));
    expect(supers(h)).toEqual(['B(class,extends,d1)', 'I(interface,implements,d1)', 'C(class,extends,d2)']);
  });

  it('a deep base does not outrank a sibling: every depth-1 entry precedes any depth-2 entry', async () => {
    const p = tmpProject({
      'd.ts':
        'export interface I {}\nexport interface J {}\nexport class Base implements J {}\nexport class Mid extends Base {}\nexport class Leaf extends Mid implements I {}\n',
    });
    const file = join(p.src, 'd.ts');
    const h = await hierarchy(p.tsconfig, at(file, 'Leaf'));
    expect(supers(h)).toEqual(['Mid(class,extends,d1)', 'I(interface,implements,d1)', 'Base(class,extends,d2)', 'J(interface,implements,d3)']);
  });
});

describe('typeHierarchy: queried type at a usage site', () => {
  it('is never among its own subs when asked at `extends Multi` rather than at the declaration', async () => {
    const h = await hierarchy(oop, at(hier, 'Multi', 2));
    expect(supers(h)).toEqual(['Generic(class,extends,d1)', 'A(interface,implements,d1)', 'B(interface,implements,d1)']);
    expect(subs(h)).toEqual(['Deep']);
  });
});

// pathKey, never the raw string: a case-variant spelling of the file must still exclude the queried
// type from its own subs (case-insensitive file system only).
describe.skipIf(process.platform !== 'win32')('typeHierarchy with a case-variant path (win32)', () => {
  it('asked at the declaration through an upper-cased path: the type is not among its own subs', async () => {
    const shapes = resolve('test/fixtures/oop/src/shapes.ts');
    const h = await hierarchy(oop, { ...at(shapes, 'Base'), file: shapes.toUpperCase().replace(/\.TS$/, '.ts') });
    expect(subs(h)).toEqual(['Derived', 'Leaf']);
  });

  // Bound class expressions also exclude their semantic root under a case-variant spelling.
  it('asked at `const K = class` through an upper-cased path: not among its own subs', async () => {
    const p = tmpProject({ 'k.ts': 'export const K = class {};\n' });
    const file = join(p.src, 'k.ts');
    const h = await hierarchy(p.tsconfig, { ...at(file, 'K ='), file: file.toUpperCase().replace(/\.TS$/, '.ts') });
    expect(subs(h)).toEqual([]);
  });
});

describe('typeHierarchy: asked through an import', () => {
  it('a renaming import at a use site answers for the imported type, never listing it among its own subs', async () => {
    const p = tmpProject({
      'base.ts': 'export interface I {}\nexport class Root implements I {}\n',
      'd.ts': "import { Root as R } from './base.js';\nexport class D extends R {}\nexport const r: R = new D();\n",
    });
    const file = join(p.src, 'd.ts');
    const h = await hierarchy(p.tsconfig, at(file, 'R ='));
    expect(supers(h)).toEqual(['I(interface,implements,d1)']);
    expect(subs(h)).toEqual(['D']);
  });
});

describe('typeHierarchy: anonymous default-class ancestors', () => {
  it('does not fail the request, and does not list the nameless class, but still reports its named ancestors', async () => {
    const p = tmpProject({
      'base.ts': 'export class Root {}\nexport default class extends Root {}\n',
      'plain.ts': 'export default class {}\n',
      'd.ts': "import Base from './base.js';\nimport Plain from './plain.js';\nexport class D extends Base {}\nexport class E extends Plain {}\n",
    });
    const file = join(p.src, 'd.ts');
    const d = await hierarchy(p.tsconfig, at(file, 'D extends'));
    expect(supers(d)).toEqual(['Root(class,extends,d2)']);
    const e = await hierarchy(p.tsconfig, at(file, 'E extends'));
    expect(supers(e)).toEqual([]);
  });
});

describe('typeHierarchy: targets without a hierarchy are refused', () => {
  const SRC = [
    'export class Box {',
    '  size = 1;',
    '  constructor() {}',
    '  open(): void {}',
    '}',
    'export enum Color { Red }',
    'export function pick<Item extends new () => Box>(x: Item) { return x; }',
    'export function plain(): void {}',
    'export const count = 1;',
    'export const made = new Box();',
    'export const loose = (class {}) as any;',
    'export namespace Space { export const q = 1; }',
    '',
  ].join('\n');

  it.each([
    ['a method', 'open'],
    ['a property', 'size'],
    ['the `constructor` keyword', 'constructor'],
    ['an enum', 'Color'],
    ['an enum member', 'Red'],
    ['a type parameter, even one constrained to a constructor', 'Item'],
    ['a plain function', 'plain'],
    ['a plain value', 'count'],
    ['an instance', 'made'],
    ['a class expression typed as any', 'loose'],
    ['a namespace', 'Space'],
  ])('%s: InvalidArgument pointing to find_implementations', async (_label, needle) => {
    const p = tmpProject({ 'x.ts': SRC });
    const file = join(p.src, 'x.ts');
    const err = (await hierarchy(p.tsconfig, at(file, needle)).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('InvalidArgument');
    expect(err.message).toContain(`"${needle}" at `);
    expect(err.message).toMatch(/find_implementations/);
    expect(err.message).not.toMatch(/not a type/);
  });
});

describe('typeHierarchy: constructible values, type aliases and anonymous classes are accepted', () => {
  const V = [
    'export class Base {}',
    'export const box = { Base };',
    'export const cast = (class {}) as typeof Base;',
    'export function make(ctor?: typeof Base) { return 1; }',
    'export type Alias = { a: number };',
    '',
  ].join('\n');
  const ANON = 'export default class {}\n';

  it.each([
    ['a shorthand `{ Base }`', 'Base }'],
    ['`(class {}) as T`', 'cast'],
    ['a nullable constructor value', 'ctor'],
    ['a type alias', 'Alias'],
  ])('%s is answered', async (_label, needle) => {
    const p = tmpProject({ 'v.ts': V });
    const file = join(p.src, 'v.ts');
    const target = needle === 'Base }' ? at(file, 'Base', 3) : at(file, needle);
    await expect(hierarchy(p.tsconfig, target)).resolves.toHaveProperty('supers');
  });

  // `class` is reserved, so `line`+`text` cannot name it: asked by raw position.
  it('an anonymous default class, which has no symbol, is answered', async () => {
    const p = tmpProject({ 'anon.ts': ANON });
    const file = join(p.src, 'anon.ts');
    await expect(hierarchy(p.tsconfig, { file, position: ANON.indexOf('class') })).resolves.toHaveProperty('supers');
  });
});

describe('typeHierarchy: subs across projects', () => {
  it('merges subclasses from every project that sees the file', async () => {
    const dir = mkdtempSync(join(resolve('test/fixtures'), '.tmp-hier-'));
    scratch.push(dir);
    const options = '"compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true, "composite": true }';
    writeFileSync(join(dir, 'tsconfig.json'), '{ "files": [], "references": [{ "path": "./tsconfig.a.json" }, { "path": "./tsconfig.b.json" }] }');
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'src', 'root.ts'), 'export class Root {}\n');
    for (const [name, cls] of [['a', 'FromA'], ['b', 'FromB']] as const) {
      writeFileSync(join(dir, `tsconfig.${name}.json`), `{ ${options}, "files": ["src/root.ts", "src/${name}.ts"] }`);
      writeFileSync(join(dir, 'src', `${name}.ts`), `import { Root } from './root.js';\nexport class ${cls} extends Root {}\n`);
    }
    const file = join(dir, 'src', 'root.ts');
    const h = await hierarchy(join(dir, 'tsconfig.json'), at(file, 'Root'));
    expect(subs(h)).toEqual(['FromA', 'FromB']);
    expect((h as Hier & { projects: string[] }).projects).toHaveLength(2);
  });
});


describe('typeHierarchy: semantic class-value heritage', () => {
  it.each(['K =', 'Inner extends', 'K {}', 'ctor'])('resolves bound, internal, usage and nullable constructor identity at %s', async (needle) => {
    const p = tmpProject({ 'v.ts': 'export interface I {}\nexport class Base implements I {}\nexport const K = class Inner extends Base {};\nexport class D extends K {}\nexport function f(ctor?: typeof K) {}\n' });
    const file = join(p.src, 'v.ts');
    const h = await hierarchy(p.tsconfig, at(file, needle));
    expect(supers(h)).toEqual(['Base(class,extends,d1)', 'I(interface,implements,d2)']);
    expect(subs(h)).toEqual(['D']);
  });

  it('finds transitive descendants through class values, excludes import bindings, and reports bound names once', async () => {
    const p = tmpProject({
      'base.ts': 'export class Base {}\nexport const K = (class Inner extends Base {});\nexport class D extends K {}\nexport const Anon = class extends Base {};\nexport class Leaf extends Anon {}\nexport default class extends Base {}\n',
      'use.ts': "import { Base as B } from './base.js';\nexport class E extends B {}\n",
    });
    const h = await hierarchy(p.tsconfig, at(join(p.src, 'use.ts'), 'B }'));
    expect(subs(h)).toEqual(['Anon', 'D', 'E', 'K', 'Leaf', 'export default class extends Base {}']);
    expect(h.subs.total).toBe(6);
    const k = h.subs.items.find(s => s.text === 'K')!;
    expect(k.kind).toBe('class');
    expect(supers(await hierarchy(p.tsconfig, at(join(p.src, 'base.ts'), 'Leaf extends')))).toEqual(['Base(class,extends,d2)']);
    expect(supers(await hierarchy(p.tsconfig, at(join(p.src, 'base.ts'), 'D extends')))).toEqual(['Inner(class,extends,d1)', 'Base(class,extends,d2)']);
  });

  it.each(['class Inner', 'class extends'])('raw %s node has ancestry and never lists itself', async (needle) => {
    const text = 'export class Base {}\nexport const K = class Inner extends Base {};\nexport class D extends K {}\nexport default class extends Base {}\n';
    const p = tmpProject({ 'v.ts': text });
    const h = await hierarchy(p.tsconfig, { file: join(p.src, 'v.ts'), position: text.indexOf(needle) });
    expect(supers(h)).toEqual(['Base(class,extends,d1)']);
    expect(subs(h)).toEqual(needle === 'class Inner' ? ['D'] : []);
  });
});
