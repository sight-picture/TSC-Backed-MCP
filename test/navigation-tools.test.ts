import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join, resolve } from 'node:path';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';
import { isDeclarationName } from '../src/worker/handlers/navigation.js';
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

  it('a reserved word is refused as SymbolNotOnLine, not answered about the adjacent declaration', async () => {
    const err = (await ask('findImplementations', at(shapes, 'return')).catch((e: unknown) => e)) as unknown as WorkerRemoteError;
    expect(err.code).toBe('SymbolNotOnLine');
    expect(err.message).toMatch(/"return" is a reserved word/);
  });

  // Members whose names are not identifier-shaped are declarations all the same; only expression
  // hits (`[new Impl()]`, an object literal) are dropped.
  describe('non-identifier member names', () => {
    let root: string;
    let file: string;
    let text: string;
    const LINES = [
      "export interface Api { 'kebab-name'(): void; 42(): void; plain(): void; }",
      'export class Impl implements Api {',
      "  'kebab-name'(): void {}",
      '  42(): void {}',
      '  plain(): void {}',
      '}',
      'export const list: Api[] = [new Impl()];',
      "export const lit: Api = { 'kebab-name'() {}, 42() {}, plain() {} };",
      '',
    ];
    beforeAll(() => {
      root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-impl-names-'));
      mkdirSync(join(root, 'src'));
      writeFileSync(
        join(root, 'tsconfig.json'),
        '{ "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }, "include": ["src"] }',
      );
      file = join(root, 'src/api.ts').replace(/\\/g, '/');
      text = LINES.join('\n');
      writeFileSync(file, text);
    });
    afterAll(() => rmSync(root, { recursive: true, force: true }));

    const implsAt = async (needle: string): Promise<Hits> => {
      sup = new Supervisor();
      await sup.spawn('ws_1', join(root, 'tsconfig.json'));
      return (await sup.request('ws_1', { kind: 'findImplementations', file, position: text.indexOf(needle) })) as Hits;
    };
    const lines = (h: Hits) => h.items.map((i) => i.line).sort((a, b) => a - b);

    it('a quoted, non-identifier member name: the class and object-literal members are returned', async () => {
      const r = await implsAt("kebab-name'():");
      expect(lines(r)).toEqual([3, 8]);
      expect(r.items.every((i) => i.text === 'kebab-name' && i.kind === 'method')).toBe(true);
    });

    it('a numeric member name: the implementing members are returned', async () => {
      const r = await implsAt('42():');
      expect(lines(r)).toEqual([4, 8]);
    });

    it('the interface itself: the class, and still NOT the `[new Impl()]` or object-literal expressions', async () => {
      const r = await implsAt('Api {');
      expect(r.items.map((i) => `${i.line}:${i.text}`)).toEqual(['2:Impl']);
      expect(r.total).toBe(1);
    });

    it('type hierarchy keeps quoted and numeric declarations and excludes expressions', async () => {
      sup = new Supervisor();
      await sup.spawn('ws_1', join(root, 'tsconfig.json'));
      const subsAt = async (needle: string) => {
        const result = (await sup.request('ws_1', { kind: 'typeHierarchy', file, position: text.indexOf(needle) })) as { subs: Hits };
        return result.subs;
      };
      const quoted = await subsAt("kebab-name'():");
      const numeric = await subsAt('42():');
      const api = await subsAt('Api {');

      expect.soft(quoted.items.map((i) => `${i.line}:${i.text}:${i.kind}`).sort()).toEqual([
        '3:kebab-name:method',
        '8:kebab-name:method',
      ]);
      expect.soft(numeric.items.map((i) => `${i.line}:${i.text}`).sort()).toEqual(['4:42', '8:42']);
      expect(api.items.map((i) => `${i.line}:${i.text}`)).toEqual(['2:Impl']);
      expect(api.total).toBe(1);
    });
  });
});

