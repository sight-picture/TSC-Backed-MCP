import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { findImplementationsTool } from '../src/tools/find-implementations.js';
import { gotoTypeDefinitionTool } from '../src/tools/goto-type-definition.js';
import { symbolInfoTool } from '../src/tools/symbol-info.js';
import { at } from './helpers/at.js';

// The oop fixture is read in place (read tools write nothing), through the registered descriptors.
const oopTsconfig = resolve('test/fixtures/oop/tsconfig.json');
const shapes = resolve('test/fixtures/oop/src/shapes.ts');
const use = resolve('test/fixtures/oop/src/use.ts');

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

describe('goto_type_definition (agent-facing)', () => {
  it('answers grouped by relative file, like goto_definition', async () => {
    const a = at(use, 'b: Base');
    const r = (await gotoTypeDefinitionTool.run(rt, { file: 'src/use.ts', line: a.line, text: a.text })) as Grouped;
    expect(Object.keys(r.results)).toEqual(['src/shapes.ts']);
    expect(r.results['src/shapes.ts']![0]).toMatchObject({ text: 'Base', kind: 'class' });
  });
});

describe('symbol_info (agent-facing)', () => {
  it('one call answers "what is this": relative declaredAt, compact, no empty fields', async () => {
    const a = at(use, 'greet');
    const r = (await symbolInfoTool.run(rt, { file: 'src/use.ts', line: a.line, text: a.text })) as Record<string, unknown>;
    expect(r).toMatchObject({
      name: 'greet',
      kind: 'method',
      type: '() => string',
      signatures: ['(): string'],
      declaredAt: { file: 'src/shapes.ts', text: 'greet' },
    });
    expect(r).not.toHaveProperty('doc'); // empty documentation is omitted
    expect(r).not.toHaveProperty('queriedFileExternal');
  });

  it('a value without signatures omits the field', async () => {
    const a = at(use, 'n: string');
    const r = (await symbolInfoTool.run(rt, { file: 'src/use.ts', line: a.line, text: a.text })) as Record<string, unknown>;
    expect(r).not.toHaveProperty('signatures');
  });
});
