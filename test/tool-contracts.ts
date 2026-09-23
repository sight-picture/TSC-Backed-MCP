import { expect } from 'vitest';
import { join } from 'node:path';
import { at } from './helpers/at.js';
import { callersCalleesTool } from '../src/tools/callers-callees.js';
import { diagnosticDetailsTool } from '../src/tools/diagnostic-details.js';
import { documentSymbolsTool } from '../src/tools/document-symbols.js';
import { enclosingSymbolTool } from '../src/tools/enclosing-symbol.js';
import { findImplementationsTool } from '../src/tools/find-implementations.js';
import { findReferencesTool } from '../src/tools/find-references.js';
import { getSyntaxTreeTool } from '../src/tools/get-syntax-tree.js';
import { gotoDefinitionTool } from '../src/tools/goto-definition.js';
import { gotoTypeDefinitionTool } from '../src/tools/goto-type-definition.js';
import { projectDiagnosticsTool } from '../src/tools/project-diagnostics.js';
import { renamePreviewTool } from '../src/tools/rename.js';
import { symbolInfoTool } from '../src/tools/symbol-info.js';
import { symbolSearchTool } from '../src/tools/symbol-search.js';
import { typeHierarchyTool } from '../src/tools/type-hierarchy.js';
import { workspaceDiagnosticsTool } from '../src/tools/workspace-diagnostics.js';
import type { ToolDescriptor } from '../src/tools/types.js';

// One row per agent-facing read tool: the call, and what it must answer on EVERY supported
// compiler. `dir` is a scratch copy of the oop fixture inside a matrix tree.
export type Contract = {
  name: string;
  tool: ToolDescriptor;
  args: (dir: string) => Record<string, unknown>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  check: (result: any, dir: string) => void;
};

const src = (dir: string, f: string) => join(dir, 'src', f);
const texts = (grouped: Record<string, { text: string }[]>) => Object.values(grouped).flat().map((h) => h.text);

export const CONTRACTS: Contract[] = [
  {
    name: 'document_symbols lists the classes and the interface',
    tool: documentSymbolsTool,
    args: () => ({ file: 'src/shapes.ts' }),
    check: (r) => expect(r.symbols.map((s: { name: string }) => s.name)).toEqual(expect.arrayContaining(['Base', 'Derived', 'Leaf', 'Shape'])),
  },
  {
    name: 'goto_definition from a call reaches the method declaration',
    tool: gotoDefinitionTool,
    args: (d) => at(src(d, 'use.ts'), 'greet'),
    check: (r, d) => {
      expect(Object.keys(r.results)).toEqual(['src/shapes.ts']);
      expect(r.results['src/shapes.ts'][0].line).toBe(at(src(d, 'shapes.ts'), 'greet').line);
    },
  },
  {
    name: 'find_references only:writes keeps the initializer and the assignment',
    tool: findReferencesTool,
    args: (d) => ({ ...at(src(d, 'shapes.ts'), 'name'), only: 'writes' }),
    check: (r) => expect(r.total).toBe(2),
  },
  {
    name: 'find_implementations of an interface lists the classes, not the `new` expression',
    tool: findImplementationsTool,
    args: (d) => at(src(d, 'shapes.ts'), 'Shape'),
    check: (r) => expect(texts(r.results)).toEqual(['Base', 'Derived', 'Leaf']),
  },
  {
    name: 'find_implementations of an interface member lists its implementers',
    tool: findImplementationsTool,
    args: (d) => at(src(d, 'shapes.ts'), 'area'),
    check: (r) => expect(texts(r.results)).toEqual(['area']),
  },
  {
    name: 'goto_type_definition goes from a parameter to its class',
    tool: gotoTypeDefinitionTool,
    args: (d) => at(src(d, 'use.ts'), 'b: Base'),
    check: (r) => expect(texts(r.results)).toEqual(['Base']),
  },
  {
    name: 'type_hierarchy walks generics and multiple implements, nearest first',
    tool: typeHierarchyTool,
    args: (d) => at(src(d, 'hier.ts'), 'Deep'),
    check: (r) => expect(r.supers.map((s: { name: string }) => s.name)).toEqual(['Multi', 'Generic', 'A', 'B']),
  },
  {
    name: 'callers_callees finds the caller of a function',
    tool: callersCalleesTool,
    args: (d) => ({ ...at(src(d, 'use.ts'), 'use'), direction: 'callers' }),
    check: (r) => expect(texts(r.callers.results)).toEqual(['outer']),
  },
  {
    name: 'symbol_search finds a workspace symbol and no library symbols',
    tool: symbolSearchTool,
    args: () => ({ query: 'Bas' }),
    check: (r) => expect(r.results.map((x: { name: string }) => x.name)).toEqual(['Base']),
  },
  {
    name: 'symbol_info reports kind, call signature and declaration',
    tool: symbolInfoTool,
    args: (d) => at(src(d, 'use.ts'), 'greet'),
    check: (r, d) => {
      expect(r).toMatchObject({ name: 'greet', kind: 'method', signatures: ['(): string'] });
      expect(r.declaredAt).toMatchObject({ file: 'src/shapes.ts', line: at(src(d, 'shapes.ts'), 'greet').line });
    },
  },
  {
    name: 'enclosing_symbol gives the class then the member',
    tool: enclosingSymbolTool,
    args: (d) => ({ file: 'src/shapes.ts', line: at(src(d, 'shapes.ts'), "name = 'base'").line }),
    check: (r) => expect(r.chain.map((c: { name: string }) => c.name)).toEqual(['Base', 'name']),
  },
  {
    name: 'project_diagnostics reports the one known error',
    tool: projectDiagnosticsTool,
    args: () => ({}),
    check: (r) => {
      expect(r.total).toBe(1);
      expect(r.summary.byCode).toEqual([{ code: 2322, count: 1 }]);
    },
  },
  {
    name: 'workspace_diagnostics is summary only',
    tool: workspaceDiagnosticsTool,
    args: () => ({}),
    check: (r) => {
      expect(r.summary.total).toBe(1);
      expect(r).not.toHaveProperty('results');
    },
  },
  {
    name: 'diagnostic_details on an error without fixes answers an empty list',
    tool: diagnosticDetailsTool,
    args: () => ({ file: 'src/bad.ts', line: 1, code: 2322 }),
    check: (r) => {
      expect(r.diagnostic.code).toBe(2322);
      expect(r.fixes).toEqual([]);
    },
  },
  {
    name: 'get_syntax_tree names an assignment operator EqualsToken on every compiler',
    tool: getSyntaxTreeTool,
    args: (d) => ({ file: 'src/use.ts', line: at(src(d, 'use.ts'), 'name').line, depth: 8 }),
    check: (r) => {
      const kinds: string[] = [];
      const walk = (n: { kind: string; children?: unknown[] }): void => {
        kinds.push(n.kind);
        for (const c of (n.children ?? []) as { kind: string; children?: unknown[] }[]) walk(c);
      };
      walk(r.tree);
      expect(kinds).toContain('EqualsToken');
      expect(kinds).not.toContain('FirstAssignment');
    },
  },
  {
    name: 'rename_preview of a function with one use lists one file and one location, workspace-relative',
    tool: renamePreviewTool,
    args: (d) => ({ ...at(src(d, 'use.ts'), 'outer'), newName: 'outerRenamed' }),
    check: (r) => {
      expect(r).toMatchObject({ totalFiles: 1, totalLocations: 1 });
      expect(r.files).toEqual([{ fileName: 'src/use.ts', changes: 1 }]);
    },
  },
];
