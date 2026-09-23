import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';
import { at } from './helpers/at.js';

const oop = resolve('test/fixtures/oop/tsconfig.json');
const shapes = resolve('test/fixtures/oop/src/shapes.ts');
const use = resolve('test/fixtures/oop/src/use.ts');

let sup: Supervisor;
afterEach(() => sup?.killAll());

type Item = { file: string; line: number; text: string; kind?: string };
type Hits = { items: Item[]; total: number };
const where = (h: Hits) => h.items.map((i) => `${basename(i.file)}:${i.line}`).sort();
async function ask(kind: string, extra: Record<string, unknown>): Promise<Hits> {
  sup ??= new Supervisor();
  if (!sup.has('ws_1')) await sup.spawn('ws_1', oop);
  return (await sup.request('ws_1', { kind, ...extra })) as Hits;
}

describe('findImplementations', () => {
  it('an interface: implementing classes, transitively, and NOT the contextually-typed `new` expression', async () => {
    const r = await ask('findImplementations', at(shapes, 'Shape'));
    expect(where(r)).toEqual(
      [`shapes.ts:${at(shapes, 'Base').line}`, `shapes.ts:${at(shapes, 'Derived').line}`, `shapes.ts:${at(shapes, 'Leaf').line}`].sort(),
    );
    expect(r.total).toBe(3);
    expect(r.items.every((i) => i.kind === 'class')).toBe(true);
  });

  it('an overridden method: the overrides, without the queried declaration itself', async () => {
    const r = await ask('findImplementations', at(shapes, 'greet'));
    expect(where(r)).toEqual([`shapes.ts:${at(shapes, 'greet', 2).line}`]);
  });

  it('a class: its transitive subclasses, not itself', async () => {
    const r = await ask('findImplementations', at(shapes, 'Base'));
    expect(where(r)).toEqual([`shapes.ts:${at(shapes, 'Derived').line}`, `shapes.ts:${at(shapes, 'Leaf').line}`].sort());
  });

  it('an abstract class: the concrete subclass', async () => {
    const r = await ask('findImplementations', at(shapes, 'Abs'));
    expect(where(r)).toEqual([`shapes.ts:${at(shapes, 'Impl').line}`]);
  });

  it('a keyword has nothing to implement: an empty answer, not an error', async () => {
    const r = await ask('findImplementations', at(shapes, 'return'));
    expect(r.total).toBe(0);
    expect(r.items).toEqual([]);
  });
});

type Info = {
  at: { line: number; character: number };
  name: string;
  kind: string;
  type: string;
  signatures: string[];
  doc: string;
  declaredAt?: { file: string; line: number; text: string };
};
const info = async (extra: Record<string, unknown>) => (await ask('symbolInfo', extra)) as unknown as Info;

describe('gotoTypeDefinition', () => {
  it('goes from a value to the declaration of its TYPE (a parameter `b: Base` → class Base)', async () => {
    const r = await ask('gotoTypeDefinition', at(use, 'b: Base'));
    expect(where(r)).toEqual([`shapes.ts:${at(shapes, 'Base').line}`]);
  });

  it('a keyword has no type definition: an empty answer', async () => {
    const r = await ask('gotoTypeDefinition', at(shapes, 'return'));
    expect(r.total).toBe(0);
  });
});

describe('symbolInfo', () => {
  it('a method: kind, type, call signatures, and where it is declared', async () => {
    const r = await info(at(use, 'greet'));
    expect(r).toMatchObject({ name: 'greet', kind: 'method', type: '() => string', signatures: ['(): string'], doc: '' });
    expect(r.declaredAt).toMatchObject({ text: 'greet', line: at(shapes, 'greet').line });
    expect(r.declaredAt!.file.replace(/\\/g, '/')).toMatch(/oop\/src\/shapes\.ts$/);
  });

  it('a class: its construct signatures stand in for call signatures', async () => {
    const r = await info(at(shapes, 'Base')); // the class declaration itself (in use.ts every `Base` is an import alias)
    expect(r).toMatchObject({ name: 'Base', kind: 'class', type: 'typeof Base', signatures: ['(): Base'] });
  });

  it('a plain value has a type and no signatures', async () => {
    const r = await info(at(use, 'n: string'));
    expect(r).toMatchObject({ name: 'n', kind: 'const', type: 'string', signatures: [] });
  });

  it('echoes where the position landed', async () => {
    const r = await info(at(use, 'greet'));
    expect(r.at.line).toBe(at(use, 'greet').line);
  });

  it('a keyword is a NoSymbol error with a hint, not an empty object', async () => {
    const err = (await ask('symbolInfo', at(shapes, 'export')).catch((e: unknown) => e)) as unknown as WorkerRemoteError;
    expect(err.code).toBe('NoSymbol');
    expect(err.message).toMatch(/no symbol/i);
  });
});

describe('symbolInfo on type-only symbols', () => {
  it('an interface reports its declared type, never the error type "any"', async () => {
    const r = await info(at(shapes, 'Shape'));
    expect(r).toMatchObject({ name: 'Shape', kind: 'interface', type: 'Shape', signatures: [] });
  });

  describe('a type alias', () => {
    let root: string;
    let file: string;
    beforeAll(() => {
      root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-alias-'));
      mkdirSync(join(root, 'src'));
      writeFileSync(
        join(root, 'tsconfig.json'),
        '{ "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }, "include": ["src"] }',
      );
      file = join(root, 'src/alias.ts').replace(/\\/g, '/');
      writeFileSync(file, ['export type Pair = { left: number; right: string };', ''].join('\n'));
    });
    afterAll(() => rmSync(root, { recursive: true, force: true }));

    it('reports the alias as its declared type (TypeScript prints the alias name), never the error type "any"', async () => {
      sup = new Supervisor();
      await sup.spawn('ws_1', join(root, 'tsconfig.json'));
      const r = (await sup.request('ws_1', { kind: 'symbolInfo', ...at(file, 'Pair') })) as unknown as Info;
      expect(r).toMatchObject({ name: 'Pair', kind: 'type', type: 'Pair', signatures: [] });
    });
  });
});
