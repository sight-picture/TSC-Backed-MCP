import { expect } from 'vitest';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { testReferenceMapTool } from '../src/tools/test-reference-map.js';
import { testRelatedFilesTool } from '../src/tools/test-related-files.js';
import { at } from './helpers/at.js';
import { normalizePath } from '../src/core/paths.js';
import { callersCalleesTool } from '../src/tools/callers-callees.js';
import { checkLayerViolationsTool } from '../src/tools/check-layer-violations.js';
import { diagnosticDetailsTool } from '../src/tools/diagnostic-details.js';
import { documentSymbolsTool } from '../src/tools/document-symbols.js';
import { enclosingSymbolTool } from '../src/tools/enclosing-symbol.js';
import { findCircularImportsTool } from '../src/tools/find-circular-imports.js';
import { findImplementationsTool } from '../src/tools/find-implementations.js';
import { findDuplicatedCodeTool } from '../src/tools/find-duplicated-code.js';
import { typeCoverageTool } from '../src/tools/type-coverage.js';
import { findUnusedImportsTool } from '../src/tools/find-unused-imports.js';
import { findUnusedSymbolsTool } from '../src/tools/find-unused-symbols.js';
import { findReferencesTool } from '../src/tools/find-references.js';
import { getCohesionMetricsTool } from '../src/tools/get-cohesion-metrics.js';
import { getComplexityMetricsTool } from '../src/tools/get-complexity-metrics.js';
import { getCouplingMetricsTool } from '../src/tools/get-coupling-metrics.js';
import { getSyntaxTreeTool } from '../src/tools/get-syntax-tree.js';
import { gotoDefinitionTool } from '../src/tools/goto-definition.js';
import { gotoTypeDefinitionTool } from '../src/tools/goto-type-definition.js';
import { moduleDependenciesTool } from '../src/tools/module-dependencies.js';
import { projectGraphTool } from '../src/tools/project-graph.js';
import { projectDiagnosticsTool } from '../src/tools/project-diagnostics.js';
import { renamePreviewTool } from '../src/tools/rename.js';
import { symbolInfoTool } from '../src/tools/symbol-info.js';
import { symbolSearchTool } from '../src/tools/symbol-search.js';
import { typeHierarchyTool } from '../src/tools/type-hierarchy.js';
import type { ToolDescriptor } from '../src/tools/types.js';
import { workspaceDiagnosticsTool } from '../src/tools/workspace-diagnostics.js';
import { workspaceStatusTool } from '../src/tools/workspace.js';

// One row per agent-facing read tool call: the call, and what it must answer on EVERY supported
// compiler. `dir` is a scratch copy of the oop fixture inside a matrix tree; `version` is the
// compiler under test. A row with `throws` must be REJECTED with that worker error code, and
// `check` then receives the thrown error instead of a result.
//
// Per-owner diagnostics (a file checked under the project that owns it) need the `solution`
// fixture, which this table's single oop workspace cannot express: that behavior is pinned by
// test/diagnostics-owner.test.ts. Same for `matches > 1` in diagnostic_details (two same-code
// diagnostics on one line; the oop fixture has none): test/diagnostic-details.test.ts.
export type Contract = {
  name: string;
  tool: ToolDescriptor;
  args: (dir: string) => Record<string, unknown>;
  throws?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  check: (result: any, dir: string, version: string) => void;
};

type Hit = { line: number; text: string };
const src = (dir: string, f: string) => join(dir, 'src', f);
/** `{file: [{text, line}, ...]}` reduced to the fields a contract pins (no source echo). */
const located = (grouped: Record<string, Hit[]>) =>
  Object.fromEntries(Object.entries(grouped).map(([f, hs]) => [f, hs.map((h) => ({ text: h.text, line: h.line }))]));
const lineOf = (dir: string, file: string, needle: string, nth = 1) => at(src(dir, file), needle, nth).line;

