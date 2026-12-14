import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { callersCalleesTool } from '../src/tools/callers-callees.js';
import { enclosingSymbolTool } from '../src/tools/enclosing-symbol.js';
import { findImplementationsTool } from '../src/tools/find-implementations.js';
import { getSyntaxTreeTool } from '../src/tools/get-syntax-tree.js';
import { gotoTypeDefinitionTool } from '../src/tools/goto-type-definition.js';
import { symbolInfoTool } from '../src/tools/symbol-info.js';
import { symbolSearchTool } from '../src/tools/symbol-search.js';
import { typeHierarchyTool } from '../src/tools/type-hierarchy.js';
import { at } from './helpers/at.js';

// The oop fixture is read in place (read tools write nothing), through the registered descriptors.
const oopTsconfig = resolve('test/fixtures/oop/tsconfig.json');
const shapes = resolve('test/fixtures/oop/src/shapes.ts');
const use = resolve('test/fixtures/oop/src/use.ts');
const hier = resolve('test/fixtures/oop/src/hier.ts');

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

  describe('an overloaded function', () => {
    let root: string;
    beforeAll(() => {
      root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-info-over-'));
      mkdirSync(join(root, 'src'));
      writeFileSync(
        join(root, 'tsconfig.json'),
        '{ "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }, "include": ["src"] }',
      );
      writeFileSync(
        join(root, 'src/over.ts'),
        ['export function over(a: string): string;', 'export function over(a: number): number;', 'export function over(a: string | number) { return a; }', ''].join('\n'),
      );
    });
    afterAll(() => rmSync(root, { recursive: true, force: true }));

    it('omits `type`, which would only restate the overloads listed in `signatures`', async () => {
      const own = new Runtime(createApplyIo);
      try {
        await own.load(join(root, 'tsconfig.json'));
        const r = (await symbolInfoTool.run(own, { file: 'src/over.ts', line: 1, text: 'over' })) as Record<string, unknown>;
        expect(r).toMatchObject({ name: 'over', kind: 'function', signatures: ['(a: string): string', '(a: number): number'] });
        expect(r).not.toHaveProperty('type');
      } finally {
        own.dispose();
      }
    });
  });
});

describe('type_hierarchy (agent-facing)', () => {
  it('returns compact supers and subs with relative files, chainable as line+text', async () => {
    const a = at(hier, 'Deep');
    const r = (await typeHierarchyTool.run(rt, { file: 'src/hier.ts', line: a.line, text: a.text })) as {
      supers: { name: string; kind: string; file: string; line: number; rel: string; depth: number }[];
      subs: { name: string; file: string }[];
    };
    expect(r.supers.map((s) => `${s.name}:${s.rel}:${s.depth}`)).toEqual(['Multi:extends:1', 'Generic:extends:2', 'A:implements:2', 'B:implements:2']);
    expect(r.supers[0]).toMatchObject({ kind: 'class', file: 'src/hier.ts', line: at(hier, 'Multi').line });
    expect(r.subs).toEqual([]);
    expect(r).toMatchObject({ subsTotal: 0, subsOmitted: 0, truncated: false });
  });

  it('`cap` bounds subs and reports the true total and what was left out', async () => {
    const a = at(hier, 'Generic');
    const r = (await typeHierarchyTool.run(rt, { file: 'src/hier.ts', line: a.line, text: a.text, cap: 1 })) as { subs: unknown[] };
    expect(r.subs).toHaveLength(1);
    expect(r).toMatchObject({ subsTotal: 2, subsOmitted: 1, truncated: true });
  });
});

describe('callers_callees (agent-facing)', () => {
  it('answers each requested direction as a grouped envelope', async () => {
    const a = at(use, 'use');
    const r = (await callersCalleesTool.run(rt, { file: 'src/use.ts', line: a.line, text: a.text, direction: 'callers' })) as {
      callers: { results: Record<string, { text: string; src: string }[]>; total: number };
      callees?: unknown;
    };
    expect(r.callers.results['src/use.ts']!.map((h) => h.text)).toEqual(['outer']);
    expect(r.callers.total).toBe(1);
    expect(r).not.toHaveProperty('callees');
  });
});

describe('symbol_search (agent-facing)', () => {
  it('returns a flat ranked list with relative files; the name doubles as the position text', async () => {
    const r = (await symbolSearchTool.run(rt, { query: 'greet' })) as {
      results: { name: string; kind: string; container?: string; file: string; line: number }[];
      total: number;
      omitted: number;
      truncated: boolean;
    };
    expect(r.results.map((x) => `${x.container}.${x.name}`).sort()).toEqual(['Base.greet', 'Derived.greet']);
    expect(r.results.every((x) => x.file === 'src/shapes.ts')).toBe(true);
    expect(r).toMatchObject({ total: 2, omitted: 0, truncated: false });
  });
});

describe('enclosing_symbol (agent-facing)', () => {
  it('answers with the containing chain, outermost first', async () => {
    const line = at(shapes, "name = 'base'").line;
    const r = (await enclosingSymbolTool.run(rt, { file: 'src/shapes.ts', line })) as { chain: { name: string; kind: string }[] };
    expect(r.chain).toEqual([
      expect.objectContaining({ name: 'Base', kind: 'class' }),
      expect.objectContaining({ name: 'name', kind: 'property' }),
    ]);
  });
});

describe('get_syntax_tree (agent-facing)', () => {
  it('accepts a workspace-relative file and returns the compact tree with a node count', async () => {
    const r = (await getSyntaxTreeTool.run(rt, { file: 'src/shapes.ts', depth: 1 })) as {
      tree: { kind: string; children?: { kind: string }[] };
      nodes: number;
    };
    expect(r.tree.kind).toBe('SourceFile');
    expect(r.tree.children!.map((c) => c.kind)).toContain('ClassDeclaration');
    expect(r.nodes).toBeGreaterThan(1);
  });
});
