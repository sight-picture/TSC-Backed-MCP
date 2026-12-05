import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { Supervisor } from '../src/host/supervisor.js';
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

  // A non-type target has no roots, so only the position-inside-span check drops the queried
  // declaration itself: it must hold under a case-variant spelling too.
  it('asked at a method declaration through an upper-cased path: the same answer as the canonical path', async () => {
    const shapes = resolve('test/fixtures/oop/src/shapes.ts');
    const canonical = await hierarchy(oop, at(shapes, 'greet'));
    sup!.killAll();
    const variant = await hierarchy(oop, { ...at(shapes, 'greet'), file: shapes.toUpperCase().replace(/\.TS$/, '.ts') });
    expect(variant.subs.items.map((s) => `${s.text}:${s.line}`)).toEqual(canonical.subs.items.map((s) => `${s.text}:${s.line}`));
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
