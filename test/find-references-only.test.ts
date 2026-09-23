import { afterEach, describe, expect, it } from 'vitest';
import { basename, resolve } from 'node:path';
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