// TypeScript 5.6-6.0 report no implementation for a computed-name member (verified on the matrix
// versions), so the computed arm of the predicate is pinned on the syntax tree directly.
describe('isDeclarationName', () => {
  const ts = createRequire(import.meta.url)(resolve('test/fixtures/node_modules/typescript'));
  const src = [
    'const k = "dyn";',
    'class C { [k]() {} ["q-r"]() {} \'s-t\'() {} 7() {} plain() {} }',
    'const xs = [new C()];',
    'const o = { m() {} };',
  ].join('\n');
  const sf = ts.createSourceFile('/x.ts', src, ts.ScriptTarget.ES2022, true);
  const yes = (needle: string, delta = 0) => expect(isDeclarationName(ts, sf, src.indexOf(needle) + delta), needle).toBe(true);
  const no = (needle: string, delta = 0) => expect(isDeclarationName(ts, sf, src.indexOf(needle) + delta), needle).toBe(false);

  it('identifier, quoted, numeric and computed member names are declaration names', () => {
    yes('C {');
    yes('plain');
    yes("'s-t'");
    yes('7()');
    yes('[k]'); // the computed name, from its `[`
    yes('[k]', 1); // ... or from its key expression
    yes('["q-r"]', 1);
  });

  it('expressions are not: an array of `new`, an object literal, a `new` expression', () => {
    no('[new C()]');
    no('new C()');
    no('{ m() {} }');
    no('"dyn"'); // an initializer is a value, not a name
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

  it('a reserved word is refused as SymbolNotOnLine', async () => {
    const err = (await ask('gotoTypeDefinition', at(shapes, 'return')).catch((e: unknown) => e)) as unknown as WorkerRemoteError;
    expect(err.code).toBe('SymbolNotOnLine');
  });
});

describe('symbolInfo', () => {
  it('a method: kind, type, call signatures, and where it is declared', async () => {
    const r = await info(at(use, 'greet'));
    expect(r).toMatchObject({ name: 'greet', kind: 'method', type: '() => string', signatures: ['(): string'], doc: '' });
    expect(r.declaredAt).toMatchObject({ text: 'greet', line: at(shapes, 'greet').line });
    expect(r.declaredAt!.file.replace(/\\/g, '/')).toMatch(/oop\/src\/shapes\.ts$/);
  });

  it('a class: its construct signatures stand in for call signatures, written as `new`', async () => {
    const r = await info(at(shapes, 'Base')); // the class declaration itself (in use.ts every `Base` is an import alias)
    expect(r).toMatchObject({ name: 'Base', kind: 'class', type: 'typeof Base', signatures: ['new (): Base'] });
  });

  it('a plain value has a type and no signatures', async () => {
    const r = await info(at(use, 'n: string'));
    expect(r).toMatchObject({ name: 'n', kind: 'const', type: 'string', signatures: [] });
  });

  it('echoes where the position landed', async () => {
    const r = await info(at(use, 'greet'));
    expect(r.at.line).toBe(at(use, 'greet').line);
  });

  it('a reserved word is refused as SymbolNotOnLine, never reported as the symbol name', async () => {
    const err = (await ask('symbolInfo', at(shapes, 'export')).catch((e: unknown) => e)) as unknown as WorkerRemoteError;
    expect(err.code).toBe('SymbolNotOnLine');
    expect(err.message).toMatch(/"export" is a reserved word, not a symbol; identifiers on line 1: Shape$/);
  });

  it('an addressable keyword with no quick info (contextual `abstract`) is a NoSymbol error with a hint, not an empty object', async () => {
    const err = (await ask('symbolInfo', at(shapes, 'abstract class')).catch((e: unknown) => e)) as unknown as WorkerRemoteError;
    expect(err.code).toBe('NoSymbol');
    expect(err.message).toMatch(/no symbol/i);
  });
});

describe('symbolInfo on overloads, generics and default exports', () => {
  let root: string;
  let main: string;
  let widget: string;
  let text: string;
  beforeAll(() => {
    root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-info-sigs-'));
    mkdirSync(join(root, 'src'));
    writeFileSync(
      join(root, 'tsconfig.json'),
      '{ "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }, "include": ["src"] }',
    );
    main = join(root, 'src/main.ts').replace(/\\/g, '/');
    widget = join(root, 'src/widget.ts').replace(/\\/g, '/');
    text = [
      'export function over(a: string): string;',
      'export function over(a: number): number;',
      'export function over(a: string | number): string | number { return a; }',
      'export function ident<T>(x: T): T { return x; }',
      'export class Generic<T> { value?: T; }',
      'export default function main(): void {}',
      '',
    ].join('\n');
    writeFileSync(main, text);
    writeFileSync(widget, 'export default class Widget { size = 1; }\n');
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const infoAt = async (file: string, needle: string): Promise<Info> => {
    sup = new Supervisor();
    await sup.spawn('ws_1', join(root, 'tsconfig.json'));
    return (await sup.request('ws_1', { kind: 'symbolInfo', ...at(file, needle) })) as unknown as Info;
  };

  it('an overloaded function: no `type` restating the overloads, one `signatures` entry per overload', async () => {
    const r = await infoAt(main, 'over(a: string): string;');
    expect(r).toMatchObject({ name: 'over', kind: 'function', type: '', signatures: ['(a: string): string', '(a: number): number'] });
  });

  it('a generic function keeps its type, with the type parameter in both forms', async () => {
    const r = await infoAt(main, 'ident');
    expect(r).toMatchObject({ name: 'ident', type: '<T>(x: T) => T', signatures: ['<T>(x: T): T'] });
  });

  it('a generic class: a `new` construct signature carrying the type parameter', async () => {
    const r = await infoAt(main, 'Generic');
    expect(r).toMatchObject({ name: 'Generic', kind: 'class', signatures: ['new <T>(): Generic<T>'] });
  });

  it('a named default-export function is named by its identifier, never `default`', async () => {
    const r = await infoAt(main, 'main');
    expect(r).toMatchObject({ name: 'main', kind: 'function', type: '() => void', signatures: ['(): void'] });
  });

  it('a named default-export class is named by its identifier, never `default`', async () => {
    const r = await infoAt(widget, 'Widget');
    expect(r).toMatchObject({ name: 'Widget', kind: 'class', signatures: ['new (): Widget'] });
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

    // At a use site the identifier is bound by an import: the answer is the imported symbol's type,
    // while `name` stays what the agent asked about (the local name of a renaming import).
    it('through a renaming import: the aliased declared type, the local name', async () => {
      const use2 = join(root, 'src/use2.ts').replace(/\\/g, '/');
      writeFileSync(use2, "import type { Pair as P } from './alias';\nexport const p: P = { left: 1, right: 'r' };\n");
      sup = new Supervisor();
      await sup.spawn('ws_1', join(root, 'tsconfig.json'));
      const r = (await sup.request('ws_1', { kind: 'symbolInfo', ...at(use2, 'P =') })) as unknown as Info;
      expect(r).toMatchObject({ name: 'P', type: 'Pair' });
    });

    it('an import the compiler cannot resolve still answers (the alias itself), never a symbol named "unknown"', async () => {
      const use3 = join(root, 'src/use3.ts').replace(/\\/g, '/');
      writeFileSync(use3, "import { Missing } from './nope';\nexport const m = Missing;\n");
      sup = new Supervisor();
      await sup.spawn('ws_1', join(root, 'tsconfig.json'));
      const r = (await sup.request('ws_1', { kind: 'symbolInfo', ...at(use3, 'Missing;') })) as unknown as Info;
      expect(r.name).toBe('Missing');
    });
  });
});

type Chain = { at: { line: number; character: number }; chain: { name: string; kind: string; line: number; endLine: number }[] };

describe('enclosingSymbol', () => {
  it('a line inside a class member: the class then the member', async () => {
    sup ??= new Supervisor();
    if (!sup.has('ws_1')) await sup.spawn('ws_1', oop);
    const r = (await sup.request('ws_1', { kind: 'enclosingSymbol', file: shapes, line: at(shapes, "name = 'base'").line })) as unknown as Chain;
    expect(r.chain.map((c) => c.name)).toEqual(['Base', 'name']);
  });

  it('with `text`, the chain is taken at that token, not at the start of the line', async () => {
    sup ??= new Supervisor();
    if (!sup.has('ws_1')) await sup.spawn('ws_1', oop);
    // `run(): void {}` sits inside class Impl; `Impl` itself is on the line above
    const a = at(shapes, 'run', 2);
    const r = (await sup.request('ws_1', { kind: 'enclosingSymbol', file: shapes, line: a.line, text: 'run' })) as unknown as Chain;
    expect(r.chain.map((c) => c.name)).toEqual(['Impl', 'run']);
  });

  it('a line beyond the file is LineOutOfRange', async () => {
    sup ??= new Supervisor();
    if (!sup.has('ws_1')) await sup.spawn('ws_1', oop);
    const err = (await sup.request('ws_1', { kind: 'enclosingSymbol', file: shapes, line: 999 }).catch((e: unknown) => e)) as { code: string };
    expect(err.code).toBe('LineOutOfRange');
  });

  describe('at any position on a line', () => {
    let root: string;
    let file: string;
    const LINES = [
      'export default class {', // 1: anonymous class
      '  m() {}', // 2
      '}', // 3
      'export const f = () => { return 1; };', // 4: arrow assigned to a variable
      'class One { p() {} q() {} }', // 5: several symbols on one line
      'class Two {', // 6
      '   ', // 7: whitespace-only line inside a class body
      '', // 8: blank line inside a class body
      '  // note', // 9: comment line inside a class body
      '  x = 1;', // 10
      '}', // 11
      '', // 12: end of file
    ];
    const chainAt = async (line: number, text?: string): Promise<Chain> => {
      sup ??= new Supervisor();
      if (!sup.has('ws_1')) await sup.spawn('ws_1', join(root, 'tsconfig.json'));
      return (await sup.request('ws_1', { kind: 'enclosingSymbol', file, line, ...(text ? { text } : {}) })) as unknown as Chain;
    };
    const names = async (line: number, text?: string) => (await chainAt(line, text)).chain.map((c) => c.name);

    beforeAll(() => {
      root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-enclosing-'));
      mkdirSync(join(root, 'src'));
      writeFileSync(
        join(root, 'tsconfig.json'),
        '{ "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }, "include": ["src"] }',
      );
      file = join(root, 'src/enc.ts').replace(/\\/g, '/');
      writeFileSync(file, LINES.join('\n'));
    });
    afterAll(() => rmSync(root, { recursive: true, force: true }));

    it('an anonymous class still yields a named chain to its member', async () => {
      const chain = await names(2);
      expect(chain).toHaveLength(2);
      expect(chain.every((n) => typeof n === 'string' && n.length > 0)).toBe(true);
      expect(chain[1]).toBe('m');
    });

    it('an arrow function assigned to a variable is reported under the variable', async () => {
      expect((await names(4))[0]).toBe('f');
    });

    it('a multi-symbol line: without `text` the enclosing type only, with `text` the exact member', async () => {
      expect(await names(5)).toEqual(['One']);
      expect(await names(5, 'p')).toEqual(['One', 'p']);
      expect(await names(5, 'q')).toEqual(['One', 'q']);
    });

    it('whitespace-only, blank and comment lines inside a class body are inside that class', async () => {
      expect(await names(7)).toEqual(['Two']);
      expect(await names(8)).toEqual(['Two']);
      expect(await names(9)).toEqual(['Two']);
      expect(await names(10)).toEqual(['Two', 'x']);
    });

    it('the empty last line of the file has an empty chain, not an error', async () => {
      expect(await names(12)).toEqual([]);
    });

    it('`text` that is not on the line is SymbolNotOnLine, not an empty answer', async () => {
      sup ??= new Supervisor();
      if (!sup.has('ws_1')) await sup.spawn('ws_1', join(root, 'tsconfig.json'));
      const err = (await sup.request('ws_1', { kind: 'enclosingSymbol', file, line: 5, text: 'nope' }).catch((e: unknown) => e)) as { code: string };
      expect(err.code).toBe('SymbolNotOnLine');
    });
  });
});
