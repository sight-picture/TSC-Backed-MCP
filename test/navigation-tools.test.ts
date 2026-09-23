import { afterEach, describe, expect, it } from 'vitest';
import { basename, resolve } from 'node:path';
import { Supervisor } from '../src/host/supervisor.js';
import { at } from './helpers/at.js';

const oop = resolve('test/fixtures/oop/tsconfig.json');
const shapes = resolve('test/fixtures/oop/src/shapes.ts');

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