function referenceContract(name: string): Contract {
  const forward = name === 'test_reference_map';
  const test = 'src/use.ts';
  const production = 'src/shapes.ts';
  const key = forward ? test : production;
  return {
    name: name + ' reports direct oop uses at the test spans',
    tool: forward ? testReferenceMapTool : testRelatedFilesTool,
    args: () => ({ testGlobs: [test], files: [key] }),
    check: (response, dir) => {
      const source = readFileSync(join(dir, test), 'utf8').replace(/^\uFEFF/, '');
      const hits = [
        [3, 24, 'Base'], [4, 5, 'name'], [5, 23, 'name'], [6, 12, 'greet'],
        [10, 18, 'Derived'], [13, 22, 'Shape'], [13, 37, 'Base'],
      ] as const;
      expect(response).toEqual({
        results: { [key]: hits.map(([line, character, text]) => {
          let start = 0;
          for (let n = 1; n < line; n++) start = source.indexOf('\n', start) + 1;
          start += character - 1;
          expect(source.slice(start, start + text.length)).toBe(text);
          return {
            project: 'tsconfig.json', kind: 'reference', symbol: text, text, line, character, start,
            length: text.length, src: source.split(/\r?\n/)[line - 1]!.trim(), ...(forward ? { production } : { test }),
          };
        }) },
        projects: ['tsconfig.json'], incompleteProjects: [], incomplete: false, total: 7, omitted: 0, truncated: false,
      });
    },
  };
}

