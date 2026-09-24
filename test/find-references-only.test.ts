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

type Refs = { items: { file: string; line: number; w?: true }[]; total: number };
const where = (r: Refs) => r.items.map((i) => `${basename(i.file)}:${i.line}`).sort();

describe('find_references `only`', () => {
  it('flags write accesses with w:true, and only:"writes" keeps exactly those (initializer and assignment, not the read)', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', oop);
    const all = (await sup.request('ws_1', { kind: 'findReferences', ...at(shapes, 'name') })) as Refs;
    expect(all.total).toBe(3); // `name = 'base'`, `b.name = 'renamed'`, `const n = b.name`
    expect(all.items.filter((i) => i.w).length).toBe(2);
    const writes = (await sup.request('ws_1', { kind: 'findReferences', ...at(shapes, 'name'), only: 'writes' })) as Refs;
    expect(where(writes)).toEqual([`shapes.ts:${at(shapes, 'name').line}`, `use.ts:${at(use, 'name').line}`].sort());
    expect(writes.total).toBe(2);
  });

  it('only:"writes" is TypeScript\'s isWriteAccess verbatim: declarations, import specifiers and parameters count, and the totals are post-filter', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', oop);
    const base = (await sup.request('ws_1', { kind: 'findReferences', ...at(shapes, 'Base'), only: 'writes' })) as Refs;
    // the class declaration and the import specifier are "writes"; the `extends`, annotation and `new` uses are not
    expect(where(base)).toEqual([`shapes.ts:${at(shapes, 'Base').line}`, `use.ts:${at(use, 'Base').line}`].sort());
    expect(base.items.every((i) => i.w === true)).toBe(true);
    expect(base.total).toBe(2);
    const param = (await sup.request('ws_1', { kind: 'findReferences', ...at(use, 'b'), only: 'writes' })) as Refs;
    expect(where(param)).toEqual([`use.ts:${at(use, 'b').line}`]); // the parameter declaration, not its reads or `b.name = ...`
    expect(param.items[0]!.w).toBe(true);
  });

  it('only:"type-positions" keeps annotations, heritage and `new`, and drops the declaration and the import', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', oop);
    const r = (await sup.request('ws_1', { kind: 'findReferences', ...at(shapes, 'Base'), only: 'type-positions' })) as Refs;
    expect(where(r)).toEqual(
      [
        `shapes.ts:${at(shapes, 'Base', 2).line}`, // class Derived extends Base
        `use.ts:${at(use, 'Base', 2).line}`, // use(b: Base)
        `use.ts:${at(use, 'Base', 3).line}`, // new Base()
      ].sort(),
    );
    expect(r.total).toBe(3);
  });

  it('an unknown `only` is an InvalidArgument, not a silent unfiltered answer', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', oop);
    const err = (await sup
      .request('ws_1', { kind: 'findReferences', ...at(shapes, 'Base'), only: 'everything' })
      .catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('InvalidArgument');
  });
});

// What TypeScript itself calls a write access. The point is to catch a TS-version regression in
// these verdicts, not to define them: `w` is TS's `isWriteAccess`, passed through.
describe('write-side classification (TypeScript verdicts, pinned)', () => {
  let root: string;
  let file: string;
  beforeAll(() => {
    root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-writes-'));
    mkdirSync(join(root, 'src'));
    writeFileSync(
      join(root, 'tsconfig.json'),
      '{ "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }, "include": ["src"] }',
    );
    file = join(root, 'src/w.ts').replace(/\\/g, '/');
    writeFileSync(
      file,
      ['export let x = 0;', 'x++;', 'x += 1;', '[x] = [1];', '({ x } = { x: 2 });', 'for (x of [1, 2]) {}', 'const r = x;', ''].join('\n'),
    );
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it.each([
    ['the initialised declaration', 1, true],
    ['a postfix increment `x++`', 2, true],
    ['a compound assignment `x += 1`', 3, true],
    ['an array destructuring assignment `[x] = ...`', 4, true],
    ['an object destructuring assignment `({ x } = ...)`', 5, true],
    ['a `for (x of ...)` head', 6, true],
    ['a plain read', 7, false],
  ])('%s (line %i) is w:%s', async (_label, line, isWrite) => {
    sup = new Supervisor();
    await sup.spawn('ws_1', join(root, 'tsconfig.json'));
    const r = (await sup.request('ws_1', { kind: 'findReferences', file, line: 1, text: 'x' })) as Refs;
    const onLine = r.items.filter((i) => i.line === line);
    expect(onLine.length).toBeGreaterThan(0);
    expect(onLine.some((i) => i.w === true)).toBe(isWrite);
  });
});
