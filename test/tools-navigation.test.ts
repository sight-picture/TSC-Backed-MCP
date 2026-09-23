import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { findImplementationsTool } from '../src/tools/find-implementations.js';
import { at } from './helpers/at.js';

// The oop fixture is read in place (read tools write nothing), through the registered descriptors.
const oopTsconfig = resolve('test/fixtures/oop/tsconfig.json');
const shapes = resolve('test/fixtures/oop/src/shapes.ts');

let rt: Runtime;
beforeEach(async () => {
  rt = new Runtime(createApplyIo);
  await rt.load(oopTsconfig);
});
afterEach(() => rt.dispose());

type Grouped = {
  results: Record<string, { line: number; text: string; src: string; kind?: string }[]>;
  total: number;
  projects?: string[];
};

describe('find_implementations (agent-facing)', () => {
  it('answers grouped by relative file with the compiler kind on each hit, and the projects consulted', async () => {
    const a = at(shapes, 'Shape');
    const r = (await findImplementationsTool.run(rt, { file: 'src/shapes.ts', line: a.line, text: a.text })) as Grouped;
    expect(Object.keys(r.results)).toEqual(['src/shapes.ts']);
    expect(r.results['src/shapes.ts']!.map((h) => h.text)).toEqual(['Base', 'Derived', 'Leaf']);
    expect(r.results['src/shapes.ts']![0]).toMatchObject({ kind: 'class', src: 'export class Base implements Shape {' });
    expect(r.total).toBe(3);
    expect(r.projects).toEqual(['tsconfig.json']);
  });
});