export const CONTRACTS: Contract[] = [
  referenceContract('test_reference_map'),
  referenceContract('test_related_files'),
  {
    name: 'project_graph counts all five configured oop roots once',
    tool: projectGraphTool,
    args: () => ({}),
    check: (r) => {
      expect(r.results).toEqual([{ project: 'tsconfig.json', references: [], ownedFiles: 5, status: 'healthy', incomplete: false }]);
      expect(r).toMatchObject({ total: 1, omitted: 0, truncated: false, incomplete: false });
    },
  },
  {
    name: 'module_dependencies reports one runtime edge for a mixed import',
    tool: moduleDependenciesTool,
    args: () => ({}),
    check: (r) => {
      expect(r).toMatchObject({
        results: { 'src/use.ts': [{
          project: 'tsconfig.json', target: 'src/shapes.ts', specifier: './shapes',
          kind: 'import', typeOnly: false, line: 1, character: 43, resolution: 'file', incomplete: false,
        }] },
        total: 1, omitted: 0, truncated: false, incomplete: false, unresolved: {}, nonliteral: {},
      });
    },
  },
  {
    name: 'find_circular_imports reports no cycles for the one-way oop import',
    tool: findCircularImportsTool,
    args: () => ({}),
    check: (r) => {
      expect(r).toEqual({
        results: [], projects: ['tsconfig.json'], incompleteProjects: [], incomplete: false,
        total: 0, omitted: 0, truncated: false,
      });
    },
  },
  {
    name: 'check_layer_violations reports the upward runtime import from use to shapes',
    tool: checkLayerViolationsTool,
    args: () => ({ layers: [['shapes'], ['use']] }),
    check: (r) => {
      expect(r).toMatchObject({
        results: [{
          project: 'tsconfig.json', source: 'src/use.ts', target: 'src/shapes.ts',
          sourceLayer: 1, targetLayer: 0, kind: 'import', typeOnly: false, line: 1, character: 43,
        }],
        unmatchedLayerPatterns: [], total: 1, incomplete: false,
      });
    },
  },
  {
    name: 'find_duplicated_code finds no default-size runs in oop use',
    tool: findDuplicatedCodeTool,
    args: () => ({ files: ['src/use.ts'] }),
    check: (r) => {
      expect(r).toEqual({
        results: [], total: 0, omitted: 0, truncated: false, projects: ['tsconfig.json'], incomplete: false,
      });
    },
  },
  {
    name: 'type_coverage counts five safe sites in oop use',
    tool: typeCoverageTool,
    args: () => ({ files: ['src/use.ts'] }),
    check: (r) => {
      expect(r).toEqual({
        total: 5, explicitAny: 0, inferredAny: 0, coverage: 1, results: [], omitted: 0, truncated: false,
        projects: ['tsconfig.json'], incomplete: false,
      });
    },
  },
  {
    name: 'find_unused_imports counts the value and type bindings in the oop use module',
    tool: findUnusedImportsTool,
    args: () => ({ files: ['src/use.ts'] }),
    check: (r) => {
      expect(r).toEqual({
        results: [], total: 0, omitted: 0, truncated: false, projects: ['tsconfig.json'], incomplete: false,
      });
    },
  },
  {
    name: 'find_unused_symbols excludes shapes used by the public use module',
    tool: findUnusedSymbolsTool,
    args: () => ({ entryPoints: ['src/use.ts'], files: ['src/shapes.ts'] }),
    check: (r) => {
      expect(r).toMatchObject({
        results: ['Leaf', 'Abs', 'Impl'].map((name) => ({
          name, evidence: 'export', project: 'tsconfig.json', source: 'src/shapes.ts', incomplete: false,
        })),
        roots: [{ project: 'tsconfig.json', source: 'src/use.ts', origin: 'explicit', role: 'public' }],
        total: 3, omitted: 0, truncated: false, incomplete: false, coverage: [],
      });
    },
  },
  {
    name: 'get_coupling_metrics includes all oop modules and counts the mixed import once',
    tool: getCouplingMetricsTool,
    args: () => ({}),
    check: (r) => {
      const module = { project: 'tsconfig.json', externalDependencies: [], incomplete: false };
      const isolated = { ...module, ca: 0, ce: 0, instability: null };
      expect(r).toEqual({
        results: [
          { ...isolated, source: 'src/bad.ts' },
          { ...isolated, source: 'src/hier.ts' },
          { ...module, source: 'src/shapes.ts', ca: 1, ce: 0, instability: 0 },
          { ...module, source: 'src/use.ts', ca: 0, ce: 1, instability: 1 },
          { ...isolated, source: 'src/view.tsx' },
        ],
        projects: ['tsconfig.json'], incompleteProjects: [], incomplete: false, total: 5, omitted: 0, truncated: false,
      });
    },
  },
  {
    name: 'get_cohesion_metrics counts only directly implemented methods in shapes',
    tool: getCohesionMetricsTool,
    args: () => ({ files: ['src/shapes.ts'] }),
    check: (r) => {
      const site = { project: 'tsconfig.json', source: 'src/shapes.ts', kind: 'ClassDeclaration', numerator: 0 };
      const single = { ...site, denominator: 0, score: null };
      expect(r).toMatchObject({
        projects: ['tsconfig.json'], total: 5, omitted: 0, truncated: false, incomplete: false,
        results: [
          { ...site, name: 'Base', denominator: 1, score: 0 },
          { ...single, name: 'Derived' }, { ...single, name: 'Leaf' },
          { ...single, name: 'Abs' }, { ...single, name: 'Impl' },
        ],
      });
    },
  },
  {
    name: 'get_complexity_metrics scores both straight-line functions in use',
    tool: getComplexityMetricsTool,
    args: () => ({ files: ['src/use.ts'] }),
    check: (r) => {
      const site = {
        project: 'tsconfig.json', source: 'src/use.ts', kind: 'FunctionDeclaration', score: 1,
        branches: { if: 0, loop: 0, case: 0, catch: 0, ternary: 0, and: 0, or: 0, nullish: 0 },
      };
      expect(r).toMatchObject({
        total: 2, incomplete: false,
        results: [{ ...site, name: 'use', line: 3 }, { ...site, name: 'outer', line: 9 }],
      });
    },
  },
  {
    name: 'workspace_status reports the loaded compiler, root and project list',
    tool: workspaceStatusTool,
    args: () => ({}),
    check: (r, d, version) => {
      expect(r).toMatchObject({ running: true, pendingRequests: 0, version, rootDir: normalizePath(d) });
      expect(normalizePath(r.resolvedFrom)).toContain(`/ts-${version}/node_modules/typescript/`);
      expect(r.projects).toEqual([{ path: normalizePath(join(d, 'tsconfig.json')), fileCount: 5 }]);
      expect(r).not.toHaveProperty('failed');
    },
  },
  {
    name: 'document_symbols lists every top-level declaration with its kind and line',
    tool: documentSymbolsTool,
    args: () => ({ file: 'src/shapes.ts' }),
    check: (r, d) => {
      expect(r.total).toBe(6);
      expect(r.symbols).toEqual(
        expect.arrayContaining(
          (
            [
              ['Abs', 'class'],
              ['Base', 'class'],
              ['Derived', 'class'],
              ['Impl', 'class'],
              ['Leaf', 'class'],
              ['Shape', 'interface'],
            ] as const
          ).map(([name, kind]) => expect.objectContaining({ name, kind, line: lineOf(d, 'shapes.ts', name) })),
        ),
      );
    },
  },
  {
    name: 'goto_definition from a call reaches the method declaration',
    tool: gotoDefinitionTool,
    args: (d) => at(src(d, 'use.ts'), 'greet'),
    check: (r, d) => {
      expect(Object.keys(r.results)).toEqual(['src/shapes.ts']);
      expect(r.results['src/shapes.ts'][0].line).toBe(lineOf(d, 'shapes.ts', 'greet'));
    },
  },
  {
    name: 'find_references only:writes keeps the initializer and the assignment, on their lines',
    tool: findReferencesTool,
    args: (d) => ({ ...at(src(d, 'shapes.ts'), 'name'), only: 'writes' }),
    check: (r, d) => {
      expect(r.total).toBe(2);
      expect(located(r.results)).toEqual({
        'src/shapes.ts': [{ text: 'name', line: lineOf(d, 'shapes.ts', 'name') }], // `name = 'base';`
        'src/use.ts': [{ text: 'name', line: lineOf(d, 'use.ts', 'name') }], // `b.name = 'renamed';`
      });
      expect(Object.values(r.results).flat()).toEqual([expect.objectContaining({ w: true }), expect.objectContaining({ w: true })]);
    },
  },
  {
    name: 'find_implementations of an interface lists the classes, not the `new` expression',
    tool: findImplementationsTool,
    args: (d) => at(src(d, 'shapes.ts'), 'Shape'),
    check: (r, d) => {
      expect(located(r.results)).toEqual({
        'src/shapes.ts': ['Base', 'Derived', 'Leaf'].map((text) => ({ text, line: lineOf(d, 'shapes.ts', text) })),
      });
      expect(Object.values(r.results).flat().map((h) => (h as { kind: string }).kind)).toEqual(['class', 'class', 'class']);
    },
  },
  {
    // The answer is exactly Base.area (2nd `area` in the file) because only Base implements it:
    // Derived and Leaf do not override `area`. A fixture edit that adds an override changes this.
    name: 'find_implementations of an interface member lists its implementers',
    tool: findImplementationsTool,
    args: (d) => at(src(d, 'shapes.ts'), 'area'),
    check: (r, d) => {
      expect(located(r.results)).toEqual({ 'src/shapes.ts': [{ text: 'area', line: lineOf(d, 'shapes.ts', 'area', 2) }] });
      expect(Object.values(r.results).flat()).toEqual([expect.objectContaining({ kind: 'method' })]);
    },
  },
  {
    name: 'goto_type_definition goes from a parameter to its class',
    tool: gotoTypeDefinitionTool,
    args: (d) => at(src(d, 'use.ts'), 'b: Base'),
    check: (r, d) => expect(located(r.results)).toEqual({ 'src/shapes.ts': [{ text: 'Base', line: lineOf(d, 'shapes.ts', 'Base') }] }),
  },
  {
    name: 'type_hierarchy walks generics and multiple implements, nearest first',
    tool: typeHierarchyTool,
    args: (d) => at(src(d, 'hier.ts'), 'Deep'),
    check: (r, d) => {
      const sup = (name: string, kind: string, rel: string, depth: number) => ({ name, kind, file: 'src/hier.ts', line: lineOf(d, 'hier.ts', name), rel, depth });
      expect(r.supers).toEqual([sup('Multi', 'class', 'extends', 1), sup('Generic', 'class', 'extends', 2), sup('A', 'interface', 'implements', 2), sup('B', 'interface', 'implements', 2)]);
      expect(r.subs).toEqual([]);
    },
  },
  {
    // Asked at an IMPORTED use site (`b: Base` in use.ts): the identifier is bound by an import, so
    // the compiler's symbol there is the alias; the answer must be the aliased class's, not empty.
    name: 'type_hierarchy at an imported use site answers as at the declaration, never listing the type among its own subs',
    tool: typeHierarchyTool,
    args: (d) => at(src(d, 'use.ts'), 'Base)'),
    check: (r, d) => {
      expect(r.supers).toEqual([{ name: 'Shape', kind: 'interface', file: 'src/shapes.ts', line: lineOf(d, 'shapes.ts', 'Shape'), rel: 'implements', depth: 1 }]);
      const subs = r.subs.map((s: { name: string }) => s.name);
      expect(subs).toEqual(expect.arrayContaining(['Derived', 'Leaf']));
      expect(subs).not.toContain('Base');
    },
  },
  {
    name: 'goto_definition from an imported use site reaches the declaration in the other file',
    tool: gotoDefinitionTool,
    args: (d) => at(src(d, 'use.ts'), 'Derived()'),
    check: (r, d) => expect(located(r.results)).toEqual({ 'src/shapes.ts': [{ text: 'Derived', line: lineOf(d, 'shapes.ts', 'Derived') }] }),
  },
  {
    name: 'find_implementations from an imported use site lists the implementing classes',
    tool: findImplementationsTool,
    args: (d) => at(src(d, 'use.ts'), 'Shape[]'),
    check: (r, d) => {
      expect(located(r.results)).toEqual({
        'src/shapes.ts': ['Base', 'Derived', 'Leaf'].map((text) => ({ text, line: lineOf(d, 'shapes.ts', text) })),
      });
    },
  },
  {
    name: 'callers_callees callers: the named caller of a function, and no callees side',
    tool: callersCalleesTool,
    args: (d) => ({ ...at(src(d, 'use.ts'), 'use'), direction: 'callers' }),
    check: (r, d) => {
      expect(r.callers.results).toEqual({
        'src/use.ts': [expect.objectContaining({ text: 'outer', line: lineOf(d, 'use.ts', 'outer'), kind: 'function' })],
      });
      expect(r).not.toHaveProperty('callees');
    },
  },
  {
    name: 'callers_callees callees: what `outer` calls, with each target kind, and no callers side',
    tool: callersCalleesTool,
    args: (d) => ({ ...at(src(d, 'use.ts'), 'outer'), direction: 'callees' }),
    check: (r, d) => {
      expect(r.callees).toMatchObject({ total: 2, omitted: 0, truncated: false });
      expect(r.callees.results).toEqual({
        'src/shapes.ts': [expect.objectContaining({ text: 'Derived', line: lineOf(d, 'shapes.ts', 'Derived'), kind: 'class' })],
        'src/use.ts': [expect.objectContaining({ text: 'use', line: lineOf(d, 'use.ts', 'use'), kind: 'function' })],
      });
      expect(r).not.toHaveProperty('callers');
    },
  },
  {
    // `new Base()` sits in top-level code (no enclosing function): the unnamed module-level caller
    // must be kept, not dropped for lacking a name.
    name: 'callers_callees keeps an unnamed module-level caller (kind module, empty text)',
    tool: callersCalleesTool,
    args: (d) => ({ ...at(src(d, 'shapes.ts'), 'Base'), direction: 'callers' }),
    check: (r) => {
      expect(r.callers.total).toBe(1);
      expect(r.callers.results).toEqual({ 'src/use.ts': [expect.objectContaining({ text: '', kind: 'module' })] });
    },
  },
  {
    name: 'callers_callees on a property is a NotCallable error',
    tool: callersCalleesTool,
    args: (d) => ({ ...at(src(d, 'shapes.ts'), 'name'), direction: 'callees' }),
    throws: 'NotCallable',
    check: (e) => expect(e.message).toMatch(/"name" at .*shapes\.ts:6 is not a function, method or class/),
  },
  {
    name: 'symbol_search finds a workspace symbol and no library symbols',
    tool: symbolSearchTool,
    args: () => ({ query: 'Bas' }),
    check: (r) => expect(r.results.map((x: { name: string }) => x.name)).toEqual(['Base']),
  },
  {
    name: 'symbol_info reports kind, type, call signature and declaration of a method',
    tool: symbolInfoTool,
    args: (d) => at(src(d, 'use.ts'), 'greet'),
    check: (r, d) => {
      const { name, kind, type, signatures, declaredAt } = r;
      expect({ name, kind, type, signatures, declaredAt }).toEqual({
        name: 'greet',
        kind: 'method',
        type: '() => string',
        signatures: ['(): string'],
        declaredAt: { file: 'src/shapes.ts', line: lineOf(d, 'shapes.ts', 'greet'), text: 'greet' },
      });
    },
  },
  {
    name: 'symbol_info on an interface reports its declared type, never "any"',
    tool: symbolInfoTool,
    args: (d) => at(src(d, 'shapes.ts'), 'Shape'),
    check: (r, d) => {
      const { name, kind, type, declaredAt } = r;
      expect({ name, kind, type, declaredAt }).toEqual({
        name: 'Shape',
        kind: 'interface',
        type: 'Shape',
        declaredAt: { file: 'src/shapes.ts', line: lineOf(d, 'shapes.ts', 'Shape'), text: 'Shape' },
      });
    },
  },
  {
    // An imported interface at a use site (`shapes: Shape[]`): the alias symbol has no type of its
    // own, so answering from it reports "any" (a confident wrong answer) and kind "alias". Resolve
    // through the import: the declaration's type AND kind.
    name: 'symbol_info on an imported interface at a use site reports its declared type and kind, never "any" or "alias"',
    tool: symbolInfoTool,
    args: (d) => at(src(d, 'use.ts'), 'Shape[]'),
    check: (r, d) => {
      const { name, kind, type, declaredAt } = r;
      expect({ name, kind, type, declaredAt }).toEqual({
        name: 'Shape',
        kind: 'interface',
        type: 'Shape',
        declaredAt: { file: 'src/shapes.ts', line: lineOf(d, 'shapes.ts', 'Shape'), text: 'Shape' },
      });
    },
  },
  {
    name: 'symbol_info on an imported class at a use site reports the class, not "any"',
    tool: symbolInfoTool,
    args: (d) => at(src(d, 'use.ts'), 'Base)'),
    check: (r) => {
      expect(r.name).toBe('Base');
      expect(r.kind).toBe('class');
      expect(r.type).toBe('typeof Base');
      expect(r.signatures).toEqual(['new (): Base']);
    },
  },
  {
    name: 'enclosing_symbol gives the class then the member',
    tool: enclosingSymbolTool,
    args: (d) => ({ file: 'src/shapes.ts', line: at(src(d, 'shapes.ts'), "name = 'base'").line }),
    check: (r) => expect(r.chain.map((c: { name: string }) => c.name)).toEqual(['Base', 'name']),
  },
  {
    name: 'project_diagnostics reports the one known error, keyed by file, with line and severity',
    tool: projectDiagnosticsTool,
    args: () => ({}),
    check: (r) => {
      expect(r.total).toBe(1);
      expect(r.summary.byCode).toEqual([{ code: 2322, count: 1 }]);
      expect(Object.keys(r.results)).toEqual(['src/bad.ts']);
      expect(r.results['src/bad.ts']).toEqual([
        { line: 1, character: 14, code: 2322, severity: 'error', message: "Type 'string' is not assignable to type 'number'." },
      ]);
    },
  },
  {
    name: 'workspace_diagnostics is summary only',
    tool: workspaceDiagnosticsTool,
    args: () => ({}),
    check: (r) => {
      expect(r.summary.total).toBe(1);
      expect(r.summary.bySeverity).toEqual({ error: 1 });
      expect(r).not.toHaveProperty('results');
    },
  },
  {
    name: 'diagnostic_details on an error without fixes answers an empty list and no `matches`',
    tool: diagnosticDetailsTool,
    args: () => ({ file: 'src/bad.ts', line: 1, code: 2322 }),
    check: (r) => {
      expect(r.file).toBe('src/bad.ts');
      expect(r.diagnostic).toMatchObject({ line: 1, code: 2322, severity: 'error' });
      expect(r.fixes).toEqual([]);
      expect(r).not.toHaveProperty('matches'); // only reported when several same-code diagnostics share the line
    },
  },
  {
    name: 'diagnostic_details with a code that is not on the line is a NoDiagnostic error listing the codes there',
    tool: diagnosticDetailsTool,
    args: () => ({ file: 'src/bad.ts', line: 1, code: 2552 }),
    throws: 'NoDiagnostic',
    check: (e) => expect(e.message).toMatch(/no diagnostic 2552 on .*bad\.ts:1; diagnostics on that line: 2322/),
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
    // The root is always emitted and `more` counts what depth left out: use.ts has four top-level
    // statements (import, two functions, one variable statement).
    name: 'get_syntax_tree at depth 0 is the SourceFile alone, counting the statements it left out',
    tool: getSyntaxTreeTool,
    args: () => ({ file: 'src/use.ts', depth: 0 }),
    check: (r) => {
      expect(r.tree).toMatchObject({ kind: 'SourceFile', line: 1, more: 4 });
      expect(r.tree).not.toHaveProperty('children');
      expect(r.nodes).toBe(1);
    },
  },
  {
    name: 'get_syntax_tree at depth 1 shows every statement and counts each one\'s omitted children',
    tool: getSyntaxTreeTool,
    args: () => ({ file: 'src/use.ts', depth: 1 }),
    check: (r) => {
      expect(r.tree.kind).toBe('SourceFile');
      expect(r.tree).not.toHaveProperty('more'); // every child of the root is shown
      expect(r.tree.children.map((c: { kind: string }) => c.kind)).toEqual(['ImportDeclaration', 'FunctionDeclaration', 'FunctionDeclaration', 'VariableStatement']);
      for (const c of r.tree.children) {
        expect(c).not.toHaveProperty('children');
        expect(c.more).toBeGreaterThan(0);
      }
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
