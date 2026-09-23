import { afterEach, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { Supervisor } from '../src/host/supervisor.js';
import { at } from './helpers/at.js';

const oop = resolve('test/fixtures/oop/tsconfig.json');
const hier = resolve('test/fixtures/oop/src/hier.ts');

let sup: Supervisor;
const scratch: string[] = [];
afterEach(() => {
  sup?.killAll();
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

type Ref = { name?: string; text: string; kind: string; file: string; line: number; rel?: string; depth?: number };
type Hier = { supers: Ref[]; subs: { items: Ref[]; total: number } };

async function hierarchy(tsconfig: string, extra: Record<string, unknown>): Promise<Hier> {
  sup = new Supervisor();
  await sup.spawn('ws_1', tsconfig);
  return (await sup.request('ws_1', { kind: 'typeHierarchy', ...extra })) as Hier;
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
