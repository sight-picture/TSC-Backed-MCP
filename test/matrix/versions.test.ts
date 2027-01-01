import fs from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { existsSync, mkdirSync, realpathSync, symlinkSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { checkLayerViolationsTool } from '../../src/tools/check-layer-violations.js';
import { getCouplingMetricsTool } from '../../src/tools/get-coupling-metrics.js';
import { projectGraphTool } from '../../src/tools/project-graph.js';
import { reachable, type Binding } from '../../src/analysis/unused-symbols.js';
import type { duplicatedCodeResult, typeCoverageResult } from '../../src/tools/shape.js';
import { duplicateCode } from '../../src/analysis/duplicate-code.js';
import { importCycles } from '../../src/analysis/import-cycles.js';
import { findUnusedSymbolsTool } from '../../src/tools/find-unused-symbols.js';
import { findCircularImportsTool } from '../../src/tools/find-circular-imports.js';
import { moduleDependenciesTool } from '../../src/tools/module-dependencies.js';
import { projectDiagnosticsTool } from '../../src/tools/project-diagnostics.js';
import { initState, handle } from '../../src/worker/handlers.js';
import { projectsOf } from '../../src/worker/context.js';
import { SPINE_TOOLS } from '../../src/tools/catalog.js';
import { Supervisor } from '../../src/host/supervisor.js';
import { Runtime } from '../../src/host/runtime.js';
import { createApplyIo } from '../../src/tools/apply-io.js';
import { resolveTypeScript } from '../../src/compiler/resolve-typescript.js';
import { buildProjects } from '../../src/compiler/project.js';
import { normalizePath } from '../../src/core/paths.js';
import { VERSIONS, matrixCopy } from '../helpers/matrix.js';
import { VERSIONS as installerVersions } from './install.mjs';

const scratch: string[] = [];
let sup: Supervisor;
const runtimes: Runtime[] = [];
afterEach(() => {
  sup?.killAll();
  for (const r of runtimes.splice(0)) r.dispose();
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

const work = (version: string, fixture: 'flat' | 'solution'): string => matrixCopy(version, fixture, scratch);

it('find_duplicated_code agrees with exhaustive maximality over every start and both contexts', () => {
  const corpora = [
    [[1, 2, 3, 1, 2, 3]],
    [[1, 1, 1, 1, 1]],
    [[1, 2, 3, 4, 5], [1, 2, 3, 4, 5], [8, 2, 3, 4, 9]],
    [[1, 2], [3, 4], [1, 2, 3, 4]],
    [[1, 2, 3, 4], [1, 2, 3, 5], [1, 2, 3, 6]],
    [[1, 2, 1, 2, 1], [], [2, 1, 2, 1], [1, 2, 1]],
  ];
  for (const corpus of corpora) {
    const sequences = new Map<string, { file: number; token: number }[]>();
    for (const [file, ids] of corpus.entries()) {
      for (let token = 0; token < ids.length; token++) {
        for (let end = token + 1; end <= ids.length; end++) {
          const key = JSON.stringify(ids.slice(token, end));
          if (!sequences.has(key)) sequences.set(key, []);
          sequences.get(key)!.push({ file, token });
        }
      }
    }
    const expected = [];
    for (const [key, occurrences] of sequences) {
      const tokenCount = JSON.parse(key).length;
      const extendsBy = (offset: number) => {
        const values = occurrences.map(({ file, token }) => corpus[file]![token + offset]);
        return values[0] !== undefined && values.every((value) => value === values[0]);
      };
      if (occurrences.length > 1 && !extendsBy(-1) && !extendsBy(tokenCount)) {
        expected.push({ tokenCount, occurrences, occurrenceCount: occurrences.length, omittedOccurrences: 0 });
      }
    }
    const actual = duplicateCode(corpus.map((ids) => ({ ids, inRoot: true, selected: true })), 1, 100);
    expect(actual.total).toBe(expected.length);
    expect(actual.items).toEqual(expect.arrayContaining(expected));
  }
});

it('find_duplicated_code ranks groups with in-root partners before longer external groups', () => {
  const streams = [
    { ids: [1, 2, 3, 4, 5], selected: true, inRoot: false },
    { ids: [1, 2, 3, 4, 5], selected: true, inRoot: false },
    { ids: [6, 7, 8], selected: true, inRoot: false },
    { ids: [6, 7, 8], selected: false, inRoot: true },
  ];
  expect(duplicateCode(streams, 2, 1)).toMatchObject({
    total: 2, omitted: 1, items: [{ tokenCount: 3, occurrences: [{ file: 2, token: 0 }, { file: 3, token: 0 }] }],
  });
});

it.each([1, 100, 500])('find_duplicated_code bounds materialization on 20,000 identical tokens at cap %i', (cap) => {
  const streams = [{ ids: new Array<number>(20000).fill(1), selected: true, inRoot: true }];
  const result = duplicateCode(streams, 20, cap);
  expect(result).toMatchObject({ total: 19980, omitted: 19980 - cap, truncated: true });
  expect(result.items).toHaveLength(cap);
  let extras = 500;
  for (const [i, group] of result.items.entries()) {
    const count = 2 + Math.min(i, extras);
    extras -= count - 2;
    expect(group).toMatchObject({ tokenCount: 19999 - i, occurrenceCount: i + 2, omittedOccurrences: i + 2 - count });
    expect(group.occurrences).toEqual(Array.from({ length: count }, (_, j) => ({ file: 0, token: i + 2 - count + j })));
  }
});

it('find_unused_symbols registers a read-only tool', () => {
  expect(SPINE_TOOLS.map((tool) => tool.name)).toContain('find_unused_symbols');
});

it('uses the installer version list for matrix coverage', () => {
  expect(VERSIONS).toBe(installerVersions);
});

it('find_circular_imports traverses a deep chain without recursion and returns only its cyclic end', () => {
  const graph = new Map<string, Set<string>>();
  for (let i = 0; i < 20000; i++) graph.set(String(i), new Set([String(i + 1)]));
  graph.set('20000', new Set(['19999']));
  expect(importCycles(graph).map((group) => group.sort())).toEqual([['19999', '20000']]);
});

describe.each(VERSIONS)('TypeScript %s', (version) => {
  const tree = resolve('test/matrix', `ts-${version}`);

  beforeAll(() => {
    // Not skipIf: a matrix that silently skips proves nothing. globalSetup installs the trees.
    expect(existsSync(join(tree, 'node_modules', 'typescript')), `run "npm run matrix:install" (${tree})`).toBe(true);
  });

  it('resolves exactly that version from the workspace, not the repo-root TS 7', () => {
    const r = resolveTypeScript(tree);
    expect(r.version).toBe(version);
    expect(r.resolvedFrom.replace(/\\/g, '/')).toContain(`/ts-${version}/node_modules/typescript/`);
  });

  it('answers document_symbols, find_references and goto_definition', async () => {
    sup = new Supervisor();
    const init = await sup.spawn('ws_1', join(tree, 'tsconfig.json'));
    expect(init.version).toBe(version);
    const file = join(tree, 'src/index.ts');
    const text = readFileSync(file, 'utf8');
    const syms = (await sup.request('ws_1', { kind: 'documentSymbols', file })) as { symbols: { name: string }[] };
    expect(syms.symbols.map((s) => s.name)).toContain('greet');
    const refs = (await sup.request('ws_1', { kind: 'findReferences', file, position: text.indexOf('greet') })) as {
      total: number;
    };
    expect(refs.total).toBe(2);
    const def = (await sup.request('ws_1', { kind: 'gotoDefinition', file, position: text.indexOf("greet('world')") })) as {
      items: { start: number }[];
    };
    expect(def.items.map((i) => i.start)).toEqual([text.indexOf('greet(')]);
  });

  it('renames end to end: preview, apply (incl. shorthand + import alias, compiles clean), revert byte-for-byte', async () => {
    const dir = work(version, 'flat');
    const index = join(dir, 'src/index.ts');
    const other = join(dir, 'src/other.ts');
    writeFileSync(other, "import { greet } from './index';\nexport const o = { greet };\nexport const s: string = greet('a');\n");
    const originals = new Map([index, other].map((f) => [f, readFileSync(f)]));

    // Through Runtime: the path the server actually takes (containment check included).
    const rt = new Runtime(createApplyIo);
    runtimes.push(rt);
    const { workspaceId } = await rt.load(join(dir, 'tsconfig.json'));
    const p = await rt.renamePreview({
      workspaceId,
      file: index,
      position: readFileSync(index, 'utf8').indexOf('greet'),
      newName: 'salute',
    });
    expect(p.affectedFiles.length).toBe(2);
    await rt.renameApply({ workspaceId, editId: p.editId });

    // The object key survives the rename ({ greet } -> { greet: salute }) and everything still type-checks.
    expect(readFileSync(other, 'utf8')).toContain('{ greet: salute }');
    const project = buildProjects(resolveTypeScript(dir).ts, join(dir, 'tsconfig.json'))[0]!;
    for (const f of [index, other]) {
      expect(project.getLanguageService().getSemanticDiagnostics(normalizePath(f))).toEqual([]);
    }

    await rt.revertLast({ workspaceId });
    for (const [f, bytes] of originals) expect(readFileSync(f).equals(bytes)).toBe(true);
  });

  const root = 'tsconfig.json';
  const app = 'tsconfig.app.json';
  const node = 'tsconfig.node.json';
  const extra = 'tsconfig.extra.json';
  const references = (...paths: string[]) => ({ references: paths.map((path) => ({ path })) });

  function solution() {
    const dir = work(version, 'solution');
    const rt = new Runtime(createApplyIo);
    runtimes.push(rt);
    const write = (file: string, text: string | object) =>
      writeFileSync(join(dir, file), typeof text === 'string' ? text : JSON.stringify(text));
    const link = (target: string, alias: string) => symlinkSync(join(dir, target), join(dir, alias), 'junction');
    const load = () => rt.load(join(dir, root));
    const configs = (args = {}) => projectGraphTool.run(rt, args);
    const modules = (args = {}) => moduleDependenciesTool.run(rt, args);
    const cycles = (args: Parameters<typeof findCircularImportsTool.run>[1] = {}) => findCircularImportsTool.run(rt, args);
    const violations = (args: Parameters<typeof checkLayerViolationsTool.run>[1]) => checkLayerViolationsTool.run(rt, args);
    const coupling = (args: Parameters<typeof getCouplingMetricsTool.run>[1] = {}) => getCouplingMetricsTool.run(rt, args);
    return { rt, dir, write, link, load, configs, modules, cycles, violations, coupling };
  }


  const directions = ['test_reference_map', 'test_related_files'] as const;
  const production = 'src/p.ts';
  const test = 'src/p.test.ts';
  const unique = 'export declare const k: unique symbol; export const obj = { [k]: 1 };';
  const uniqueImport = "import { obj, k } from './p';";
  type Expected = [number, string, string | null, number?];
  type Fixture = [string, string, string, Expected[]];

  function referenceTool(rt: Runtime, name: typeof directions[number]) {
    const tool = SPINE_TOOLS.find((entry) => entry.name === name);
    expect(tool, 'missing descriptor: ' + name).toBeDefined();
    expect(tool!.readOnly).toBe(true);
    return (args = {}) => tool!.run(rt, args);
  }

  function expectedHit(source: string, [start, text, symbol, occ]: Expected) {
    const before = source.slice(0, start);
    const line = before.split('\n').length;
    const character = start - before.lastIndexOf('\n');
    expect(source.slice(start, start + text.length)).toBe(text);
    return {
      project: app, kind: symbol === null ? 'import-only' : 'reference', symbol, start, length: text.length,
      text, line, character, src: source.split(/\r?\n/)[line - 1]!.trim(), ...(occ ? { occ } : {}),
    };
  }

  async function checkPair(rt: Runtime, source: string, expected: Expected[], options: {
    testFile?: string; target?: string; testGlobs?: string[]; cap?: number; incomplete?: boolean;
  } = {}) {
    const { testFile = test, target = production, cap, incomplete = false, testGlobs } = options;
    const hits = expected.slice(0, cap ?? 100).map((row) => expectedHit(source, row));
    for (const name of directions) {
      const forward = name === 'test_reference_map';
      const key = forward ? testFile : target;
      const counterpart = forward ? { production: target } : { test: testFile };
      const response = await referenceTool(rt, name)({ files: [key], cap, testGlobs });
      expect(response).toEqual({
        results: hits.length ? { [key]: hits.map((hit) => ({ ...hit, ...counterpart })) } : {},
        total: expected.length, omitted: expected.length - hits.length, truncated: expected.length > hits.length,
        projects: [app, node], incompleteProjects: incomplete ? [app] : [], incomplete,
      });
    }
  }

  it.each(directions)('%s registers and resolves the workspace compiler with direct aliased evidence', async (name) => {
    const { rt, dir, load } = solution();
    expect((await load()).version).toBe(version);
    const source = readFileSync(join(dir, 'src/aliased.ts'), 'utf8').replace(/^\uFEFF/, '');
    const hit = expectedHit(source, [source.indexOf('\n') + 32, 'appName', 'appName']);
    expect(hit).toMatchObject({ line: 2, character: 32, length: 7 });
    const forward = name === 'test_reference_map';
    const file = forward ? 'src/aliased.ts' : 'src/app.ts';
    const counterpart = forward ? { production: 'src/app.ts' } : { test: 'src/aliased.ts' };
    expect(await referenceTool(rt, name)({ files: [file], testGlobs: ['src/aliased.ts'] })).toEqual({
      results: { [file]: [{ ...hit, ...counterpart }] }, total: 1, omitted: 0, truncated: false,
      projects: [app, node], incompleteProjects: [], incomplete: false,
    });
  });

  it('keeps indexed and computed member evidence distinct from key uses across refresh and caps', async () => {
    const { rt, write, load } = solution();
    const index = "import type { Obj } from './p';";
    const cases: Fixture[] = [
      ['export interface Obj { v: number }', index, "type V = Obj['v'];", [[41, 'Obj', 'Obj'], [45, "'v'", 'v']]],
      ['export interface Obj { 7: number }', index, 'type N = Obj[7];', [[41, 'Obj', 'Obj'], [45, '7', '7']]],
      [unique, uniqueImport, 'obj[k];', [[30, 'obj', 'obj'], [34, 'k', '[k]'], [34, 'k', 'k']]],
      [unique, uniqueImport, 'const { [k]: value } = obj;', [[39, 'k', '[k]'], [39, 'k', 'k'], [53, 'obj', 'obj']]],
      [unique, uniqueImport, 'let x = 0; ({ [k]: x } = obj);', [[45, 'k', '[k]'], [45, 'k', 'k'], [55, 'obj', 'obj']]],
      [unique, "import { obj, k as key } from './p';", 'obj[key];', [[37, 'obj', 'obj'], [41, 'key', '[k]'], [41, 'key', 'k']]],
      ['export declare const k: unique symbol; export interface Obj { [k]: number }', "import { Obj, k } from './p';",
        'type S = Obj[typeof k];', [[39, 'Obj', 'Obj'], [50, 'k', '[k]'], [50, 'k', 'k']]],
    ];
    await load();
    for (const [definitions, imports, body, hits] of cases) {
      write(production, definitions);
      for (const newline of ['\n', '\r\n']) {
        const source = imports + newline + body;
        write(test, source);
        await checkPair(rt, source, hits.map(([start, text, symbol]) => [start + newline.length - 1, text, symbol]));
      }
    }
    const source = uniqueImport + '\nobj[k];';
    write(test, source);
    for (const prefix of ['', 'declare const other: unique symbol;\n']) {
      write(production, prefix + unique);
      await checkPair(rt, source, cases[2]![3], { cap: 2 });
    }
  }, 60_000);

  it('visits only written indexed leaves and real computed keys, including nested defaults and for-of', async () => {
    const { rt, write, load } = solution();
    const declarations = 'export interface Obj { v: { leaf: number }; 7: number }; export type K = "v";';
    const nested = 'export declare const k: unique symbol; export const obj = { [k]: { inner: 1 } };';
    const cases: [string, string, string, [string, string?][]][] = [
      [declarations, 'Obj', "type V = Obj[('v')];", [['Obj'], ["'v'", 'v']]],
      [declarations, 'Obj', "type V = Obj['v' | 7];", [['Obj'], ["'v'", 'v'], ['7']]],
      [declarations, 'Obj, K', 'type V = Obj[K];', [['Obj'], ['K'], ['K', 'v']]],
      [declarations, 'Obj', "type V = Obj['v']['leaf'];", [['Obj'], ["'v'", 'v'], ["'leaf'", 'leaf']]],
      [nested, 'obj, k', 'const { [k]: { inner } = { inner: 0 } } = obj;', [['k', '[k]'], ['k'], ['inner'], ['obj']]],
      [nested, 'obj, k', 'for (const { [k]: v } of [obj]) v;', [['k', '[k]'], ['k'], ['obj']]],
      [unique, 'obj, k', 'obj?.[k];', [['obj'], ['k', '[k]'], ['k']]],
      [unique, 'k', 'const a = { [k]: 1 };', [['k']]],
      [unique, 'obj', 'const k = "k"; type T = "k"; const a = { k: "k" }; obj[k];', [['obj']]],
    ];
    await load();
    for (const [definitions, imports, body, uses] of cases) {
      const prefix = "import { " + imports + " } from './p';\n";
      const source = prefix + body;
      write(production, definitions);
      write(test, source);
      await checkPair(rt, source, uses.map(([text, symbol]) => [prefix.length + body.indexOf(text), text, symbol ?? text]),
        { incomplete: body.endsWith('obj[k];') });
    }
  }, 60_000);

  it('projects a symbol index to the nested member without inventing an outer declaration', async () => {
    const { rt, write, load } = solution();
    write(production, 'export declare const k: unique symbol; interface C { [k]: number } export declare const rows: Record<symbol, C>;');
    const source = "import { rows, k } from './p';\nconst { [k]: { [k]: value } = { [k]: 0 } } = rows;";
    write(test, source);
    await load();
    const outer = source.indexOf('[k]') + 1;
    const inner = source.indexOf('[k]', outer) + 1;
    const fallback = source.lastIndexOf('[k]') + 1;
    await checkPair(rt, source, [
      [outer, 'k', 'k'], [inner, 'k', '[k]', 2], [inner, 'k', 'k', 2], [fallback, 'k', 'k', 3],
      [source.lastIndexOf('rows'), 'rows', 'rows'],
    ], { incomplete: true });
  });

  it('resolves pattern keys, aliases, defaults and namespace uses without counting local reads or specifiers', async () => {
    const { rt, write, load } = solution();
    write(production, "export const v = 1, k = 'v' as const; export default function Named() {}");
    const ns = "import * as ns from './p';\n";
    const cases: [string, string, string, string[]][] = [
      [ns, 'const { v } = ns; v;', 'v', ['v']],
      [ns, 'const { v: a } = ns; a;', 'v', ['v']],
      [ns, 'let a = 0; ({ v: a } = ns); a;', 'v', ['v']],
      [ns, 'ns.v;', 'v', ['v']],
      [ns, "ns['v'];", "'v'", ['v']],
      [ns + "import { k } from './p';\n", 'ns[k];', 'k', ['k', 'v']],
      ["import d from './p';\n", 'd();', 'd', ['Named']],
      ["import { v as a } from './p';\n", 'const o = { a };', 'a', ['v']],
    ];
    await load();
    for (const [prefix, body, text, symbols] of cases) {
      const source = prefix + body;
      write(test, source);
      const hits: Expected[] = symbols.map((symbol) => [source.indexOf(text, prefix.length), text, symbol]);
      await checkPair(rt, source, hits);
      if (hits.length > 1) await checkPair(rt, source, hits, { cap: 1 });
    }
    write(production, 'export default class {}');
    const source = "import e from './p';\nnew e();";
    write(test, source);
    await checkPair(rt, source, [[source.lastIndexOf('e'), 'e', 'default']]);
  }, 60_000);

  it.each([
    ['({v}=obj);', [[2, 'v', 'v'], [2, 'v', 'v'], [5, 'obj', 'obj']]],
    ['({v}={v:1});', [[2, 'v', 'v']]],
  ] as [string, Expected[]][])('test references retain the shorthand write in %s independently of the source property', async (source, hits) => {
    const { rt, write, load } = solution();
    write(production, 'let v=0; const obj={v:1};');
    write(test, source);
    await load();
    await checkPair(rt, source, hits);
  }, 60_000);

  // Each syntax reaches a different selection path. The key is a real use in every case.
  it.each([
    ['* as ns', 'const {[k]:a}=ns;'],
    ['* as ns', 'let a=0; ({[k]:a}=ns);'],
    ['* as ns', 'type R=typeof ns[typeof k];'],
    ['{N}', 'N[k];'],
  ])('test references report unresolved namespace selection in %s with %s before filtering', async (binding, body) => {
    const { rt, write, load } = solution();
    write(production, 'export const v=1,w=2; export namespace N { export const v=1,w=2; }');
    write('src/key.ts', "export declare const k: 'v' | 'w';");
    const source = "import " + binding + " from './p'; import {k} from './key';\n" + body;
    write(test, source);
    await load();
    const key = expectedHit(source, [source.lastIndexOf('k'), 'k', 'k']);
    const other = binding === '{N}'
      ? expectedHit(source, [source.lastIndexOf('N'), 'N', 'N'])
      : expectedHit(source, [source.indexOf("'./p'"), "'./p'", null]);
    for (const name of directions) {
      const forward = name === 'test_reference_map';
      const query = referenceTool(rt, name);
      const first = { ...other, ...(forward ? { production } : { test }) };
      const second = { ...key, ...(forward ? { production: 'src/key.ts' } : { test }) };
      const coverage = { incomplete: true, incompleteProjects: [app] };
      expect(await query({})).toMatchObject({
        ...coverage, total: 2, results: forward ? { [test]: [first, second] } : { [production]: [first], 'src/key.ts': [second] },
      });
      expect(await query({ files: [forward ? test : 'src/key.ts'], cap: 1 })).toMatchObject(coverage);
    }
  }, 60_000);

  it('test references normalize computed string and numeric declaration names', async () => {
    const { rt, write, load } = solution();
    write(production, "export const obj={['a']:1,[0x7]:2};");
    const source = "import {obj} from './p';\nobj.a; obj[7];";
    write(test, source);
    await load();
    await checkPair(rt, source, [
      [source.indexOf('obj.a'), 'obj', 'obj'], [source.indexOf('.a') + 1, 'a', 'a'],
      [source.indexOf('obj['), 'obj', 'obj', 2], [source.indexOf('7'), '7', '7'],
    ]);
  }, 60_000);

  it('test references exclude implicit library merges but flag merged eligible origins', async () => {
    const { rt, write, load } = solution();
    write(production, 'let v=1; interface Shared { a: number }');
    write('src/q.ts', 'interface Shared { b: number }');
    const source = 'Math.round(v); Promise.resolve(v);';
    write(test, source);
    await load();
    const uses: Expected[] = [[source.indexOf('v'), 'v', 'v'], [source.lastIndexOf('v'), 'v', 'v', 2]];
    await checkPair(rt, source, uses);
    const merged = source + ' type T = Shared;';
    write(test, merged);
    await checkPair(rt, merged, uses, { incomplete: true });
  }, 60_000);

  it.each(['absent local', 'ambiguous physical', 'absent external'])('test references cover a resolved %s target under noResolve', async (kind) => {
    const { rt, dir, write, link, load, modules } = solution();
    const external = kind === 'absent external';
    const files = [test, production];
    const specifier = external ? 'library' : './missing';
    write(production, 'export const v=1;');
    if (external) {
      mkdirSync(join(dir, 'node_modules/library'), { recursive: true });
      write('node_modules/library/index.d.ts', 'export {};');
    } else {
      write('src/missing.ts', 'export {};');
      if (kind === 'ambiguous physical') {
        for (const alias of ['left', 'right']) {
          link('src', alias);
          files.push(alias + '/missing.ts');
        }
      }
    }
    write(app, { files, compilerOptions: { ...aliasOptions, noResolve: true } });
    const source = "import './p'; import '" + specifier + "';";
    write(test, source);
    await load();
    const target = external ? 'node_modules/library/index.d.ts' : 'src/missing.ts';
    expect(await modules({ files: [test] })).toMatchObject({
      results: { [test]: [expect.anything(), expect.objectContaining({ target, externalLibrary: external })] },
    });
    await checkPair(rt, source, [[source.indexOf("'./p'"), "'./p'", null]], { cap: 1, incomplete: !external });
  }, 60_000);

  it('distinguishes attached JSDoc module sites, aliases and indexed uses from comments', async () => {
    const { rt, dir, write, load } = solution();
    const config = JSON.parse(readFileSync(join(dir, app), 'utf8'));
    write(app, { ...config, compilerOptions: { ...config.compilerOptions, allowJs: true, checkJs: true } });
    write(production, 'export interface I { v: number }');
    const testFile = 'src/p.test.js';
    const tag = "/** @import {I as B} from './p' */";
    const cases: [string, string, string | null][] = [
      [tag, "'./p'", null],
      [tag + '\n/** @type {B} */ const x = {};', 'B', 'I'],
      ["/** @type {import('./p').I} */ const x = {};", 'I', 'I'],
      ["/** @type {import('./p')} */ const x = {};", "'./p'", null],
      ['// @import {I} from "./p"\n' + tag + "\n/** @type {B['v']} */ const x = 1;", 'B', 'I'],
    ];
    await load();
    for (const [source, text, symbol] of cases) {
      write(testFile, source);
      const expected: Expected[] = [[source.lastIndexOf(text), text, symbol]];
      if (source.includes("['v']")) expected.push([source.indexOf("'v'"), "'v'", 'v']);
      await checkPair(rt, source, expected, { testFile });
    }
  }, 60_000);

  it('counts module-only sites before filters and excludes shadowed require and re-exports', async () => {
    const { rt, write, load } = solution();
    write(production, 'export interface I {}; export const v = 1;');
    const source = [
      "import './p';", "import {v} from './p';", "import type {I} from './p';", "import('./p');",
      "require('./p');", "import p = require('./p');", "export * from './p';", "export * from './missing';",
      "function f(require: any) { require('./p'); }",
    ].join('\n');
    write(test, source);
    await load();
    const hits: Expected[] = [];
    let offset = 0;
    for (const line of source.split('\n').slice(0, 6)) {
      hits.push([offset + line.indexOf("'./p'"), "'./p'", null]);
      offset += line.length + 1;
    }
    await checkPair(rt, source, hits);
    const mixed = source + '\nv;';
    write(test, mixed);
    await checkPair(rt, mixed, [[mixed.lastIndexOf('v'), 'v', 'v']]);
    for (const missing of ["import './missing';", 'import(key);', 'require(key);', "import 'ambient';"]) {
      write('src/ambient.d.ts', "declare module 'ambient' {}");
      write('src/hidden.test.ts', missing);
      await checkPair(rt, mixed, [[mixed.lastIndexOf('v'), 'v', 'v']], { cap: 1, incomplete: true });
    }
  }, 60_000);

  it('classifies only the selected lexical paths and validates all patterns and caps', async () => {
    const { dir, rt, write, load } = solution();
    const source = "import {v} from './p';\nv;";
    write(production, 'export const v = 1;');
    for (const folder of ['__tests__', 'tests', '__tests__extra', '.hidden']) {
      mkdirSync(join(dir, 'src', folder));
      write('src/' + folder + '/helper.ts', source.replace('./p', '../p'));
    }
    write('src/contest.ts', source);
    write(test, source);
    write('src/a.spec.tsx', source);
    write('src/.hidden/a.test.ts', source.replace('./p', '../p'));
    write(app, { compilerOptions: { jsx: 'preserve' }, include: ['src'], files: ['src/.hidden/a.test.ts'] });
    await load();
    const state = initState(join(dir, root), 'ws_test');
    for (const name of directions) {
      const forward = name === 'test_reference_map';
      const query = referenceTool(rt, name);
      const tests = async (args = {}) => {
        const { results } = await query(args) as { results: Record<string, { test: string }[]> };
        return forward ? Object.keys(results) : (results[production] ?? []).map((row) => row.test);
      };
      expect(await tests()).toEqual(['src/.hidden/a.test.ts', 'src/__tests__/helper.ts', 'src/a.spec.tsx', test]);
      expect(await tests({ testGlobs: ['**/*.test.*'] })).toEqual([test]);
      expect(await tests({ testGlobs: ['./src\\?.spec.tsx', 'src/contest.ts', 'src/contest.ts'] }))
        .toEqual(['src/a.spec.tsx', 'src/contest.ts']);
      expect(await tests({ testGlobs: ['src/.hidden/**/*.test.*'] })).toEqual(['src/.hidden/a.test.ts']);
      expect(await tests({ files: [forward ? production : test] })).toEqual([]);
      expect(await tests({ files: ['vite.config.ts'] })).toEqual([]);
      await expect(query({ files: ['unknown.ts'] })).rejects.toBeDefined();
      for (const bad of ['', ' ', 'a\0b', '/a', 'C:a', '!x', 'a{b}', '[a]', 'src/!(b).ts', 'src/**.ts', 'a***', 5]) {
        const testGlobs = ['**', bad];
        await expect(query({ testGlobs })).rejects.toMatchObject({ code: 'InvalidArgument' });
        await expect(handle(state, { kind: forward ? 'testReferenceMap' : 'testRelatedFiles', testGlobs }))
          .rejects.toMatchObject({ name: 'InvalidArgumentError' });
      }
      await expect(query({ testGlobs: [] })).rejects.toMatchObject({ code: 'InvalidArgument' });
      for (const cap of [0, 501, 1.5]) await expect(query({ cap })).rejects.toMatchObject({ code: 'InvalidArgument' });
    }
  }, 60_000);

  it('test references count a second target first used after the common occurrence cap', async () => {
    const { rt, write, load } = solution();
    write(production, 'export const v = 1;');
    write('src/q.ts', 'export const q = 2;');
    const prefix = "import { v } from './p'; import { q } from './q';\n";
    const source = prefix + 'v;\n'.repeat(501) + 'q;';
    write(test, source);
    await load();
    const hits: Expected[] = Array.from({ length: 501 }, (_, i) => [prefix.length + 3 * i, 'v', 'v']);
    const late = expectedHit(source, [source.lastIndexOf('q'), 'q', 'q']);
    for (const name of directions) {
      const forward = name === 'test_reference_map';
      const query = referenceTool(rt, name);
      for (const cap of [undefined, 1, 500]) {
        const count = cap ?? 100;
        const selected = hits.slice(0, count).map((hit) => ({
          ...expectedHit(source, hit), ...(forward ? { production } : { test }),
        }));
        expect(await query({ cap })).toEqual({
          total: 502, omitted: 502 - count, truncated: true, projects: [app, node],
          incomplete: false, incompleteProjects: [], results: { [forward ? test : production]: selected },
        });
      }
      if (!forward) {
        expect(await query({ files: ['src/q.ts'], cap: 1 })).toMatchObject({
          total: 1, omitted: 0, results: { 'src/q.ts': [{ ...late, test }] },
        });
      }
    }
  }, 60_000);

  it('fans out across shared members, keeps distinct resolutions and replays explicit projects', async () => {
    const { rt, write, load } = solution();
    const source = "import { v } from 'lib';\nv;";
    write(test, source);
    write(production, 'export const v = 1;');
    write('src/q.ts', 'export const v = 2;');
    write('src/other.test.ts', "import {v} from './p';\nv;");
    for (const [project, lib] of [[app, production], [node, 'src/q.ts']]) {
      write(project!, { compilerOptions: { paths: { lib: ['./' + lib] } }, files: [test, 'src/other.test.ts', production] });
    }
    await load();
    for (const name of directions) {
      const query = referenceTool(rt, name);
      const forward = name === 'test_reference_map';
      const key = forward ? test : production;
      const response = await query({}) as { results: Record<string, unknown[]>; total: number };
      expect(response.total).toBe(3);
      expect(response.results[key]).toHaveLength(2);
      expect(response.results[key]).toMatchObject(forward
        ? [{ project: app, production }, { project: node, production: 'src/q.ts' }]
        : [{ project: app, test: 'src/other.test.ts' }, { project: app, test }]);
      expect(await query({ project: node, files: [key] })).toMatchObject({
        total: 1, results: { [key]: [{ project: node, symbol: 'v' }] },
      });
      expect(await query({ project: app, files: [forward ? test : 'src/q.ts'] })).toMatchObject({ total: forward ? 1 : 0 });
    }
  }, 60_000);

  it.each(['testReferenceMap', 'testRelatedFiles'])('%s discards a partial host and refills the cap from surviving facts', async (kind) => {
    const { dir, write } = solution();
    const shared = 'src/a.test.ts';
    const extraTest = 'src/z.test.ts';
    write(production, 'export const v = 1;');
    for (const file of [shared, test, extraTest]) write(file, "import { v } from './p';\nv;");
    write(app, { files: [shared, test, production] });
    write(node, { files: [shared, extraTest] });
    const state = initState(join(dir, root), 'ws_render');
    const [first, second] = projectsOf(state);
    const fail = new Error('failed rendering');
    const original = first!.sourcePositions.bind(first);
    const spy = vi.spyOn(first!, 'sourcePositions').mockImplementationOnce(original).mockImplementation(() => { throw fail; });
    try {
      expect(await handle(state, { kind, cap: 2 })).toMatchObject({
        projects: [second!.node.path], failed: [{ project: first!.node.path, message: fail.message }],
        incomplete: true, incompleteProjects: [], total: 2, omitted: 0, truncated: false,
        items: [shared, extraTest].map((file) => ({ project: second!.node.path, test: normalizePath(join(dir, file)) })),
      });
      expect(spy).toHaveBeenCalledTimes(2);
      await expect(handle(state, { kind, project: first!.node.path })).rejects.toThrow(fail);
      await expect(handle(state, { kind, files: [join(dir, kind === 'testReferenceMap' ? shared : production)] })).rejects.toThrow(fail);
      const other = vi.spyOn(second!, 'sourcePositions').mockImplementation(() => { throw new Error('second failed'); });
      try {
        await expect(handle(state, { kind })).rejects.toThrow(fail);
      } finally {
        other.mockRestore();
      }
    } finally {
      spy.mockRestore();
    }
  }, 60_000);

  it('keeps import-only barrel sites, direct aliases, JSX and global overloads separate from local names', async () => {
    const { rt, dir, write, load } = solution();
    write(production, 'export const v = 1; export function Box() { return null; } export interface I {}');
    write('src/barrel.ts', "export {v as alias} from './p'; export * from './p';");
    write('src/unrelated.ts', 'export const v = 2;');
    write('src/other.test.ts', 'export const v = 0;');
    write('src/global.ts', 'function live(a: number): number; function live(a: number) { return a; }');
    const testFile = 'src/smoke.spec.tsx';
    const source = [
      "import {alias as a, Box, type I} from './barrel';", "import {v} from './other.test';",
      'type T = I;', 'const el = <Box />;', 'a; v; live(1);', 'const o = { a: "a" }; // a',
      'function shadow(a: number) { return a; }',
    ].join('\n');
    write(testFile, source);
    write(app, { compilerOptions: { jsx: 'preserve' }, include: ['src'] });
    await load();
    const expected: Expected[] = [
      [source.indexOf("'./barrel'"), "'./barrel'", null], [source.indexOf('I;'), 'I', 'I'],
      [source.indexOf('Box />'), 'Box', 'Box'], [source.indexOf('a; v;'), 'a', 'v'], [source.indexOf('live'), 'live', 'live'],
    ];
    for (const name of directions) {
      const forward = name === 'test_reference_map';
      const { results, total, incomplete } = await referenceTool(rt, name)({}) as {
        results: Record<string, object[]>; total: number; incomplete: boolean;
      };
      expect(total).toBe(5);
      expect(incomplete).toBe(false);
      const groups: Record<string, object[]> = {};
      for (const [i, target] of ['src/barrel.ts', production, production, production, 'src/global.ts'].entries()) {
        (groups[forward ? testFile : target] ??= []).push({
          ...expectedHit(source, expected[i]!), ...(forward ? { production: target } : { test: testFile }),
        });
      }
      expect(results).toEqual(groups);
    }
    expect(readFileSync(join(dir, testFile), 'utf8')).toBe(source);
  }, 60_000);

  it('marks conflicting or missing member origins incomplete without selecting a candidate', async () => {
    const { rt, write, load } = solution();
    write(production, 'export interface A { v: number }; export interface B { v: string }; export interface C {}');
    await load();
    for (const [type, incomplete] of [['A | B', true], ['A | C', true], ['A | A', false]] as const) {
      const source = "import { A, B, C } from './p';\ndeclare const x: " + type + ';\nx.v;';
      write(test, source);
      const uses: Expected[] = [[source.indexOf('A |'), 'A', 'A'], [source.lastIndexOf(type.at(-1)!), type.at(-1)!, type.at(-1)!]];
      if (!incomplete) {
        uses[1]![3] = 2;
        uses.push([source.lastIndexOf('v'), 'v', 'v']);
      }
      await checkPair(rt, source, uses, { incomplete });
    }
  }, 60_000);

  it('keeps an imported unique key separate from the member declaration spelling', async () => {
    const { rt, write, load } = solution();
    write('src/key.ts', 'export declare const k: unique symbol;');
    write(production, "import { k as alias } from './key'; declare const other: unique symbol; export const obj = { [alias]: 1, [other]: 2, k: 3 };");
    const source = "import { obj } from './p'; import { k as key } from './key';\nobj[key];";
    write(test, source);
    await load();
    for (const name of directions) {
      const forward = name === 'test_reference_map';
      const obj = expectedHit(source, [source.lastIndexOf('obj'), 'obj', 'obj']);
      const member = expectedHit(source, [source.lastIndexOf('key'), 'key', '[alias]']);
      const key = expectedHit(source, [source.lastIndexOf('key'), 'key', 'k']);
      expect(await referenceTool(rt, name)({})).toMatchObject({
        total: 3, incomplete: false, results: forward
          ? { [test]: [{ ...obj, production }, { ...key, production: 'src/key.ts' }, { ...member, production }] }
          : { [production]: [{ ...obj, test }, { ...member, test }], 'src/key.ts': [{ ...key, test }] },
      });
    }
  }, 60_000);


  it('applies lexical test patterns and prioritizes in-root tests across external endpoints', async () => {
    const { dir, rt, write, load } = solution();
    const sibling = work(version, 'flat');
    const externalTest = normalizePath(join(sibling, 'a.test.ts'));
    const externalProduction = normalizePath(join(sibling, 'lib.ts'));
    writeFileSync(externalProduction, 'export const v = 1;');
    writeFileSync(externalTest, "import {v} from './lib';\nv;");
    write(test, "import {v} from 'lib';\nv;");
    write(app, { files: [externalTest, test], compilerOptions: { paths: { lib: [externalProduction] } } });
    await load();
    const parent = normalizePath(relative(dir, externalTest));
    for (const name of directions) {
      const query = referenceTool(rt, name);
      const forward = name === 'test_reference_map';
      const result = await query({}) as { results: Record<string, unknown[]>; external: string[] };
      expect(result.results).toEqual(forward ? {
        [test]: [expect.objectContaining({ production: externalProduction })],
        [externalTest]: [expect.objectContaining({ production: externalProduction })],
      } : { [externalProduction]: [expect.objectContaining({ test }), expect.objectContaining({ test: externalTest })] });
      expect(new Set(result.external)).toEqual(new Set([externalTest, externalProduction]));
      expect(await query({ cap: 1 })).toMatchObject({ total: 2, omitted: 1, external: [externalProduction] });
      expect(await query({ testGlobs: ['**/*.test.*'] })).toMatchObject({ total: 1, external: [externalProduction] });
      expect(await query({ testGlobs: [parent.replace('a.test.ts', '*.test.ts')] }))
        .toMatchObject({ total: 1, external: expect.arrayContaining([externalTest, externalProduction]) });
    }
  }, 60_000);

  it('keeps exact zero-hit aliases distinct and rejects ambiguous physical aliases before project filters', async () => {
    const { rt, write, link, load } = solution();
    write(production, 'export const v = 1;');
    write(test, "import {v} from './p';\nv;");
    write('src/empty.ts', 'export {};');
    for (const alias of ['left', 'right', 'other']) link('src', alias);
    write(app, { files: [test, 'src/empty.ts'] });
    write(node, { files: ['left/p.ts', 'left/empty.ts', 'right/empty.ts'] });
    await load();
    for (const name of directions) {
      const query = referenceTool(rt, name);
      expect(await query({ files: ['src/empty.ts'], project: node })).toMatchObject({ total: 0, results: {} });
      await expect(query({ files: ['other/empty.ts'], project: app })).rejects.toMatchObject({ code: 'InvalidArgument' });
      const endpoint = name === 'test_reference_map' ? 'other/p.test.ts' : production;
      expect(await query({ files: [endpoint] })).toMatchObject({ total: 1 });
    }
    write(app, '{');
    for (const name of directions) {
      const query = referenceTool(rt, name);
      expect(await query({})).toMatchObject({ total: 0, projects: [node], failed: [{ project: app }], incomplete: true });
      await expect(query({ files: ['other/empty.ts'], project: node })).rejects.toMatchObject({ code: 'InvalidTsconfig' });
      await expect(query({ project: app })).rejects.toMatchObject({ code: 'InvalidTsconfig' });
    }
  }, 60_000);

  it('isolates extraction errors and handles initially broken siblings and subsequent repairs', async () => {
    const { dir, write, rt, load } = solution();
    write(production, 'export const v = 1;');
    write(test, "import {v} from './p';\nv;");
    write(node, '{');
    await load();
    for (const name of directions) {
      expect(await referenceTool(rt, name)({})).toMatchObject({
        projects: [app], failed: [{ project: node, code: 'InvalidTsconfig' }], total: 1, incomplete: true,
      });
    }
    write(node, { files: [test] });
    for (const name of directions) {
      expect(await referenceTool(rt, name)({})).toMatchObject({ projects: [app, node], total: 1, incomplete: false });
    }
    const state = initState(join(dir, root), 'ws_extract');
    const [first, second] = projectsOf(state);
    const fail = new Error('failed test extraction');
    const spy = vi.spyOn(first!, 'testReferences').mockImplementation(() => { throw fail; });
    try {
      for (const kind of ['testReferenceMap', 'testRelatedFiles']) {
        expect(await handle(state, { kind })).toMatchObject({
          projects: [second!.node.path], failed: [{ project: first!.node.path, message: fail.message }],
          incomplete: true, total: 1, items: [{ project: second!.node.path }],
        });
        await expect(handle(state, { kind, project: first!.node.path })).rejects.toThrow(fail);
      }
    } finally {
      spy.mockRestore();
    }
  }, 60_000);

  it('excludes production-only and re-export gaps, but retains unresolved documentation and dynamic namespace gaps', async () => {
    const { rt, dir, write, load } = solution();
    const config = JSON.parse(readFileSync(join(dir, app), 'utf8'));
    write(app, { ...config, compilerOptions: { ...config.compilerOptions, allowJs: true, checkJs: true } });
    write(production, "import './missing'; export const v = 1;");
    write(test, "export * from './missing';");
    await load();
    for (const source of [
      '', "/** @import {A} from './missing' */", "/** @type {import('./missing').A} */ let a;",
      "import * as ns from './p'; const key = String(1); ns[key];",
    ]) {
      write('src/gap.test.js', source);
      for (const name of directions) {
        const result = await referenceTool(rt, name)({ files: [name === 'test_reference_map' ? test : 'src/app.ts'] });
        expect(result).toMatchObject({ total: 0, incomplete: !!source, incompleteProjects: source ? [app] : [] });
      }
    }
  }, 60_000);

  it.each(['testReferenceMap', 'testRelatedFiles'])('%s reselects an alias after the exact zero-hit graph fails rendering', async (kind) => {
    const { dir, write, link } = solution();
    write(production, 'export const v = 1;');
    write(test, "import { v } from 'shared';\nv;");
    const entry = kind === 'testReferenceMap' ? './p.test' : './p';
    write('src/entry.ts', "import '" + entry + "'; import './other.test';");
    write('src/other.test.ts', "import { v } from './other';\nv;");
    write('src/other.ts', 'export const v = 2;');
    link('src', 'alias');
    write(app, { files: ['src/entry.ts'] });
    write(node, { files: ['alias/p.test.ts', 'src/other.test.ts'], compilerOptions: { paths: { shared: ['./alias/p.ts'] } } });
    const state = initState(join(dir, root), 'ws_reselect');
    const [first, second] = projectsOf(state);
    const target = kind === 'testReferenceMap' ? test : production;
    const trigger = kind === 'testReferenceMap' ? 'src/other.test.ts' : 'src/other.ts';
    const spy = vi.spyOn(first!, 'sourcePositions').mockImplementation(() => { throw new Error('render failed'); });
    try {
      expect(await handle(state, { kind, files: [join(dir, target), join(dir, trigger)] })).toMatchObject({
        total: 2, omitted: 0, projects: [second!.node.path], failed: [{ project: first!.node.path }],
        items: ['alias/p.test.ts', 'src/other.test.ts'].map((file) => ({
          project: second!.node.path, test: normalizePath(join(dir, file)),
        })),
      });
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  }, 60_000);

  function coverage(rt: Runtime) {
    const tool = SPINE_TOOLS.find((entry) => entry.name === 'type_coverage');
    expect(tool, 'missing descriptor: type_coverage').toBeDefined();
    expect(tool!.readOnly).toBe(true);
    return (args = {}) => tool!.run(rt, args) as Promise<ReturnType<typeof typeCoverageResult>>;
  }

  it('type_coverage counts declaration sites and separates direct annotations from inferred any', async () => {
    const { write, load, rt } = solution();
    const query = coverage(rt);
    const files = ['sites.ts', 'doc.js'];
    write(root, { files, compilerOptions: { strict: true, allowJs: true, checkJs: true, noEmit: true, target: 'ES2022' } });
    write('sites.ts', `type A = any;
declare const source: A;
const direct: any = source, alias: A = source, inferred = source, cast = 1 as any;
const safe: unknown = source, array: any[] = [];
const { field: chosen, pair: [leaf] }: { field: any; pair: [A] } = source;
function f(x: any, y): A { return y }
const arrow = (z: unknown) => source;
class C { #p: any; constructor(public prop: any) {} get g(){return source} set g(v: any){} }
interface I { p: any; m(x: unknown): any; (y: any): A; new(): any }
type Fn = (s: string) => any;
const obj = { field: source, source, ['a']: 1 };`);
    write('doc.js', `/** @type {any} */ const j=1;
/** @param {any} x @returns {any} */ function g(x){return x}
/** @type {*} */ const h=(p)=>p;`);
    await load();
    expect(await query()).toMatchObject({ total: 38, explicitAny: 18, inferredAny: 11, coverage: 9 / 38 });
    expect(await query({ files: ['doc.js'] })).toMatchObject({
      total: 6, explicitAny: 4, inferredAny: 2, coverage: 0,
      results: locations([
        ['variable', 'explicit', 'j', 25], ['return', 'explicit', 'g', 76], ['parameter', 'explicit', 'x', 78],
        ['variable', 'explicit', 'h', 114], ['return', 'inferred', null, 116, 6], ['parameter', 'inferred', 'p', 117],
      ]),
    });
    expect(await query({ files: ['sites.ts'] })).toMatchObject({
      total: 32, explicitAny: 14, inferredAny: 9, coverage: 9 / 32, omitted: 0, truncated: false,
      results: locations([
        ['variable', 'explicit', 'source', 28], ['variable', 'explicit', 'direct', 45],
        ['variable', 'explicit', 'alias', 67], ['variable', 'inferred', 'inferred', 86],
        ['variable', 'inferred', 'cast', 105], ['variable', 'inferred', 'chosen', 186],
        ['variable', 'inferred', 'leaf', 201], ['property', 'explicit', 'field', 212],
        ['return', 'explicit', 'f', 255], ['parameter', 'explicit', 'x', 257], ['parameter', 'inferred', 'y', 265],
        ['return', 'inferred', null, 298, 22], ['property', 'explicit', '#p', 332],
        ['parameter', 'explicit', 'prop', 360], ['return', 'inferred', 'g', 378], ['parameter', 'explicit', 'v', 403],
        ['property', 'explicit', 'p', 429], ['return', 'explicit', 'm', 437],
        ['return', 'explicit', null, 457, 12], ['parameter', 'explicit', 'y', 458],
        ['return', 'explicit', null, 493, 18], ['property', 'inferred', 'field', 527],
        ['property', 'inferred', 'source', 542],
      ]),
    });
  });

  type Hit = [kind: 'variable' | 'parameter' | 'return' | 'property', classification: 'explicit' | 'inferred',
    name: string | null, start: number, length?: number];

  function locations(hits: Hit[]) {
    return hits.map(([kind, classification, name, start, length = name!.length]) =>
      ({ kind, classification, name, start, length }));
  }

  it('type_coverage distinguishes assignment targets from literal properties, including defaults and loop inputs', async () => {
    const { write, load, rt } = solution();
    const files = ['a.ts', 'b.ts', 'c.ts', 'wrappers.ts'];
    write(root, { files, compilerOptions: { strict: true, moduleDetection: 'force' } });
    write('a.ts', 'let x: any; let obj: {x: any}; ({x} = obj); ({x:x} = obj); for ({x} of [obj]) {} const v = {x};');
    write('b.ts', `let x: any = 0; let obj: any = {};
({a:[{b: x = {fallback:x}}], x = {short:x}, [{key:"a"}.key as "a"]: x} = {a:obj});
for ([{loop:x}] of [[{loop:x}]]) { ({x} = obj); }
for (const k in {input:x}) { const v = {body:x}; }`);
    write('c.ts', 'let x: any = 0; for ({length:x} in {input:x}) {}');
    write('wrappers.ts', 'let x: any; ({a: (({b:x}) as any), ...{c:x}} = {d:x}); [{e:x}!, ...[{f:x}]] = [{g:x}]; ' +
      '({h: ({i:x} satisfies any), j: (<any>{k:x})} = {l:x}); ({m: {n:x}.p, o: x[{q:x}]} = {r:x});');
    await load();
    const query = coverage(rt);
    const cases: [string, number, number, number, Hit[]][] = [
      ['a.ts', 5, 2, 1, [
        ['variable', 'explicit', 'x', 4], ['property', 'explicit', 'x', 22], ['property', 'inferred', 'x', 92],
      ]],
      ['b.ts', 11, 2, 6, [
        ['variable', 'explicit', 'x', 4], ['variable', 'explicit', 'obj', 20],
        ['property', 'inferred', 'fallback', 49], ['property', 'inferred', 'short', 69],
        ['property', 'inferred', 'a', 109], ['property', 'inferred', 'loop', 140],
        ['property', 'inferred', 'input', 185], ['property', 'inferred', 'body', 208],
      ]],
      ['c.ts', 2, 1, 1, [['variable', 'explicit', 'x', 4], ['property', 'inferred', 'input', 36]]],
      ['wrappers.ts', 7, 1, 6, [
        ['variable', 'explicit', 'x', 4], ['property', 'inferred', 'd', 48], ['property', 'inferred', 'g', 80],
        ['property', 'inferred', 'l', 135], ['property', 'inferred', 'n', 148],
        ['property', 'inferred', 'q', 162], ['property', 'inferred', 'r', 172],
      ]],
    ];
    for (const [file, total, explicitAny, inferredAny, hits] of cases) {
      expect(await query({ files: [file] })).toMatchObject({
        total, explicitAny, inferredAny, coverage: (total - explicitAny - inferredAny) / total, results: locations(hits),
      });
    }
  });

  it('type_coverage uses effective types and counts each declaration, including overloads and binding leaves', async () => {
    const { write, load, rt } = solution();
    const cases: [string, string, number, number, number, Hit[]][] = [
      ['aliases.ts', `import type { A } from './types';
const x: A = 1, y: typeof x = 1, z: A | number = 1, n: A[] = [], i: Array<A>[number] = 1;
const safe: never = fail();
declare function fail(): never;
function guard(x: any): x is any { return true }`, 9, 5, 0, [
        ['variable', 'explicit', 'x', 40], ['variable', 'explicit', 'y', 50], ['variable', 'explicit', 'z', 67],
        ['variable', 'explicit', 'i', 99], ['parameter', 'explicit', 'x', 199],
      ]],
      ['missing.ts', 'const x: Missing=1; const y=x; let plain;', 3, 1, 2, [
        ['variable', 'explicit', 'x', 6], ['variable', 'inferred', 'y', 26], ['variable', 'inferred', 'plain', 35],
      ]],
      ['comments.ts', `/** @type {any} */ const j=1;
/** @param {any} x @returns {any} */ function g(x){return x}`, 3, 0, 2, [
        ['return', 'inferred', 'g', 76], ['parameter', 'inferred', 'x', 78],
      ]],
      ['overloads.ts', `function f(a: string): any;
function f(a: number): number;
function f(a: any){return a}
const fn = function (b: any) {return b};`, 9, 3, 2, [
        ['return', 'explicit', 'f', 9], ['return', 'inferred', 'f', 68], ['parameter', 'explicit', 'a', 70],
        ['return', 'inferred', null, 99, 28], ['parameter', 'explicit', 'b', 109],
      ]],
      ['bindings.ts', `declare const obj: any;
function fn({x: [a, , b = obj, ...c], ...rest}: any) {
  const {k: [d, , e = obj, ...f], ...other} = obj;
  return obj;
}`, 10, 1, 9, [
        ['variable', 'explicit', 'obj', 14], ['return', 'inferred', 'fn', 33],
        ['parameter', 'inferred', 'a', 41], ['parameter', 'inferred', 'b', 46], ['parameter', 'inferred', 'c', 58],
        ['parameter', 'inferred', 'rest', 65],
        ['variable', 'inferred', 'd', 92], ['variable', 'inferred', 'e', 97], ['variable', 'inferred', 'f', 109],
        ['variable', 'inferred', 'other', 116],
      ]],
      ['keys.ts', `declare const sym: unique symbol, dynamic: string, a: any;
const o = {['literal']: a, [sym]: a, [dynamic]: a, 1: a, 'k': a};
class C { accessor top: any; [sym]: any; }`, 10, 3, 4, [
        ['variable', 'explicit', 'a', 51], ['property', 'inferred', "['literal']", 70],
        ['property', 'inferred', '[sym]', 86], ['property', 'inferred', '1', 110],
        ['property', 'inferred', "'k'", 116], ['property', 'explicit', 'top', 144], ['property', 'explicit', '[sym]', 154],
      ]],
      ['ambient.d.ts', `declare function api(this: any, ...args: any[]): any;
interface I { [x: string]: any; new(p: any): any; cb: (q: any) => any; }`, 8, 5, 0, [
        ['return', 'explicit', 'api', 17], ['parameter', 'explicit', 'this', 21],
        ['parameter', 'explicit', 'p', 90], ['return', 'explicit', null, 108, 15], ['parameter', 'explicit', 'q', 109],
      ]],
      ['context.ts', 'const context: (x:any)=>any = n=>n;', 5, 2, 2, [
        ['return', 'explicit', null, 15, 12], ['parameter', 'explicit', 'x', 16],
        ['parameter', 'inferred', 'n', 30], ['return', 'inferred', null, 30, 4],
      ]],
      ['loops.ts', 'const a: any = 1; try {} catch (e) { for (const q of a) {} }', 3, 1, 1, [
        ['variable', 'explicit', 'a', 6], ['variable', 'inferred', 'q', 48],
      ]],
    ];
    write(root, { files: cases.map(([file]) => file), compilerOptions: { strict: true, moduleDetection: 'force', target: 'ES2022' } });
    write('types.ts', 'export type A = any;');
    for (const [file, text] of cases) write(file, text);
    await load();
    const query = coverage(rt);
    for (const [file, , total, explicitAny, inferredAny, hits] of cases) {
      expect(await query({ files: [file] }), file).toMatchObject({
        total, explicitAny, inferredAny, coverage: (total - explicitAny - inferredAny) / total, results: locations(hits),
      });
    }
  });

  it('type_coverage caps only any locations and retains the full denominator across refresh', async () => {
    const { write, load, rt } = solution();
    write(root, { files: ['cap.ts', 'unicode.ts', 'empty.ts'] });
    const names = Array.from({ length: 501 }, (_, i) => 'x' + i);
    write('cap.ts', 'const safe = 1;\n' + names.map((name) => 'let ' + name + ': any;').join('\n'));
    write('empty.ts', 'export {};');
    write('unicode.ts', '\uFEFF//😀\r\nconst π: any = 0;\r\nconst z = () => π;');
    await load();
    const query = coverage(rt);
    for (const cap of [1, undefined, 500]) {
      const count = cap ?? 100;
      const result = await query({ files: ['cap.ts'], cap });
      expect(result).toMatchObject({
        total: 502, explicitAny: 501, inferredAny: 0, coverage: 1 / 502, omitted: 501 - count, truncated: true,
      });
      expect(result.results.map((row) => row.name)).toEqual(names.slice(0, count));
    }
    expect(await query({ files: ['empty.ts'] })).toMatchObject({ total: 0, coverage: null, results: [] });
    expect(await query({ files: ['unicode.ts'], cap: 2 })).toMatchObject({
      total: 3, explicitAny: 1, inferredAny: 1, coverage: 1 / 3, omitted: 0, truncated: false,
      results: [
        { kind: 'variable', name: 'π', start: 12, length: 1, line: 2, character: 7 },
        { kind: 'return', name: null, start: 35, length: 7, line: 3, character: 11 },
      ],
    });
    write('cap.ts', 'const safe = 1;');
    expect(await query({ files: ['cap.ts'] })).toMatchObject({ total: 1, coverage: 1, results: [] });
    const schema = z.object(SPINE_TOOLS.find((tool) => tool.name === 'type_coverage')!.inputSchema);
    for (const cap of [0, 501, 1.5]) {
      expect(schema.safeParse({ cap }).success).toBe(false);
      await expect(query({ cap })).rejects.toMatchObject({ code: 'InvalidArgument' });
    }
  });

  it('type_coverage uses the first owner before filtering and preserves healthy results across config failures', async () => {
    const { dir, write, rt } = solution();
    const config = (first: string, second: string) =>
      write('src/tsconfig.json', { files: [], ...references(first, second) });
    config('loose.json', 'strict.json');
    write('src/loose.json', { compilerOptions: { strict: false }, files: ['shared.ts', 'empty.ts'] });
    write('src/strict.json', { compilerOptions: { strict: true }, files: ['shared.ts', '../outside.d.ts'] });
    write('src/shared.ts', "import './dep'; export const undecided = null; export function roundtrip(a){return a}; export let plain;");
    write('src/dep.ts', 'export const imported: any = 1;');
    write('src/empty.ts', 'export {};');
    write('outside.d.ts', 'declare const outside: any;');
    const external = normalizePath(join(dir, 'outside.d.ts'));
    const load = () => rt.load(join(dir, 'src/tsconfig.json'));
    await load();
    const query = coverage(rt);
    const shared = { files: ['shared.ts', './shared.ts'] };
    expect(await query(shared)).toMatchObject({ total: 4, inferredAny: 4, coverage: 0 });
    expect(await query({ ...shared, project: 'strict.json' })).toMatchObject({ total: 0, coverage: null });
    const answer = await query();
    expect(answer).toMatchObject({
      total: 6, explicitAny: 2, inferredAny: 4, projects: ['loose.json', 'strict.json'], external: [external],
      results: [
        { project: 'loose.json', source: 'dep.ts', name: 'imported' },
        ...['undecided', 'roundtrip', 'a', 'plain'].map((name) => ({ project: 'loose.json', source: 'shared.ts', name })),
        { project: 'strict.json', source: external, name: 'outside' },
      ],
    });
    for (const { project, source } of answer.results) {
      expect((await query({ project, files: [source] })).results).toEqual(answer.results.filter((row) => row.source === source));
    }
    expect(await query({ files: ['empty.ts'] })).toMatchObject({ total: 0, results: [] });
    config('strict.json', 'loose.json');
    await load();
    expect(await query(shared)).toMatchObject({ total: 4, inferredAny: 3, coverage: 1 / 4 });
    write('src/strict.json', '{broken');
    expect(await query()).toMatchObject({
      total: 1, explicitAny: 1, inferredAny: 0, incomplete: true, projects: ['loose.json'],
      failed: [{ project: 'strict.json', code: 'InvalidTsconfig' }],
      results: [{ source: 'dep.ts', project: 'loose.json' }],
    });
    await expect(query({ project: 'strict.json' })).rejects.toMatchObject({ code: 'InvalidTsconfig' });
    await expect(query({ ...shared, project: 'loose.json' })).rejects.toMatchObject({ code: 'InvalidTsconfig' });
  });

  it('type_coverage chooses one physical spelling and rejects ambiguous aliases even for empty sources', async () => {
    const { write, load, link, rt } = linkedRoot();
    link('real', 'third');
    write('real/tsconfig.json', { files: [], ...references('./child.json', '../real/child.json') });
    write('real/child.json', { files: ['a.ts'] });
    write('real/a.ts', 'const a: any = 1;');
    await load();
    const query = coverage(rt);
    expect(await query()).toMatchObject({ total: 1, results: [{ project: 'child.json', source: configured[0] }] });
    for (const [i, source] of configured.entries()) {
      const project = i ? '../real/child.json' : 'child.json';
      expect(await query({ project, files: [source] })).toMatchObject({ total: 1, results: [{ project, source }] });
    }
    expect(await query({ project: 'child.json', files: [configured[1]] })).toMatchObject({ total: 0 });
    await expect(query({ files: [third] })).rejects.toMatchObject({ code: 'InvalidArgument' });
    write('real/a.ts', 'export {};');
    await expect(query({ files: [third] })).rejects.toMatchObject({ code: 'InvalidArgument' });
    write('real/tsconfig.json', { files: ['a.ts'] });
    await load();
    write('real/a.ts', 'const a: any = 1;');
    expect(await query({ files: [third] })).toMatchObject({ total: 1, results: [{ source: configured[0] }] });
  });

  function duplicates(rt: Runtime) {
    const tool = SPINE_TOOLS.find((entry) => entry.name === 'find_duplicated_code');
    expect(tool, 'missing descriptor: find_duplicated_code').toBeDefined();
    return (args = {}) => tool!.run(rt, args) as Promise<ReturnType<typeof duplicatedCodeResult>>;
  }

  const calls = 'a(1); b(2); c(3); d(4);';

  it('find_duplicated_code returns exact UTF-16 ranges without leading or trailing trivia', async () => {
    const { write, load, rt } = solution();
    write(root, { files: ['a.ts', 'b.ts'] });
    const prefix = '/** @type {string} */\r\n/*😀*/ ';
    const spaced = 'a(1); // 😀\r\n b(2); c(3); d(4);';
    write('a.ts', '\uFEFF' + prefix + spaced + ' // tail');
    write('b.ts', calls + '\n');
    await load();
    expect(await duplicates(rt)({ minTokens: 20 })).toEqual({
      projects: [root], total: 1, omitted: 0, truncated: false, incomplete: false,
      results: [{
        tokenCount: 20, occurrenceCount: 2, omittedOccurrences: 0,
        occurrences: [
          { project: root, source: 'a.ts', start: prefix.length, length: spaced.length, line: 2, character: 8 },
          { project: root, source: 'b.ts', start: 0, length: calls.length, line: 1, character: 1 },
        ],
      }],
    });
  });

  async function duplicatePair(left: string, right: string, extension = 'ts') {
    const { write, load, rt } = solution();
    const files = ['a.' + extension, 'b.' + extension] as const;
    write(root, { files, compilerOptions: { jsx: 'preserve', allowJs: true, types: [] } });
    write(files[0], left);
    write(files[1], right);
    await load();
    const query = duplicates(rt);
    return { query, write, files };
  }

  it.each([19, 20, 49, 50, 499, 500, 501])('find_duplicated_code checks the threshold at %i tokens', async (count) => {
    const text = Array.from({ length: count }, (_, i) => 'v' + i).join(' ');
    const { query } = await duplicatePair(text, text);
    for (const minTokens of [20, undefined, 500]) {
      const expected = count >= (minTokens ?? 50) ? 1 : 0;
      expect(await query({ minTokens })).toMatchObject({
        total: expected, results: expected ? [{ tokenCount: count, occurrenceCount: 2 }] : [],
      });
    }
  });

  it('find_duplicated_code validates minTokens at both the schema and the worker', async () => {
    const { query } = await duplicatePair(calls, calls);
    const schema = z.object(SPINE_TOOLS.find((tool) => tool.name === 'find_duplicated_code')!.inputSchema);
    for (const minTokens of [19, 501, 20.5, '20']) {
      expect(schema.safeParse({ minTokens }).success).toBe(false);
      await expect(query({ minTokens })).rejects.toMatchObject({ code: 'InvalidArgument' });
    }
    for (const minTokens of [20, 500]) expect(schema.safeParse({ minTokens }).success).toBe(true);
  });

  it('find_duplicated_code preserves identifiers and literal values across refresh', async () => {
    const { query, write, files } = await duplicatePair(calls, calls);
    for (const changed of [calls.replace('c', 'e'), calls.replace('3', '0')]) {
      write(files[1], changed);
      expect(await query({ minTokens: 20 })).toMatchObject({ results: [], total: 0 });
    }
    write(files[1], calls.replace('3', '0x3'));
    expect(await query({ minTokens: 20 })).toMatchObject({ results: [{ tokenCount: 20 }], total: 1 });
  });

  it.each([
    ['identifier and string escapes', 'a("x")', '\\u0061("\\x78")', 'a("y")'],
    ['numeric values', 'a(0x10)', 'a(1_6)', 'a(17)'],
    ['bigint precision', 'a(0x20000000000001n)', 'a(9007199254740993n)', 'a(9007199254740992n)'],
    ['private names', 'class C { #a; }', 'class C{#a;}', 'class C{#b;}'],
    ['regular expressions', 'a(/x/g)', 'a( /x/g )', 'a(/x/i)'],
    ['division', 'a(x/y)', 'a(x / y)', 'a(x * y)'],
    ['shift', 'a(x>>y)', 'a(x >> y)', 'a(x > > y)'],
    ['generic closers', 'a<B<C>>()', 'a<B<C> >()', 'a<B<C>>=()'],
    ['template segments', 'a(`x${q}y${z}w`)', 'a(`x${q}\\x79${z}w`)', 'a(`x${q}Y${z}w`)'],
    ['empty strings', 'a("")', "a('')", "a(' ')"],
    ['JSX text', '<b> /*x*/ </b>', '<b> /*x*/ </b>', '<b> /*y*/ </b>'],
    ['JSX whitespace', '<b> </b>', '<b> </b>', '<b>  </b>'],
  ])('find_duplicated_code compares %s in compiler context', async (_, left, right, changed) => {
    const code = (s: string) => s + ';' + calls;
    const { query, write, files } = await duplicatePair(code(left), code(right), 'tsx');
    const result = await query({ minTokens: 20 });
    expect(result).toMatchObject({ total: 1, results: [{ occurrences: [{ length: code(left).length }, { length: code(right).length }] }] });
    write(files[1], code(changed));
    const after = await query({ minTokens: 20 });
    expect(after.total).toBe(1);
    const changedGroup = after.results[0]!;
    expect(changedGroup.occurrences[0]!.start).toBeGreaterThan(0);
    expect(changedGroup.occurrences[1]!.start).toBeGreaterThan(0);
  });

  it('find_duplicated_code ignores hashbangs and attached JSDoc', async () => {
    const prefix = '#!/usr/bin/env node\n/** `param {string} x */\n';
    const text = 'function f(x) {' + calls + '}';
    const { query } = await duplicatePair(prefix + text, text, 'js');
    expect(await query({ minTokens: 20 })).toMatchObject({
      total: 1, results: [{ occurrences: [{ start: prefix.length, length: text.length }, { start: 0, length: text.length }] }],
    });
  });

  it.each([
    ['0x1', '0x2'], ["'foo'", "'bar'"], ['1n', '2n'], ['`x`', '`y`'], ['\\', '§'],
    ['#a', '#b'],
  ])('find_duplicated_code preserves recovered spellings %s and %s', async (left, right) => {
    const code = (s: string) => s.startsWith('#')
      ? 'type T = Foo.' + s + '; a(1); b(2); c(3)'
      : 'function f(' + s + '){}a(1);b(2);c(3)';
    const { query, write, files } = await duplicatePair(code(left), code(right));
    expect(await query({ minTokens: 20 })).toMatchObject({ total: 0, results: [], incomplete: false });
    write(files[1], code(left));
    expect(await query({ minTokens: 20 })).toMatchObject({
      total: 1, incomplete: false, results: [{ tokenCount: 21, occurrences: [
        { start: 0, length: code(left).length }, { start: 0, length: code(left).length },
      ] }],
    });
  });

  it.each(['', '${q}'])('find_duplicated_code normalizes physical endings but preserves tagged escapes %s', async (expression) => {
    const tagged = (s: string) => 'tag`x' + expression + s + 'y`;a(1);b(2);c(3);d(4)';
    const { query, write, files } = await duplicatePair(tagged('\n'), tagged('\r\n'));
    for (const ending of ['\r\n', '\r']) {
      write(files[1], tagged(ending));
      expect(await query({ minTokens: 20 })).toMatchObject({
        total: 1, results: [{ tokenCount: expression ? 24 : 22, occurrences: [
          { start: 0, length: tagged('\n').length }, { start: 0, length: tagged(ending).length },
        ] }],
      });
    }
    write(files[0], tagged('\\n').slice(0, -2));
    write(files[1], tagged('\\x0a').slice(0, -2));
    expect(await query({ minTokens: 20 })).toMatchObject({ total: 0, results: [] });
  });

  it('find_duplicated_code retains all partners across first owners, including imported and external files', async () => {
    const { dir, write, rt } = solution();
    const configure = () => write('src/app.json', { files: ['main.ts', 'empty.ts'] });
    write('src/tsconfig.json', { files: [], ...references('app.json', 'node.json', 'empty.json') });
    configure();
    write('src/node.json', { files: ['main.ts', '../outside.d.ts'] });
    write('src/empty.json', { files: [] });
    write('src/empty.ts', '');
    write('src/main.ts', "import './dep';" + calls);
    write('src/dep.ts', calls);
    write('outside.d.ts', calls);
    const external = normalizePath(join(dir, 'outside.d.ts'));
    await rt.load(join(dir, 'src/tsconfig.json'));
    const query = duplicates(rt);
    const occurrences = [
      { project: 'app.json', source: 'dep.ts' },
      { project: 'app.json', source: 'main.ts' },
      { project: 'node.json', source: external },
    ];
    for (const site of occurrences) {
      expect(await query({ project: site.project, files: [site.source], minTokens: 20 })).toMatchObject({
        total: 1, incomplete: false, external: [external], results: [{ tokenCount: 20, occurrenceCount: 3, occurrences }],
      });
    }
    for (const filter of [{ project: 'node.json', files: ['main.ts'] }, { files: ['empty.ts'] }, { project: 'empty.json' }]) {
      expect(await query({ ...filter, minTokens: 20 })).toMatchObject({ total: 0, results: [] });
    }
    await expect(query({ files: ['missing.ts'] })).rejects.toMatchObject({ code: 'FileNotFound' });
    write('src/app.json', '{broken');
    expect(await query({ minTokens: 20 })).toMatchObject({
      total: 1, incomplete: true, failed: [{ project: 'app.json', code: 'InvalidTsconfig' }],
      results: [{ occurrenceCount: 2, occurrences: [
        { project: 'node.json', source: external }, { project: 'node.json', source: 'dep.ts' },
      ] }],
    });
    await expect(query({ project: 'node.json', files: ['main.ts'] })).rejects.toMatchObject({ code: 'InvalidTsconfig' });
    configure();
    expect(await query({ minTokens: 20 })).toMatchObject({ incomplete: false, results: [{ occurrences }] });
    write('src/node.json', { files: ['main.ts', '../outside.d.ts', 'missing.ts'] });
    expect(await query({ minTokens: 20 })).toMatchObject({
      incomplete: true, failed: [{ project: 'node.json', code: 'SourceUnreadable' }],
      results: [{ occurrenceCount: 2, occurrences: occurrences.slice(0, 2) }],
    });
    await expect(query({ files: [external] })).rejects.toMatchObject({ code: 'SourceUnreadable' });
    write('src/missing.ts', '');
    expect(await query({ minTokens: 20 })).toMatchObject({ incomplete: false, results: [{ occurrences }] });
  });

  it('find_duplicated_code chooses one physical spelling and preserves exact filters before aliases', async () => {
    const { write, load, link, rt } = linkedRoot();
    link('real', 'third');
    write('real/tsconfig.json', { files: [], ...references('./child.json', '../real/child.json') });
    write('real/child.json', { files: ['a.ts', 'b.ts'] });
    write('real/a.ts', calls);
    write('real/b.ts', '');
    await load();
    const query = duplicates(rt);
    expect(await query({ minTokens: 20 })).toMatchObject({ total: 0, results: [] });
    write('real/b.ts', calls);
    for (const [i, source] of configured.entries()) {
      const project = i ? '../real/child.json' : 'child.json';
      const answer = await query({ project, files: [source], minTokens: 20 });
      expect(answer).toMatchObject({
        total: 1, results: [{ occurrenceCount: 2, occurrences: expect.arrayContaining([{ project, source, start: 0,
          length: calls.length, line: 1, character: 1 }]) }],
      });
    }
    expect(await query({ project: 'child.json', files: [configured[1]], minTokens: 20 })).toMatchObject({ total: 0 });
    await expect(query({ files: [third], minTokens: 20 })).rejects.toMatchObject({ code: 'InvalidArgument' });
    write('real/tsconfig.json', { files: ['a.ts', 'b.ts'] });
    await load();
    expect(await query({ files: [third], minTokens: 20 })).toMatchObject({ total: 1, results: [{ occurrenceCount: 2 }] });
  });

  it('find_duplicated_code retains the filtered start beyond the shared sample budget', async () => {
    const { query, files } = await duplicatePair(';'.repeat(530), ';'.repeat(20) + 'x');
    const result = await query({ files: [files[1]], minTokens: 20, cap: 1 });
    expect(result).toMatchObject({ total: 1, omitted: 0, truncated: true, results: [{
      occurrenceCount: 512, omittedOccurrences: 10, tokenCount: 20,
    }] });
    expect(result.results[0]!.occurrences).toHaveLength(502);
    expect(result.results[0]!.occurrences.at(-1)).toMatchObject({ source: files[1], start: 0, length: 20 });
  });

  function unusedFixture() {
    const fixture = solution();
    const { rt, write, load } = fixture;
    const scan = (args: Parameters<typeof findUnusedSymbolsTool.run>[1] = {}) => findUnusedSymbolsTool.run(rt, args);
    const configure = (files: string[], compilerOptions: object = {}) =>
      write(root, { files, compilerOptions: { types: [], module: 'esnext', moduleResolution: 'bundler', ...compilerOptions } });
    const names = async (args: Parameters<typeof scan>[0]) => (await scan(args)).results.map((row) => row.name);
    return { ...fixture, configure, scan, names };
  }

  it.each([false, true])('find_unused_symbols maps compiler spans to unused leaves with unused checks %s', async (enabled) => {
    const { rt, write, load, scan, configure } = unusedFixture();
    configure(['main.ts'], { noUnusedLocals: enabled, noUnusedParameters: enabled });
    write('lib.ts', 'export default 1; export const used=1, unused=1, whole=1; export type Keep=string; export type Drop=string');
    const source = "import base, { used, unused } from './lib';\nimport type { Keep, Drop } from './lib';\nimport * as ns from './lib';\nimport { whole } from './lib';\nconst hidden = 1;\ntype U = string;\nfunction one<A>(param: number) {}\nfunction both<B,C>() {}\nfunction pair<D,E>(arg:D) { return arg }\nclass Holder { private field = 1; #hidden = 2; private get status() { return 1 } }\nconst a=1, b=2;\nconst c=1, d=2;\nconst {key: alias, sub: [first, , ...rest]} = {key: 1, sub: [1,2,3]};\nconst {x, y: z = 0} = {x:1, y:2};\nconst publicName = base + used + c + x;\nexport { publicName, one, both, pair, Holder };\nexport type Good = Keep;\nconst bad: number = \"bad\";\nexport { bad };\nexport class Other { constructor(private prop: string) {} }\nconst {u, v: w} = {u:1,v:2};";
    write('main.ts', source);
    await load();
    const expected = [
      ['hidden', 6133], ['U', 6196], ['A', 6133], ['param', 6133], ['B', 6205], ['C', 6205], ['E', 6133],
      ['field', 6133], ['#hidden', 6133], ['status', 6133], ['a', 6199], ['b', 6199], ['d', 6133], ['alias', 6133], ['first', 6133], ['rest', 6133],
      ['z', 6133], ['prop', 6138], ['u', 6198], ['w', 6198],
    ] as const;
    const rows = (await scan({ entryPoints: ['main.ts'], files: ['main.ts'] })).results;
    expect(await imports(rt)({ files: ['main.ts'] })).toMatchObject({
      total: 4, results: [
        binding(source, 'unused', 'partial'), binding(source, 'Drop', 'partial', 'named', true),
        binding(source, 'ns', 'whole', 'namespace'), binding(source, 'whole', 'whole'),
      ],
    });
    expect(rows.map((row) => [row.name, 'code' in row ? row.code : null])).toEqual(expected);
    for (const row of rows) {
      expect(row.evidence).toBe('local');
      expect(source.slice(row.start, row.start + row.length)).toBe(row.name);
      const prefix = source.slice(0, row.start).split('\n');
      expect([row.line, row.character]).toEqual([prefix.length, prefix.at(-1)!.length + 1]);
    }
  });

  function imports(rt: Runtime) {
    const tool = SPINE_TOOLS.find((entry) => entry.name === 'find_unused_imports');
    expect(tool, 'missing descriptor: find_unused_imports').toBeDefined();
    return (args = {}) => tool!.run(rt, args);
  }

  function binding(
    text: string, name: string, usage: 'partial' | 'whole', kind = 'named', typeOnly = false, specifier = './lib',
  ) {
    const start = text.indexOf(name);
    const prefix = text.slice(0, start).split('\n');
    return {
      project: root, source: 'main.ts', name, kind, specifier, typeOnly, usage, start, length: name.length,
      line: prefix.length, character: prefix.at(-1)!.length + 1,
    };
  }

  it('find_unused_imports distinguishes aliases, keys, shadowing, re-exports and uses inside dead code', async () => {
    const { rt, configure, write, load } = unusedFixture();
    configure(['main.ts'], { verbatimModuleSyntax: true, isolatedModules: true });
    write('lib.ts', 'export default 1; export const v=1; export type T = string;');
    const text = [
      "import shadow, { v as use, type T as Keep, type T as Drop } from './lib';",
      "import type { T as K, T as Discard } from './lib';",
      "import dead, * as ns from './lib';",
      "import { v as one, v as two, v as re, v as asType } from './lib';",
      "import { v as copy, v as other } from './lib';",
      "import './effects'; import {} from './lib';",
      "export { re }; export { v as copy } from './lib';",
      "export type { K }; export type Query = typeof asType;",
      "export const object = { one, two: 1, shadow: 1 };",
      "function hidden(shadow: number) { return shadow + use; }",
      "export type Alive = Keep;",
    ].join('\n');
    write('main.ts', text);
    await load();
    const results = [
      binding(text, 'shadow', 'partial', 'default'), binding(text, 'Drop', 'partial', 'named', true),
      binding(text, 'Discard', 'partial', 'named', true), binding(text, 'dead', 'whole', 'default'),
      binding(text, 'ns', 'whole', 'namespace'), binding(text, 'two', 'partial'),
      binding(text, 'copy', 'whole'), binding(text, 'other', 'whole'),
    ];
    expect(await imports(rt)()).toEqual({
      results, total: 8, omitted: 0, truncated: false, incomplete: false, projects: [root],
    });
  });

  it('find_unused_imports counts qualified import-equals targets and preserves exported aliases in namespaces', async () => {
    const { rt, configure, write, load } = unusedFixture();
    configure(['main.ts'], { module: 'commonjs', moduleResolution: 'node' });
    write('lib.ts', 'export namespace N { export class Item {} }');
    const text = [
      "import Lib = require('./lib');",
      "import Unused = require('./lib');",
      "export import Public = require('./lib');",
      "export namespace Inner {",
      "  import Hidden = Lib.N.Item;",
      "  export import Exposed = Lib.N.Item;",
      "}",
    ].join('\n');
    write('main.ts', text);
    await load();
    expect(await imports(rt)()).toMatchObject({
      total: 2, results: [
        binding(text, 'Unused', 'whole', 'importEquals'),
        binding(text, 'Hidden', 'whole', 'importEquals', false, 'Lib.N.Item'),
      ],
    });
  });

  it('find_unused_imports includes declaration files and ignores import types without bindings', async () => {
    const { rt, configure, write, load } = unusedFixture();
    configure(['main.d.ts']);
    write('lib.ts', 'export class A {} export class B {}');
    const text = "import type { A, B } from './lib'; export type T = A | import('./lib').B;";
    write('main.d.ts', text);
    await load();
    expect(await imports(rt)()).toMatchObject({
      results: [{ ...binding(text, 'B', 'partial', 'named', true), source: 'main.d.ts' }], total: 1,
    });
  });

  it.each([
    ['noCheck', { noCheck: true }, ''],
    ['suppression', { noUnusedLocals: true }, '// @ts-ignore\n'],
    ['nocheck directive', {}, '// @ts-nocheck\n'],
  ] as const)('find_unused_imports ignores diagnostic exemptions under %s', async (_, options, prefix) => {
    const { rt, configure, write, load } = unusedFixture();
    configure(['main.ts'], options);
    write('lib.ts', 'export const v = 1;');
    const text = prefix + "import { v as _unused } from './lib';";
    write('main.ts', text);
    await load();
    expect(await imports(rt)()).toMatchObject({ results: [binding(text, '_unused', 'whole')], total: 1 });
  });

  it.each([
    ['classic tag', { jsx: 'react', jsxFactory: 'Factory.make' }, '', '<Frag />', ['React']],
    ['classic', { jsx: 'react', jsxFactory: 'Factory.make', jsxFragmentFactory: 'Frag' }, '', '<><div /></>', ['React']],
    ['automatic', { jsx: 'react-jsx', jsxImportSource: './runtime' }, '', '<><div /></>', ['Factory', 'Frag', 'React']],
    ['pragma', { jsx: 'react-jsx' }, '/** @jsxRuntime classic */\n/** @jsx Factory.make */\n/** @jsxFrag Frag */\n', '<></>', ['React']],
    ['shadow', { jsx: 'react', jsxFactory: 'Factory.make' }, '', '((Factory: any) => <div />)(null)', ['Factory', 'Frag', 'React']],
  ] as const)('find_unused_imports resolves implicit JSX bindings in %s mode', async (_, options, pragma, expression, names) => {
    const { rt, configure, write, load, dir } = unusedFixture();
    configure(['main.tsx'], options);
    mkdirSync(join(dir, 'runtime'));
    write('runtime/jsx-runtime.d.ts', 'export function jsx(): any; export function jsxs(): any; export const Fragment: any;');
    write('lib.ts', 'export const Factory = {}, Frag = {}, React = {};');
    const text = pragma + "import { Factory, Frag, React } from './lib';\nexport const element = " + expression;
    write('main.tsx', text);
    await load();
    expect(await imports(rt)()).toMatchObject({
      results: names.map((name) => ({ ...binding(text, name, names.length === 3 ? 'whole' : 'partial'), source: 'main.tsx' })),
      total: names.length,
    });
  });

  const adjacentImport = "/** @import {Foo, Bar} from './lib' */\n/** @type {Foo} */\nexport const x = 1;";
  it.each([
    ['earlier typedef', "import {Foo} from './lib';\n/** @typedef {Foo} Local */\n/** @type {Local} */\nexport const x = 1;", []],
    ['earlier import', adjacentImport, [['Bar', 'partial']]],
    ['unchecked JS', adjacentImport, [['Bar', 'partial']]],
    ['default and alias', "/** @import D, {Foo as F, Bar} from './lib' */\n/** @type {F} */\nexport const x = 1;",
      [['D', 'partial', 'default'], ['Bar', 'partial']]],
    ['qualified use', "/** @import * as NS from './lib' */\n/** @type {NS.Foo} */\nexport const x = 1;", []],
    ['unused namespace', "/** @import * as NS from './lib' */\nexport const x = 1;", [['NS', 'whole', 'namespace']]],
    ['EOF', "export const x = 1;\n/** @import {Foo, Bar} from './lib' */", [['Foo', 'whole'], ['Bar', 'whole']]],
    ['prose', "import {Foo} from './lib';\n/** Foo */\nexport const x = 'Foo';", [['Foo', 'whole']]],
    ['TypeScript', adjacentImport, []],
  ] as const)('find_unused_imports respects JSDoc attachment and ownership for %s', async (scenario, text, expected) => {
    const { rt, configure, write, load } = unusedFixture();
    const source = scenario === 'TypeScript' ? 'main.ts' : 'main.js';
    configure([source], { allowJs: true, checkJs: scenario !== 'unchecked JS' });
    write('lib.ts', 'export class Foo {} export class Bar {} export default class Baz {}');
    write(source, text);
    await load();
    const results = expected.map(([name, usage, kind]) => ({
      ...binding(text, name, usage, kind, scenario !== 'prose'), source,
    }));
    expect(await imports(rt)()).toEqual({
      results, total: results.length, projects: [root], incomplete: false, omitted: 0, truncated: false,
    });
  });

  it('find_unused_imports classifies complete groups before capping and refreshes changed references', async () => {
    const { rt, configure, write, load } = unusedFixture();
    configure(['main.ts']);
    const names = Array.from({ length: 101 }, (_, i) => 'v' + i);
    write('lib.ts', 'export const v = 1;');
    const text = "import { " + names.map((name) => 'v as ' + name).join(', ') + " } from './lib';";
    write('main.ts', text);
    await load();
    const query = imports(rt);
    for (const cap of [undefined, 1, 500]) {
      const count = Math.min(101, cap ?? 100);
      expect(await query({ cap })).toMatchObject({
        results: names.slice(0, count).map((name) => binding(text, name, 'whole')),
        total: 101, omitted: 101 - count, truncated: count < 101,
      });
    }
    write('main.ts', text + '\nexport { v100 };');
    expect(await query({ cap: 1 })).toMatchObject({
      results: [binding(text, 'v0', 'partial')], total: 100, omitted: 99, truncated: true,
    });
    await expect(query({ cap: 501 })).rejects.toMatchObject({ code: 'InvalidArgument' });
    const schema = z.object(SPINE_TOOLS.find((tool) => tool.name === 'find_unused_imports')!.inputSchema);
    for (const invalid of [{ files: [] }, { cap: 0 }, { cap: 501 }, { cap: 1.5 }]) {
      expect(schema.safeParse(invalid).success).toBe(false);
    }
  });

  it('find_unused_imports selects owners before filters and replays external and unowned sources', async () => {
    const { dir, write, rt } = solution();
    write('src/tsconfig.json', { files: [], ...references('app.json', 'node.json', 'empty.json') });
    write('src/app.json', { files: ['shared.ts', 'empty.ts'] });
    write('src/node.json', { files: ['shared.ts', '../external.ts'] });
    write('src/empty.json', { files: [] });
    write('src/shared.ts', "import './dep'; import { a } from './dep';");
    write('src/empty.ts', 'export {};');
    write('src/dep.ts', "import { b } from './lib'; export const a = 1;");
    write('src/lib.ts', 'export const b = 1;');
    write('external.ts', "import { c } from './missing';");
    const external = normalizePath(join(dir, 'external.ts'));
    await rt.load(join(dir, 'src/tsconfig.json'));
    const query = imports(rt);
    const rows = [
      { project: 'app.json', source: 'dep.ts', name: 'b' },
      { project: 'app.json', source: 'shared.ts', name: 'a' },
      { project: 'node.json', source: external, name: 'c' },
    ];
    expect(await query()).toMatchObject({ results: rows, total: 3, incomplete: false, external: [external] });
    for (const { project, source, name } of rows) {
      expect(await query({ project, files: [source, source] })).toMatchObject({ total: 1, results: [{ project, source, name }] });
    }
    expect(await query({ project: 'node.json' })).toMatchObject({ results: [rows[2]], total: 1 });
    expect(await query({ project: 'node.json', files: ['shared.ts'] })).toMatchObject({ results: [], total: 0 });
    expect(await query({ project: 'empty.json' })).toMatchObject({ results: [], total: 0 });
    expect(await query({ files: ['empty.ts'] })).toMatchObject({ results: [], total: 0 });
    write('src/app.json', '{broken');
    expect(await query()).toMatchObject({
      results: [{ ...rows[0], project: 'node.json' }, rows[2]], total: 2, incomplete: true,
      failed: [{ project: 'app.json', code: 'InvalidTsconfig' }],
    });
    await expect(query({ project: 'node.json', files: ['shared.ts'] })).rejects.toMatchObject({ code: 'InvalidTsconfig' });
    write('src/node.json', '{broken');
    write('src/empty.json', '{broken');
    await expect(query()).rejects.toMatchObject({ code: 'InvalidTsconfig' });
  });

  it('find_unused_imports resolves exact zero-row sources globally before physical aliases', async () => {
    const { write, load, link, rt } = linkedRoot();
    link('real', 'third');
    write('real/tsconfig.json', { files: [], ...references('./child.json', '../real/child.json') });
    write('real/child.json', { files: ['a.ts'] });
    write('real/a.ts', "import { a } from './dep';");
    write('real/dep.ts', 'export const a = 1;');
    await load();
    const query = imports(rt);
    const project = 'child.json';
    const source = configured[0]!;
    expect(await query({ project, files: [configured[1]!] })).toMatchObject({ total: 0, results: [] });
    expect(await query({ project, files: [source] })).toMatchObject({ total: 1, results: [{ project, source, name: 'a' }] });
    await expect(query({ project, files: [third] })).rejects.toMatchObject({ code: 'InvalidArgument' });
    write('real/a.ts', 'export {};');
    expect(await query({ project, files: [configured[1]!] })).toMatchObject({ total: 0, results: [] });
    await expect(query({ files: [third] })).rejects.toMatchObject({ code: 'InvalidArgument' });
    write('real/tsconfig.json', { files: ['a.ts'] });
    await load();
    write('real/a.ts', "import { a } from './dep';");
    expect(await query({ files: [third] })).toMatchObject({ total: 1, results: [{ source, name: 'a' }] });
  });

  it('find_unused_symbols follows aliases through helpers and rejects disconnected cycles', async () => {
    const { write, load, configure, names } = unusedFixture();
    configure(['main.ts', 'alternate.ts']);
    write('main.ts', "import { live as go, idle } from './lib'; import './effects'; go()");
    write('alternate.ts', "import { idle } from './lib'; idle()");
    write('effects.ts', "import { side } from './lib'; side()");
    write('lib.ts', [
      'export function live() { return helper() }',
      'function helper() { return leaf() }',
      'export function leaf() { return 1 }',
      'export function idle() { return dead() }',
      'export function dead() { return 2 }',
      'export function left() { return right() }',
      'export function right() { return left() }',
      'export function self() { return self() }',
      'export function side() {}',
    ].join('\n'));
    await load();
    expect(await names({ entryPoints: ['main.ts'] })).toEqual(['idle', 'dead', 'left', 'right', 'self']);
    expect(await names({ entryPoints: ['alternate.ts'] })).toEqual(['live', 'leaf', 'left', 'right', 'self', 'side']);
  });

  it('find_unused_symbols exposes the selected public slots, including declaration barrels', async () => {
    const { write, load, configure, names } = unusedFixture();
    configure(['main.ts', 'api.d.ts']);
    write('main.ts', "export { original as publicName, original as also, default } from './lib'; export * from './star'; export * as nested from './nested'");
    write('lib.ts', 'export const original=1, dead=2; export default function () { return original }');
    write('star.ts', 'export default function hidden() {} export const exposed=1');
    write('nested.ts', 'export const all=1; export type T=string');
    write('api.d.ts', "export * from './middle'");
    write('middle.d.ts', "export type { X } from './impl'");
    write('impl.ts', 'export interface X {} export interface Y {}');
    write('package.json', { types: './api.d.ts' });
    await load();
    expect(await names({ entryPoints: ['main.ts'] })).toEqual(['Y', 'dead', 'hidden']);
  });

  it('find_unused_symbols matches compiler output paths using imported inputs outside config roots', async () => {
    const { write, load, configure, scan } = unusedFixture();
    configure(['src/index.ts'], { outDir: 'dist', declaration: true, declarationDir: 'types' });
    write('src/index.ts', "import { helper } from '../helper'; export const exposed = helper()");
    write('helper.ts', 'export function helper() { return 1 } export const unused=2');
    write('package.json', { main: './dist/src/index.js', types: 'types/src/index.d.ts' });
    await load();
    const result = await scan();
    expect(result.roots).toEqual(['main', 'types'].map((field) => ({
      project: root, source: 'src/index.ts', manifest: 'package.json', role: 'public', origin: 'package', field,
    })));
    expect(result.results.map((row) => row.name)).toEqual(['unused']);
    expect(result.incomplete).toBe(false);
    write('package.json', { main: './dist/index.js' });
    expect(await scan()).toMatchObject({ roots: [], incomplete: true });
  });

  it('find_unused_symbols keeps actual root pairs and both resolutions across sibling aliases', async () => {
    const { write, link, load, scan, names } = unusedFixture();
    write(root, { files: [], ...references(app, node) });
    write('src/main.ts', "import { used } from 'dep'; used()");
    write('src/other.ts', 'export const separate=1');
    link('src', 'alias');
    for (const [project, prefix, dep] of [[app, 'src', 'left'], [node, 'alias', 'right']] as const) {
      write(project, { files: [prefix + '/main.ts', dep + '.ts', ...(project === app ? ['src/other.ts'] : [])],
        compilerOptions: { types: [], module: 'esnext', moduleResolution: 'bundler', paths: { dep: ['./' + dep + '.ts'] } } });
      write(dep + '.ts', 'export function used() {} export const ' + dep + '=1');
    }
    await load();
    const args = { entryPoints: ['src/main.ts', 'src/other.ts', 'src/main.ts'] };
    const expected = [[app, 'src/main.ts'], [node, 'alias/main.ts'], [app, 'src/other.ts']];
    for (const filter of [{}, { project: node, files: ['right.ts'] }]) {
      const result = await scan({ ...args, ...filter });
      expect(result.roots.map(({ project, source }) => [project, source])).toEqual(expected);
      expect(result.results.map(({ name }) => name)).toEqual(filter.project ? ['right'] : ['left', 'right']);
    }
    const aliases = await scan({ entryPoints: ['src/main.ts', 'alias/main.ts'] });
    expect.soft(aliases.roots.map(({ project, source }) => [project, source])).toEqual(expected.slice(0, 2));
    expect.soft(aliases.incompleteProjects).toEqual([app, node]);
    expect.soft(aliases.coverage).toEqual(expect.arrayContaining([
      expect.objectContaining({ project: app, source: 'src/main.ts', reason: 'inconsistent-resolution' }),
      expect.objectContaining({ project: node, source: 'alias/main.ts', reason: 'inconsistent-resolution' }),
    ]));
    write('package.json', { main: 'src/main.ts' });
    const packaged = await scan({ project: node, files: ['right.ts'] });
    expect.soft(packaged.roots.map(({ project, source }) => [project, source])).toEqual(expected.slice(0, 2));
    expect.soft(packaged.results.map(({ name }) => name)).toEqual(['right']);
    link('src', 'third');
    await expect(names({ project: app, entryPoints: ['third/main.ts'] })).rejects.toThrow(/Ambiguous/);
  });

  it('find_unused_symbols refreshes conditional, wildcard, nested and executable package entries', async () => {
    const { write, load, configure, scan, names } = unusedFixture();
    configure(['src/cli.ts', 'src/a.ts', 'src/b.ts', 'src/blocked.ts', 'src/override.ts', 'src/x.ts', 'src/extra.ts']);
    write('src/cli.ts', "import { run } from './run'; run(); export const util=1");
    write('src/run.ts', 'export function run() {} export const uncalled=1');
    for (const name of ['a', 'b', 'blocked', 'override', 'x', 'extra']) write('src/' + name + '.ts', 'export const ' + name + '=1');
    write('src/package.json', { bin: { command: 'cli.ts' }, typings: 'x.ts' });
    write('package.json', { exports: {
      '.': { import: ['./src/a.ts', './src/b.ts'], types: './src/x.ts' },
      './*': './src/*.ts', './blocked': null, './override': './src/a.ts',
      './cli': null, './run': null, './extra': null,
    } });
    await load();
    const result = await scan();
    expect(result.incomplete).toBe(false);
    expect(result.results.map((row) => row.name)).toEqual(['blocked', 'util', 'extra', 'override', 'uncalled']);
    expect(result.roots).toContainEqual({ project: root, source: 'src/cli.ts', manifest: 'src/package.json',
      origin: 'package', role: 'execution', field: 'bin' });
    expect(await names({ entryPoints: ['src/extra.ts'] })).toEqual(['blocked', 'util', 'override', 'uncalled']);
    write('src/package.json', { bin: 'cli.ts', module: './cli.ts' });
    expect(await names()).toEqual(['blocked', 'extra', 'override', 'uncalled']);
  });

  it.each([{ noEmit: true }, { outFile: 'dist/index.js', module: 'amd' }, { rootDir: 'src' }])(
    'find_unused_symbols declines uncertain output origins under %j but accepts direct sources', async (options) => {
      const { write, load, configure, scan } = unusedFixture();
      configure(['src/index.ts'], { outDir: 'dist', ...options });
      write('src/index.ts', "import '../helper'; export const actual=1");
      write('helper.ts', 'export const helper=1');
      write('package.json', { main: 'dist/index.js', module: 'src/index.ts' });
      await load();
      const result = await scan();
      expect(result.roots.map((r) => r.field)).toEqual(['module']);
      expect(result).toMatchObject({ incomplete: true, coverage: [{ manifest: 'package.json', field: 'main', reason: 'unresolved-entry' }] });
    },
  );

  it('find_unused_symbols preserves provisional coverage and local evidence outside the output filters', async () => {
    const { write, load, configure, scan } = unusedFixture();
    configure(['main.ts', 'other.ts']);
    write('main.ts', 'export const dead=1; const local=0');
    write('other.ts', "import './missing'; export function lazy(path: string) { return import(path) }");
    await load();
    const result = await scan({ files: ['main.ts'], cap: 1 });
    expect(result).toMatchObject({ roots: [], incomplete: true, incompleteProjects: [root], total: 2,
      omitted: 1, truncated: true, results: [{ name: 'dead', evidence: 'export', incomplete: true }] });
    expect(result.coverage.map((gap) => gap.reason).sort()).toEqual(['no-roots', 'nonliteral', 'unresolved']);
    expect((await scan({ files: ['main.ts'] })).results[1]).toMatchObject({ name: 'local', code: 6133 });
    await expect(scan({ entryPoints: ['missing.ts'] })).rejects.toThrow(/missing.ts/);
    await expect(scan({ entryPoints: ['src'] })).rejects.toThrow(/directory/);
    await expect(scan({ entryPoints: ['main.ts'], files: ['other.ts'], project: root })).resolves.toMatchObject({
      results: [{ name: 'lazy' }], roots: [{ source: 'main.ts' }],
    });
  });

  it('find_unused_symbols deduplicates aliases before capping and preserves public entry provenance', async () => {
    const { write, load, configure, scan, dir } = unusedFixture();
    configure(['entry.ts', 'barrel.ts', 'members.ts']);
    write('entry.ts', 'export const publicName=1');
    write('barrel.ts', "export * from './members'; export { v0 as alias } from './members'");
    const names = Array.from({ length: 101 }, (_, i) => 'v' + i);
    write('members.ts', names.map((name) => 'export const ' + name + '=1;').join('\n'));
    await load();
    for (const cap of [undefined, 1, 500]) {
      const result = await scan({ entryPoints: ['entry.ts', join(dir, 'entry.ts')], ...(cap ? { cap } : {}) });
      const count = Math.min(cap ?? 100, names.length);
      expect(result).toMatchObject({ total: 101, omitted: 101 - count, truncated: count < 101, incomplete: false });
      expect(result.roots).toHaveLength(1);
      expect(result.results.map((row) => row.name)).toEqual(names.slice(0, count));
      expect(result.coverage).toEqual([]);
    }
    const row = (await scan({ entryPoints: ['entry.ts'], cap: 1 })).results[0]!;
    expect((await scan({ entryPoints: [join(dir, 'entry.ts')], project: row.project, files: [row.source], cap: 1 })).results).toEqual([row]);
    const schema = z.object(findUnusedSymbolsTool.inputSchema);
    for (const args of [{ cap: 0 }, { cap: 501 }, { entryPoints: [] }, { entryPoints: [''] }]) {
      expect(schema.safeParse(args).success).toBe(false);
    }
  });

  it('find_unused_symbols distinguishes shorthand, shadowed names, overloads, types and literal namespace members', async () => {
    const { write, load, configure, names } = unusedFixture();
    configure(['main.ts', 'other.ts']);
    write('main.ts', [
      "import * as ns from './lib'; import { same, over } from './lib';",
      "export const value = { same }; export const typed: ns.T = ns['live'];",
      'export function consumer() { const same = 1; return over(same) }',
      "export type Another = import('./lib').Other;",
    ].join('\n'));
    write('lib.ts', [
      'export const same=1, live=1, dead=2;',
      'export type T=number; export type Other=string; export type Unused=string;',
      'export function over(a: number): number; export function over(a: number) { return a }',
      'export function unused(a: number): number; export function unused(a: number) { return a }',
    ].join('\n'));
    write('other.ts', 'export const same=2');
    await load();
    expect(await names({ entryPoints: ['main.ts'] })).toEqual(['dead', 'Unused', 'unused', 'same']);
  });

  it('find_unused_symbols keeps only healthy project facts and refuses a failed owner even outside the filter', async () => {
    const { dir, write } = unusedFixture();
    write('src/app.ts', 'export const lost=1');
    write('vite.config.ts', 'export const alive=1');
    const state = initState(join(dir, root), 'ws_unused');
    const [first, second] = projectsOf(state);
    const error = new Error('compiler failure');
    vi.spyOn(first!, 'unusedSymbols').mockImplementation(() => { throw error; });
    const scan = (args = {}) => handle(state, { kind: 'findUnusedSymbols', ...args });
    expect(await scan()).toMatchObject({
      items: [{ name: 'alive', incomplete: true }], incomplete: true,
      failed: [{ project: first!.node.path, message: error.message }], projects: [second!.node.path],
    });
    const project = second!.node.path;
    const file = join(dir, 'src/app.ts');
    await expect(scan({ project, entryPoints: [file] })).rejects.toThrow(error);
    await expect(scan({ project, files: [file] })).rejects.toThrow(error);
    vi.spyOn(second!, 'unusedSymbols').mockImplementation(() => { throw new Error('second compiler failure'); });
    await expect(scan()).rejects.toThrow(error);
  });

  it('find_unused_symbols refuses manifest links and never probes target-controlled paths', async () => {
    const { dir, write, configure } = unusedFixture();
    const external = work(version, 'flat');
    const target = join(external, 'package.json');
    writeFileSync(target, JSON.stringify({ main: 'main.ts' }));
    symlinkSync(external, join(dir, 'outside'), 'junction');
    configure(['main.ts', 'outside/src/index.ts']);
    write('main.ts', 'export const main=1');
    const state = initState(join(dir, root), 'ws_manifest');
    const scan = () => handle(state, { kind: 'findUnusedSymbols' });
    const host = projectsOf(state)[0]!;
    const facts = host.unusedSymbols();
    vi.spyOn(host, 'unusedSymbols').mockReturnValue(facts);
    const manifest = join(dir, 'package.json');
    const sentinel = 'sentinel-never-probe';
    const original = fs.lstatSync;
    const originalRead = fs.readFileSync;
    const originalOpen = fs.openSync;
    const originalStat = fs.statSync;
    const probes: string[] = [];
    const record = (path: unknown) => {
      if (typeof path === 'string') probes.push(normalizePath(path));
    };
    const spies = [vi.spyOn(fs, 'lstatSync'), vi.spyOn(fs, 'statSync'), vi.spyOn(fs, 'readFileSync'), vi.spyOn(fs, 'openSync')];
    try {
      const stat = vi.mocked(fs.lstatSync);
      stat.mockImplementation((path, options) => {
        record(path);
        return original(path, options);
      });
      vi.mocked(fs.readFileSync).mockImplementation((path, options) => {
        record(path);
        return originalRead(path, options);
      });
      vi.mocked(fs.openSync).mockImplementation((path, flags, mode) => {
        record(path);
        return originalOpen(path, flags, mode);
      });
      vi.mocked(fs.statSync).mockImplementation((path, options) => {
        record(path);
        return originalStat(path, options);
      });
      expect(await scan()).toMatchObject({ roots: [], coverage: [{ reason: 'no-roots' }] });
      write('package.json', { main: '../' + sentinel, module: join(dir, sentinel), types: sentinel,
        exports: { './*': './[' + sentinel + ']*.ts' } });
      const invalid = await scan();
      expect(invalid).toMatchObject({ roots: [], incomplete: true });
      expect(JSON.stringify(invalid)).not.toContain(sentinel);
      write('package.json', '{' + sentinel);
      expect(await scan()).toMatchObject({ roots: [], coverage: [{ reason: 'invalid-manifest' }, { reason: 'no-roots' }] });
      rmSync(manifest);
      mkdirSync(manifest);
      expect(await scan()).toMatchObject({ roots: [], coverage: [{ reason: 'invalid-manifest' }, { reason: 'no-roots' }] });
      rmSync(manifest, { recursive: true });
      symlinkSync(target, manifest, 'file');
      expect(await scan()).toMatchObject({ roots: [], coverage: [{ reason: 'invalid-manifest' }, { reason: 'no-roots' }] });
      expect(probes.filter((p) => p.includes(sentinel) || p === normalizePath(target) ||
        p === normalizePath(join(dir, 'outside/package.json')))).toEqual([]);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it('find_unused_symbols protects only reached dynamic and literal require sites', async () => {
    const { write, configure, load, names } = unusedFixture();
    configure(['main.ts', 'lib.ts']);
    write('main.ts', [
      "export function start() { require('./lib').run(); import('./init') }",
      "function hidden() { require('./lib').dead(); import('./late') }",
      'export { hidden as unused } from "./alt"',
    ].join('\n'));
    write('alt.ts', 'export const hidden=1');
    write('lib.ts', 'export function run() {} export function dead() {}');
    write('init.ts', "import { side } from './lib2'; side()");
    write('lib2.ts', 'export function side() {} export function late() {}');
    write('late.ts', "import { late } from './lib2'; late()");
    await load();
    expect(await names({ entryPoints: ['main.ts'] })).toEqual(['dead', 'late', 'hidden']);
  });

  it('find_unused_symbols distinguishes anonymous default exports and export assignments from forwarded names', async () => {
    const { write, load, configure, scan } = unusedFixture();
    configure(['main.ts', 'default.ts', 'assigned.ts', 'named.ts']);
    write('main.ts', "export * from './default'");
    write('default.ts', 'export default function () { return 1 }');
    write('assigned.ts', 'export = { x: 1 }');
    write('named.ts', 'const value=1; export default value');
    await load();
    const result = await scan({ entryPoints: ['main.ts'] });
    expect(result.results.map(({ source, name }) => [source, name])).toEqual([
      ['assigned.ts', 'export='], ['default.ts', 'default'], ['named.ts', 'value'],
    ]);
    expect((await scan({ entryPoints: ['assigned.ts', 'default.ts', 'named.ts'] })).results).toEqual([]);
  });

  it('find_unused_symbols reports unresolved declaration-only links and conservatively retains namespace escapes', async () => {
    const { write, configure, load, scan } = unusedFixture();
    configure(['main.ts', 'api.d.ts']);
    write('api.d.ts', 'export declare const stated: number');
    write('main.ts', "import * as ns from './lib'; export function pick(key: string) { return ns[key] }");
    write('lib.ts', 'export const first=1, second=2');
    write('package.json', { types: 'api.d.ts' });
    await load();
    const result = await scan({ entryPoints: ['main.ts'] });
    expect(result.results).toEqual([]);
    expect(result.incomplete).toBe(true);
    expect(result.coverage.map((gap) => gap.reason).sort()).toEqual(['declaration-only', 'dynamic-member']);
  });

  it('find_unused_symbols rejects colliding emitted origins and respects an explicit rootDir', async () => {
    const { write, configure, load, scan } = unusedFixture();
    configure(['src/index.ts', 'src/index.tsx'], { outDir: 'dist', rootDir: 'src', jsx: 'react-jsx', declaration: true });
    write('src/index.ts', 'export const first=1');
    write('src/index.tsx', 'export const second=2');
    write('package.json', { main: 'dist/index.js' });
    await load();
    expect(await scan()).toMatchObject({ roots: [], incomplete: true, coverage: [{ reason: 'ambiguous-entry' }, { reason: 'no-roots' }] });
    configure(['src/index.ts'], { outDir: 'dist', rootDir: 'src' });
    await load();
    expect(await scan()).toMatchObject({ roots: [{ source: 'src/index.ts' }], incomplete: false });
  });

  it('find_unused_symbols crosses shared declarations and never narrows roots by output project', async () => {
    const { write, load, scan, dir } = unusedFixture();
    write(root, { files: [], ...references(app, node) });
    write(app, { files: ['lib.ts'], compilerOptions: { types: [] } });
    write(node, { files: ['main.ts', 'lib.ts'], compilerOptions: { types: [], module: 'esnext', moduleResolution: 'bundler' } });
    write('main.ts', "import { used } from './lib'; used()");
    write('lib.ts', 'export function used() {} export function peer() {}');
    await load();
    const result = await scan({ project: app, files: ['lib.ts'], entryPoints: ['main.ts'] });
    expect(result).toMatchObject({ results: [{ name: 'peer', project: app }], roots: [{ project: node, source: 'main.ts' }] });
    await expect(scan({ files: ['main.ts'], project: node, entryPoints: ['main.ts'] })).resolves.toMatchObject({ total: 0 });
    const second = work(version, 'flat');
    const { rt } = unusedFixture();
    await rt.load(join(dir, root));
    await rt.load(join(second, root));
    await expect(findUnusedSymbolsTool.run(rt, {})).rejects.toThrow(/workspaceId/);
  });

  it('find_unused_symbols keeps initializer effects separate from dead closures and merged declarations', async () => {
    const { write, configure, load, scan } = unusedFixture();
    configure(['main.ts']);
    write('main.ts', [
      "import { eager, dead, merged, hidden } from './lib';",
      'const start = eager() + 1; export const publicValue = 1;',
      'export function live() { const never = () => dead(); return merged() }',
      'const unused = () => hidden();',
    ].join('\n'));
    write('lib.ts', [
      'export function eager() { return 1 }',
      'export function dead() {}',
      'export function merged() { return 1 }',
      'export namespace merged { export const data=1 }',
      'export function hidden() {}',
    ].join('\n'));
    await load();
    const result = await scan({ entryPoints: ['main.ts'], files: ['lib.ts'] });
    expect(result.results.map((row) => row.name)).toEqual(['dead', 'hidden']);
  });

  it('find_unused_symbols reports unresolved symbol evidence without spreading declarations across files', async () => {
    const { write, configure, load, scan } = unusedFixture();
    configure(['main.ts']);
    write('main.ts', "import { absent } from './lib'; export function start() { return absent() }");
    write('lib.ts', 'export function other() {}');
    await load();
    const result = await scan({ entryPoints: ['main.ts'] });
    expect(result).toMatchObject({ incomplete: true, results: [{ name: 'other', incomplete: true }],
      coverage: [{ source: 'main.ts', reason: 'unresolved-symbol' }] });
  });

  it('find_unused_symbols traverses long binding chains without recursive graph walks', () => {
    const nodes = Array.from({ length: 20001 }, () => ({ edges: new Set<Binding>() }));
    for (let i = 1; i < nodes.length; i++) nodes[i - 1]!.edges.add(nodes[i]!);
    nodes.at(-1)!.edges.add(nodes[0]!);
    expect(reachable([nodes[0]!], nodes).size).toBe(nodes.length);
  });

  it('find_unused_symbols prioritizes in-root candidates, including when an external owner sorts first', async () => {
    const { write, configure, load, scan, dir } = unusedFixture();
    const sibling = work(version, 'flat');
    const external = normalizePath(join(sibling, 'src/index.ts'));
    writeFileSync(external, 'export const before=1');
    write('main.ts', 'export const inside=1');
    write('public.ts', 'export const exposed=1');
    configure([external, 'main.ts', 'public.ts']);
    await load();
    const args = { entryPoints: [join(dir, 'public.ts')] };
    const result = await scan(args);
    expect(result.results.map((row) => row.source)).toEqual(['main.ts', external]);
    expect(result.external).toEqual([external]);
    expect((await scan({ ...args, cap: 1 })).results).toEqual([result.results[0]]);
  });

  it('find_unused_symbols preserves broken sibling coverage while rejecting its owned entry', async () => {
    const { write, load, scan } = unusedFixture();
    write('vite.config.ts', 'export const healthy=1');
    await load();
    write(app, '{broken');
    expect(await scan({ project: node })).toMatchObject({
      failed: [{ project: app, code: 'InvalidTsconfig' }], results: [{ name: 'healthy', incomplete: true }],
    });
    await expect(scan({ project: node, files: ['vite.config.ts'], entryPoints: ['src/app.ts'] }))
      .rejects.toMatchObject({ code: 'InvalidTsconfig' });
  });

  it('find_unused_symbols resolves dot members through namespace exports and import-equals assignments', async () => {
    const { write, load, configure, names } = unusedFixture();
    configure(['main.ts'], { module: 'commonjs', moduleResolution: 'node' });
    write('main.ts', [
      "import * as ns from './lib'; import { nested } from './barrel'; import api = require('./api');",
      'ns.run(); nested.keep(); api.run()',
    ].join('\n'));
    write('lib.ts', 'export function run() {} export function keep() {} export function idle() {}');
    write('barrel.ts', "export * as nested from './lib'");
    write('api.ts', "import { dispatch as run } from './actions'; export = { run }");
    write('actions.ts', 'export function dispatch() {} export function dormant() {}');
    await load();
    expect(await names({ entryPoints: ['main.ts'] })).toEqual(['dormant', 'idle']);
  });

  it('find_unused_symbols separates eager effects from dead values, class bodies and binding leaves', async () => {
    const { write, load, configure, names } = unusedFixture();
    configure(['main.ts']);
    write('main.ts', "import './effects'; import { used } from './effects'; used()");
    write('effects.ts', [
      "import { live, unused, stat, method, enumerated, defaults, usedDep, peerDep, nested, callback } from './lib';",
      "import { fromExpression, fromDeclaration, methodKey, fieldKey, Contract, TypeArgument } from './heritage';",
      'class Side { static value = stat(); method() { method() } }',
      'const Dead = class extends fromExpression() { [methodKey()]() { method() } };',
      'class Derived extends fromDeclaration()<TypeArgument> implements Contract { [fieldKey()] = 1 }',
      'enum E { A = enumerated() }',
      'export const dead = [live(), () => unused()];',
      'export default defaults();',
      'export const { used, peer } = { used: () => usedDep(), peer: () => peerDep() };',
      'function helper() { const ignored = [nested(), () => callback()]; }',
      'helper();',
    ].join('\n'));
    write('lib.ts', ['live', 'unused', 'stat', 'method', 'enumerated', 'defaults', 'usedDep', 'peerDep', 'nested', 'callback']
      .map((name) => 'export function ' + name + '() { return 1 }').join('\n'));
    write('heritage.ts', [
      'export function fromExpression() { return class {} }',
      'export function fromDeclaration() { return class<T> { value?: T } }',
      'export function methodKey() { return "run" }',
      'export function fieldKey() { return "value" }',
      'export interface Contract {}',
      'export interface TypeArgument {}',
    ].join('\n'));
    await load();
    expect(await names({ entryPoints: ['main.ts'], files: ['heritage.ts'] })).toEqual(['Contract', 'TypeArgument']);
    expect(await names({ entryPoints: ['main.ts'], files: ['lib.ts'] })).toEqual(['unused', 'method', 'peerDep', 'callback']);
    expect(await names({ entryPoints: ['main.ts'], files: ['effects.ts'] })).toEqual(['Side', 'Dead', 'Derived', 'E', 'dead', 'default', 'peer', 'ignored']);
  });

  const distinctValues = [
    ['symbol and peer', '{ [k]: used, peer }', '{ [k]: () => usedDep(), peer: () => peerDep() }'],
    ['distinct symbols', '{ [alias]: used, [other]: peer }', '{ [other]: () => peerDep(), [k]: () => usedDep() }'],
    ['nested symbol', '{ box: { [k]: used, peer } }', '{ box: { [k]: () => usedDep(), peer: () => peerDep() } }'],
    ['numeric spelling', '{ "1": used, "01": peer }', '{ "01": () => peerDep(), 1: () => usedDep() }'],
  ] as const;
  const sharedValues = [
    ['symbol', '{ [k]: used, [k]: peer, third }', '{ [k]: () => dep(), third: () => other() }'],
    ['ordinary', '{ x: used, x: peer, third }', '{ x: () => dep(), third: () => other() }'],
    ['numeric', '{ 1: used, "1": peer, third }', '{ 1: () => dep(), third: () => other() }'],
    ['object to array', '{ x: [used], x: [peer], third }', '{ x: [() => dep()], third: () => other() }'],
    ['array to object', '[{ x: used, x: peer }, third]', '[{ x: () => dep() }, () => other()]'],
  ] as const;

  async function checkBindingValues(pattern: string, value: string, dependencies: string[],
    roots: [string, string, string[], string[]][]) {
    const { write, load, configure, names } = unusedFixture();
    configure(['main.ts'], { target: 'es2015' });
    write('lib.ts', dependencies.map((name) => 'export function ' + name + '() { return 1 }').join('\n'));
    write('effects.ts', [
      "import { " + dependencies.join(', ') + " } from './lib';",
      ...(value.includes('[k]') ? ['const k = Symbol("key");'] : []),
      ...(pattern.includes('[alias]') ? ['const alias: typeof k = k; const other = Symbol("key");'] : []),
      'export const ' + pattern + ' = ' + value + ';',
    ].join('\n'));
    for (const [binding, call, leaves, unused] of roots) {
      write('main.ts', "import { " + binding + " } from './effects'; " + call);
      await load();
      const entryPoints = ['main.ts'];
      expect.soft(await names({ entryPoints, files: ['effects.ts'] }), call).toEqual(leaves);
      expect.soft(await names({ entryPoints, files: ['lib.ts'] }), call).toEqual(unused);
    }
  }

  it.each(distinctValues)('find_unused_symbols isolates distinct values for %s', async (_name, pattern, value) => {
    await checkBindingValues(pattern, value, ['usedDep', 'peerDep'], [
      ['used', 'used()', ['peer'], ['peerDep']],
      ['peer', 'peer()', ['used'], ['usedDep']],
    ]);
  });

  it.each(sharedValues)('find_unused_symbols preserves each consumer of a shared %s value', async (_name, pattern, value) => {
    await checkBindingValues(pattern, value, ['dep', 'other'], [
      ['used', 'used()', ['peer', 'third'], ['other']],
      ['peer', 'peer()', ['used', 'third'], ['other']],
      ['third', 'third()', ['used', 'peer'], ['dep']],
    ]);
  });

  it('find_unused_symbols reaches nested values from their whole object without activating siblings', async () => {
    await checkBindingValues('{ x: used, x: { f: peer, g: spare }, third }',
      '{ x: { f: () => dep(), g: () => extra() }, third: () => other() }', ['dep', 'extra', 'other'], [
        ['used', 'used.f()', ['peer', 'spare', 'third'], ['other']],
        ['peer', 'peer()', ['used', 'spare', 'third'], ['extra', 'other']],
        ['third', 'third()', ['used', 'peer', 'spare'], ['dep', 'extra']],
      ]);
  });

  it('find_unused_symbols keeps declaration and type-only barrels separate from runtime execution', async () => {
    const { write, load, configure, names } = unusedFixture();
    configure(['api.d.ts', 'types.ts', 'runtime.ts']);
    write('api.d.ts', "export { X } from './impl'");
    write('types.ts', "export type { X } from './impl'");
    write('runtime.ts', "export { X } from './impl'");
    write('impl.ts', 'export interface X {} export interface Y {} export function side() {} side()');
    write('package.json', { types: './api.d.ts' });
    await load();
    expect.soft(await names({ files: ['impl.ts'] })).toEqual(['Y', 'side']);
    expect.soft(await names({ files: ['impl.ts'], entryPoints: ['types.ts'] })).toEqual(['Y', 'side']);
    expect.soft(await names({ files: ['impl.ts'], entryPoints: ['runtime.ts'] })).toEqual(['Y']);
  });

  it('find_unused_symbols retains emitted path spelling when the compiler uses mixed case', async () => {
    const { write, load, configure, scan } = unusedFixture();
    configure(['src/Index.ts'], { outDir: 'dist', rootDir: 'src' });
    write('src/Index.ts', 'export const loaded=1');
    write('package.json', { main: 'dist/Index.js' });
    await load();
    expect(await scan()).toMatchObject({ roots: [{ source: 'src/Index.ts' }], results: [], incomplete: false });
  });

  it('find_unused_symbols refuses output mapping for a host with project references', async () => {
    const { write, load, scan } = unusedFixture();
    write(root, { files: ['main.ts'], compilerOptions: { outDir: 'dist', types: [] }, ...references(node) });
    write(node, { files: ['dep.ts'], compilerOptions: { types: [], noEmit: true } });
    write('main.ts', 'export const main=1');
    write('dep.ts', 'export const dep=1');
    write('package.json', { main: './dist/main.js' });
    await load();
    expect(await scan()).toMatchObject({ roots: [], incomplete: true, coverage: [{ reason: 'unresolved-entry' }, { reason: 'no-roots' }] });
  });

  function couplingRow(source: string, ca: number, ce: number, instability: number | null, project = root) {
    return { project, source, ca, ce, instability, externalDependencies: [], incomplete: false };
  }

  function metrics(rt: Runtime) {
    const tool = SPINE_TOOLS.find((entry) => entry.name === 'get_complexity_metrics');
    expect(tool, 'missing descriptor: get_complexity_metrics').toBeDefined();
    return (args = {}) => tool!.run(rt, args);
  }

  function cohesion(rt: Runtime) {
    const tool = SPINE_TOOLS.find((entry) => entry.name === 'get_cohesion_metrics');
    expect(tool, 'missing descriptor: get_cohesion_metrics').toBeDefined();
    return (args = {}) => tool!.run(rt, args);
  }

  function pairs(numerator: number, denominator: number) {
    return { numerator, denominator, score: denominator ? numerator / denominator : null };
  }

  it('get_cohesion_metrics counts unordered pairs once and isolates class and method boundaries', async () => {
    const { write, load, rt } = solution();
    const methods = '#x = 0; y = 0; z = 0; a() { this.#x++; this.#x; this.y = 1 } b() { return this.#x + this["y"] } c() { return this.z }';
    const nested = 'class { x = 1; a() { return this.x } b() { return this.x } }';
    const outer = 'class Outer { x = 1; a() { const self = this; function inner() { return self.x } return ' + nested + ' } b() { return this.x } }';
    const cases = [
      ['Three', 'class Three { ' + methods + ' }', 1, 3],
      ['Four', 'class Four { ' + methods + ' d() { return this.z + this.y } }', 4, 6],
      ['Empty', 'class Empty {}', 0, 0],
      ['One', 'class One { a() {} }', 0, 0],
      ['Base', 'abstract class Base { x = 1; inherited() { return this.x } abstract other(): void }', 0, 0],
      ['Derived', 'abstract class Derived extends Base { constructor() { super() } static skip() {} get value() { return this.x } set value(n: number) {} fn = () => this.x; a(): number; a() { return this.x } private async *b() { yield this.x } }', 1, 1],
      ['Outer', outer, 0, 1],
    ] as const;
    const text = ['declare class Ambient { x: number } declare namespace N { class Hidden {} }',
      ...cases.map(([, code]) => code)].join('\n');
    write(root, { files: ['a.ts', 'b.d.ts'], compilerOptions: { strict: true } });
    write('a.ts', text);
    write('b.d.ts', 'declare class Declaration {}');
    await load();
    const site = { project: root, source: 'a.ts' };
    expect(await cohesion(rt)()).toEqual({
      projects: [root], total: 8, omitted: 0, truncated: false, incomplete: false,
      results: [
        ...cases.map(([name, code, numerator, denominator], i) => ({
          ...site, name, kind: 'ClassDeclaration', start: text.indexOf(code), length: code.length,
          line: i + 2, character: 1, ...pairs(numerator, denominator),
        })),
        { ...site, name: null, kind: 'ClassExpression', start: text.indexOf(nested), length: nested.length,
          line: 8, character: outer.indexOf(nested) + 1, ...pairs(1, 1) },
      ],
    });
  });

  it('get_cohesion_metrics resolves executable field symbols across access and binding forms', async () => {
    const { write, load, rt } = solution();
    const cases = [
      ['Optional', 'a(c?: Optional) { return c?.["x"] }', 1],
      ['Singleton', 'a(c?: Singleton) { return c?.[key] }', 1],
      ['Dynamic', 'a(k: string) { return this[k] }', 0],
      ['Missing', 'a() { return this.missing }', 0],
      ['Foreign', 'a() { return { x: 1 }.x }', 0],
      ['Local', 'a(x: number) { return x }', 0],
      ['Receiver', 'a() { const self = this; return self.x }', 1],
      ['Write', 'a() { this.x = 1 }', 1],
      ['OptionalDot', 'a(c?: OptionalDot) { return c?.x }', 1],
      ['Independent', 'a() { const self = this; return function () { return self.x } }', 0],
      ['Target', 'a() { ({ y: this.x } = { y: 1 }) }', 1],
      ['Fallback', 'a() { let local = 0; ({ y: local = this.x } = {}) }', 1],
      ['TypeOnly', 'a() { type T = typeof this.x }', 0],
      ['Arrow', 'a() { return () => this.x }', 1],
      ['Default', 'a(value = this.x) { return value }', 1],
      ['Binding', 'a() { const { x } = this; return x }', 1],
      ['AliasedBinding', 'a() { const { [key]: local } = this; return local }', 1],
      ['Rest', 'a() { const { ...rest } = this; return rest }', 0],
      ['Shorthand', 'a() { let x = 0; ({x} = this); return x }', 1],
      ['Alias', 'a() { let local = 0; ({x: local} = this) }', 1],
      ['Quoted', 'a() { let local = 0; ({"x": local} = this) }', 1],
      ['Computed', 'a() { let local = 0; ({[key]: local} = this) }', 1],
      ['Nested', 'a() { let local = 0; ({ value: [{x: local}] } = { value: [this] }) }', 1],
      ['ObjectDefault', 'a() { let local = 0; ({ value: { x: local } = { x: 0 } } = { value: this }); return local }', 1],
      ['ObjectDefaultUnused', 'a() { let local = 0; ({ value: { x: local } = this } = { value: { x: 0 } }) }', 0],
      ['ArrayDefault', 'a() { let local = 0; [{ x: local } = { x: 0 }] = [this] }', 1],
      ['ArrayDefaultUnused', 'a() { let local = 0; [{ x: local } = this] = [{ x: 0 }] }', 0],
      ['ArrayInsideDefault', 'a() { let local = 0; ({ value: [{ [key]: local }] = [{ x: 0 }] } = { value: [this] }) }', 1],
      ['TupleDefault', 'a() { let local = 0; [, { x: local } = { x: 0 }] = [{ x: 0 }, this] as const }', 1],
      ['ChainedDefault', 'a() { let local = 0; ({ v: { w: { x: local } = { x: 0 } } = { w: { x: 0 } } } = { v: { w: this } }) }', 1],
      ['MissingDefault', 'a() { let local = 0; ({ v: { w: { x: local } = this } = { w: this } } = {}) }', 0],
      ['NestedDefaultExpression', 'a() { let local = 0; ({ value: { x: local } = { x: this.x } } = { value: { x: 0 } }) }', 1],
      ['ForOf', 'a() { let x = 0; for ({x} of [this]) {} }', 1],
      ['Literal', 'a() { const x = 0; return {x} }', 0],
      ['Property', 'a() { const local = 0; return {x: local} }', 0],
      ['DefaultLiteral', 'a() { let local = {}; ({ value: local = {x: 0} } = {}) }', 0],
      ['Ambiguous', 'a(c: Ambiguous | Other) { return c.x }', 0],
      ['IndexedDot', 'a(c: IndexedDot | Record<string,number>) { return c.x }', 0],
      ['IndexedElement', 'a(c: IndexedElement | Record<string,number>) { return c["x"] }', 0],
      ['IndexedBinding', 'a(c: IndexedBinding | Record<string,number>) { const {x} = c; return x }', 0],
      ['IndexedAssignment', 'a(c: IndexedAssignment | Record<string,number>) { let local=0; ({x:local}=c) }', 0],
      ['IndexedComputed', 'a(c: IndexedComputed | Record<string,number>) { let local=0; ({[key]:local}=c) }', 0],
      ['SharedDot', 'a(c: SharedDot | (SharedDot & {y:number})) { return c.x }', 1],
      ['SharedElement', 'a(c: SharedElement | (SharedElement & {y:number})) { return c[key] }', 1],
      ['SharedBinding', 'a(c: SharedBinding | (SharedBinding & {y:number})) { const {x} = c; return x }', 1],
      ['SharedAssignment', 'a(c: SharedAssignment | (SharedAssignment & {y:number})) { let local=0; ({x:local}=c) }', 1],
      ['Dictionary', 'a(rows: Record<string,Dictionary>) { let local=0; ({value:{x:local}={x:0}}=rows) }', 1],
      ['DictionaryInverse', 'a(rows: Record<string,{x:number}>) { let local=0; ({value:{x:local}=this}=rows) }', 0],
      ['StringIndex', 'a(rows: Record<string,StringIndex>) { let local=0; ({[key]:{x:local}={x:0}}=rows) }', 1],
      ['NumberIndex', 'a(rows: Record<number,NumberIndex>) { let local=0; ({[1 as const]:{x:local}={x:0}}=rows) }', 1],
      ['QuotedIndex', 'a(rows: Record<number,QuotedIndex>) { let local=0; ({"1":{x:local}={x:0}}=rows) }', 1],
      ['NonCanonical', 'a(rows: Record<number,NonCanonical>) { let local=0; ({"01":{x:local}=this}=rows) }', 0],
      ['StringNumber', 'a(rows: Record<string,StringNumber>) { let local=0; ({1:{x:local}={x:0}}=rows) }', 1],
      ['PatternIndex', 'a(rows: {[k: `row-${string}`]: PatternIndex; [k:string]:{x:number}}) { let local=0; ({"row-a":{x:local}={x:0}}=rows) }', 1],
      ['Override', 'a(rows: {[k:string]: Override | Other; value: Other}) { let local=0; ({value:{x:local}=this}=rows) }', 0],
      ['DynamicIndex', 'a(rows: Record<string,DynamicIndex>, k:string) { let local=0; ({[k]:{x:local}=this}=rows) }', 0],
      ['SetSource', 'a() { let local=0; [{x:local}={x:0}]=new Set([this]) }', 1],
      ['SetInverse', 'a() { let local=0; [{x:local}=this]=new Set([{x:0}]) }', 0],
      ['Structural', 'a(rows: {[Symbol.iterator](): {next(): {done?:false,value:Structural} | {done:true,value:{x:number}}}}) { let local=0; [{x:local}={x:0}]=rows }', 1],
      ['IndexedIterator', 'a(rows: {0:Other; [Symbol.iterator](): {next(): {value:IndexedIterator} | {done:true,value:Other}}}) { let local=0; [{x:local}={x:0}]=rows }', 1],
      ['Completion', 'a(rows: {0:Completion; [Symbol.iterator](): {next(): {done?:false,value:Other} | {done:true,value:Completion}}}) { let local=0; [{x:local}=this]=rows }', 0],
      ['IterableSource', 'a(rows: Iterable<IterableSource>) { let local=0; [{x:local}={x:0}]=rows }', 1],
      ['SetValues', 'a() { let local=0; [{x:local}={x:0}]=new Set([this]).values() }', 1],
      ['MapSource', 'a(rows: Map<string,MapSource>) { let local=0; [[, {x:local}={x:0}]=["",{x:0}]]=rows }', 1],
      ['Constrained', 'a<T extends Iterable<Constrained>>(rows:T) { let local=0; [{x:local}={x:0}]=rows }', 1],
      ['SameRoot', 'a(rows: Set<SameRoot> | Iterable<SameRoot>) { let local=0; [{x:local}={x:0}]=rows }', 1],
      ['MixedRoots', 'a(rows: Set<MixedRoots> | Iterable<Other>) { let local=0; [{x:local}=this]=rows }', 0],
      ['Bounded', 'a(rows: readonly [Bounded]) { let local=0; [, {x:local}={x:0}]=rows }', 0],
      ['TupleRest', 'a(rows: readonly [number,...TupleRest[]]) { let local=0; [, {x:local}={x:0}]=rows }', 1],
      ['ConstrainedBounded', 'a<T extends readonly [ConstrainedBounded]>(rows:T) { let local=0; [, {x:local}={x:0}]=rows }', 0],
      ['Variadic', 'a<T extends readonly Variadic[]>(rows:readonly [number,...T]) { let local=0; [, {x:local}={x:0}]=rows }', 1],
      ['ForeignTail', 'a(rows:readonly [ForeignTail,...{x:number}[]]) { let local=0; [, {x:local}=this]=rows }', 0],
      ['MixedTail', 'a(rows:readonly [number,...MixedTail[],Other]) { let local=0; [, {x:local}=this]=rows }', 0],
      ['TupleKey', 'a(rows:readonly [TupleKey]) { let local=0; ({1:{x:local}=this}=rows) }', 0],
      ['TupleKeyRest', 'a(rows:readonly [number,...TupleKeyRest[]]) { let local=0; ({"1":{x:local}={x:0}}=rows) }', 1],
      ['ChainedSet', 'a(rows:Record<string,Set<ChainedSet>>) { let local=0; ({value:[{x:local}={x:0}]=[]}=rows) }', 1],
      ['ForOfDefault', 'a(rows:Record<string,ForOfDefault>[]) { let local=0; for ({value:{x:local}={x:0}} of rows) {} }', 1],
      ['RestTarget', 'a(rows:readonly [Other,RestTarget]) { let local=0; [, ...[{x:local}={x:0}]]=rows }', 1],
      ['BindingDefault', 'a() { const {value:{x}={x:0}} = {value:this} }', 1],
      ['BindingInverse', 'a() { const {value:{x}=this} = {value:{x:0}} }', 0],
      ['BindingSet', 'a() { const [{x}={x:0}] = new Set([this]) }', 1],
      ['BindingIndex', 'a(rows: Record<string,BindingIndex>) { const {value:{x}={x:0}} = rows }', 1],
      ['NamedIterator', 'a(rows: {iterator(): {next(): {value:NamedIterator}}}) { let local=0; [{x:local}=this]=rows }', 0],
      ['AsyncOnly', 'a(rows: AsyncIterable<AsyncOnly>) { let local=0; [{x:local}=this]=rows }', 0],
      ['NumericOnly', 'a(rows: Record<number,NumericOnly>) { let local=0; [{x:local}=this]=rows }', 0],
      ['IndependentAssignment', 'a() { let local=0; ({value:{x:local}=({x:local}=this)}={}) }', 1],
    ] as const;
    write(root, { files: ['a.ts'], compilerOptions: { strict: true, target: 'ES2020' } });
    write('a.ts', [
      'const key = "x" as const; class Other { x = 0 }',
      ...cases.map(([name, method]) => 'class ' + name + ' { x = 0; ' + method + ' b() { return this.x } }'),
      'class Generic<T> { constructor(public x: T) {} a(c: Generic<string>) { return c.x } b() { return this.x } }',
      'class Instantiated<T> { x!: T; a(c: Instantiated<string>) { return c.x } b(c: Instantiated<number>) { return c.x } }',
      'class PrivateUnion<T> { #x!: T; a(c: PrivateUnion<string> | PrivateUnion<number>) { return c.#x } b() { return this.#x } }',
      'class Numeric { 1 = 0; a() { return this[1] } b() { const { 1: local } = this; return local } }',
      'class Distinct { a(c: Other) { return c.x } b(c: Generic<number>) { return c.x } }',
      'class Excluded { static x = 0; get value() { return 1 } a() { return Excluded.x + this.value } b() { return Excluded.x + this.value } }',
    ].join('\n'));
    await load();
    expect(await cohesion(rt)()).toMatchObject({
      total: cases.length + 7,
      results: [
        { name: 'Other', ...pairs(0, 0) },
        ...cases.map(([name, , numerator]) => ({ name, ...pairs(numerator, 1) })),
        { name: 'Generic', ...pairs(1, 1) },
        { name: 'Instantiated', ...pairs(1, 1) },
        { name: 'PrivateUnion', ...pairs(1, 1) },
        { name: 'Numeric', ...pairs(1, 1) },
        { name: 'Distinct', ...pairs(0, 1) },
        { name: 'Excluded', ...pairs(0, 1) },
      ],
    });
  });

  it('get_cohesion_metrics matches only shared unique-symbol instance roots', async () => {
    const { write, load, rt } = solution();
    const cases = [
      ['Alias', 'a() { return this[alias] }', 1],
      ['Write', 'a() { this[k] = 1 }', 1],
      ['Binding', 'a() { const { [k]: v } = this; return v }', 1],
      ['Assignment', 'a() { let v = 0; ({ [k]: v } = this) }', 1],
      ['NestedBinding', 'a(rows: Box<NestedBinding>) { const { [outer]: { [k]: v } = { [k]: 0 } } = rows }', 1],
      ['NestedAssignment', 'a(rows: Box<NestedAssignment>) { let v = 0; ({ [outer]: { [k]: v } = { [k]: 0 } } = rows) }', 1],
      ['IndexBinding', 'a(rows: Record<symbol, IndexBinding>) { const { [outer]: { [k]: v } = { [k]: 0 } } = rows }', 1],
      ['IndexAssignment', 'a(rows: Record<symbol, IndexAssignment>) { let v = 0; ({ [outer]: { [k]: v } = { [k]: 0 } } = rows) }', 1],
      ['Union', 'a(c: Union | (Union & { extra: number })) { return c[k] }', 1],
      ['Mixed', 'a(c: Mixed | Record<symbol, number>) { return c[k] }', 0],
      ['Distinct', 'a() { return this[other] }', 0],
      ['Spelling', 'a() { return this["k"] }', 0],
      ['Broad', 'a(s: symbol) { return this[s] }', 0],
      ['TypeOnly', 'a() { type T = typeof this[k] }', 0],
    ] as const;
    write(root, { files: ['a.ts'], compilerOptions: { strict: true, target: 'ES2020' } });
    write('a.ts', [
      'const k = Symbol("k"), other = Symbol("k"), outer = Symbol("outer"); const alias: typeof k = k;',
      'interface Box<T> { [outer]: T }',
      ...cases.map(([name, method]) =>
        'class ' + name + ' { [k] = 0; [other] = 1; k = 2; ' + method + ' b() { return this[k] } }'),
      'class Static { static [k] = 0; a() { return Static[k] } b() { return Static[k] } }',
      'class Accessor { get [k]() { return 0 } a() { return this[k] } b() { return this[k] } }',
    ].join('\n'));
    await load();
    expect(await cohesion(rt)()).toMatchObject({
      total: cases.length + 2,
      results: [
        ...cases.map(([name, , numerator]) => ({ name, ...pairs(numerator, 1) })),
        { name: 'Static', ...pairs(0, 1) },
        { name: 'Accessor', ...pairs(0, 1) },
      ],
    });
  });

  const zero = { if: 0, loop: 0, case: 0, catch: 0, ternary: 0, and: 0, or: 0, nullish: 0 };

  it('get_complexity_metrics counts each decision once and isolates nested callables', async () => {
    const { write, load, rt } = solution();
    const arrow = '() => a ? b && a : false';
    const inner = 'function inner() { if (a) return x; return 0 }';
    const text = [
      'function outer(a: boolean, b: boolean, x: number) {',
      '  if (a && b || a) x++',
      '  else if (b) x--',
      '  for (;;) break',
      '  for (const k in {}) break',
      '  for (const v of []) break',
      '  while (a) break',
      '  do {} while (b)',
      '  switch (x) { case 1: break; case 2: break; default: break }',
      '  try { x++ } catch { x-- } finally { x++ }',
      '  const nested = ' + arrow,
      '  const other = ' + inner,
      '  return (x ?? 1) ? (a && b) : false',
      '}',
    ].join('\n');
    write(root, { files: ['a.ts'] });
    write('a.ts', text);
    const { workspaceId } = await load();
    const site = { project: root, source: 'a.ts' };
    expect(await metrics(rt)({ workspaceId })).toEqual({
      projects: [root], total: 3, omitted: 0, truncated: false, incomplete: false,
      results: [
        { ...site, kind: 'FunctionDeclaration', name: 'outer', start: 0, length: text.length, line: 1, character: 1,
          score: 16, branches: { if: 2, loop: 5, case: 2, catch: 1, ternary: 1, and: 2, or: 1, nullish: 1 } },
        { ...site, kind: 'ArrowFunction', name: null, start: text.indexOf(arrow), length: arrow.length,
          line: 11, character: 18, score: 3, branches: { ...zero, ternary: 1, and: 1 } },
        { ...site, kind: 'FunctionExpression', name: 'inner', start: text.indexOf(inner), length: inner.length,
          line: 12, character: 17, score: 2, branches: { ...zero, if: 1 } },
      ],
    });
  });

  it('get_complexity_metrics scores implementations, initializers and TSX without counting trivia or signatures', async () => {
    const { write, load, rt } = solution();
    const first = 'function () { if (flag) return 1 }';
    const second = '() => 0';
    const prefix = '  const emoji = "😀";\r[1].map(';
    const text = [
      'declare function ambient(): void;',
      'interface I { method(): void; (): void }',
      'type T<X> = X extends string ? true : false;',
      'if (flag) {}',
      'function over(x: string): void;',
      'function over(x = flag || "") {',
      '  // if && || ??',
      '  const s = "if && || ??"; /a|b/.test(s); x?.toString(); x &&= s; x ||= s; x ??= s;',
      '  const view = <div>if &amp;&amp; ?? {flag ? 1 : 0}</div>;',
      prefix + first + ', ' + second + ');',
      '  if (flag) return;',
      '}',
      'class C {',
      '  constructor() {}',
      '  get value() { return 1 }',
      '  set value(x: number) {}',
      '  #private() { return flag && true }',
      '  [flag ? "one" : "two"]() {}',
      '  async *generate() { for await (const x of []) yield x }',
      '}',
      'declare function dec(x: boolean): ParameterDecorator;',
      'function outer(flag: boolean) {',
      '  class D { m(@dec(flag && true) x = flag || false) {} }',
      '}',
    ].join('\r\n');
    write(root, { files: ['a.tsx'], compilerOptions: { jsx: 'preserve', experimentalDecorators: true } });
    write('a.tsx', text);
    await load();
    const site = { project: root, source: 'a.tsx' };
    expect(await metrics(rt)()).toMatchObject({
      total: 11, incomplete: false,
      results: [
        { ...site, kind: 'FunctionDeclaration', name: 'over', line: 6, score: 4, branches: { ...zero, if: 1, or: 1, ternary: 1 } },
        { ...site, kind: 'FunctionExpression', name: null, line: 10, character: prefix.length + 1,
          start: text.indexOf(first), length: first.length, score: 2, branches: { ...zero, if: 1 } },
        { ...site, kind: 'ArrowFunction', name: null, line: 10, character: prefix.length + first.length + 3,
          start: text.indexOf(second), length: second.length, score: 1, branches: zero },
        { kind: 'Constructor', name: 'constructor', score: 1, branches: zero },
        { kind: 'GetAccessor', name: 'value', score: 1, branches: zero },
        { kind: 'SetAccessor', name: 'value', score: 1, branches: zero },
        { kind: 'MethodDeclaration', name: '#private', score: 2, branches: { ...zero, and: 1 } },
        { kind: 'MethodDeclaration', name: '[flag ? "one" : "two"]', score: 1, branches: zero },
        { kind: 'MethodDeclaration', name: 'generate', score: 2, branches: { ...zero, loop: 1 } },
        // Parameter decorators run in the enclosing scope. Defaults run inside the method.
        { kind: 'FunctionDeclaration', name: 'outer', score: 2, branches: { ...zero, and: 1 } },
        { kind: 'MethodDeclaration', name: 'm', score: 2, branches: { ...zero, or: 1 } },
      ],
    });
  });

  it('get_complexity_metrics selects first owners before filters, including import-only and external sources', async () => {
    const { dir, write, rt } = solution();
    write('src/tsconfig.json', { files: [], ...references('app.json', 'node.json') });
    write('src/app.json', { files: ['shared.ts', 'empty.ts'] });
    write('src/node.json', { files: ['shared.ts', '../external.ts'] });
    write('src/shared.ts', "import './dep'; import './missing'; export function shared() {} export class Shared {}");
    write('src/empty.ts', 'export {};');
    write('src/dep.ts', 'export function dep() {} export class Dep {}');
    write('external.ts', 'export function external() {} export class External {}');
    const external = normalizePath(join(dir, 'external.ts'));
    await rt.load(join(dir, 'src/tsconfig.json'));
    const query = metrics(rt);
    const rows = [
      { project: 'app.json', source: 'dep.ts', name: 'dep', score: 1 },
      { project: 'app.json', source: 'shared.ts', name: 'shared', score: 1 },
      { project: 'node.json', source: external, name: 'external', score: 1 },
    ];
    expect(await query()).toMatchObject({ results: rows, total: 3, incomplete: false, external: [external] });
    expect(await query({ project: 'node.json' })).toMatchObject({ total: 1, results: [rows[2]] });
    expect(await query({ files: ['shared.ts', './shared.ts', join(dir, 'src/shared.ts')] })).toMatchObject({ total: 1, results: [rows[1]] });
    expect(await query({ files: ['empty.ts'] })).toMatchObject({ total: 0, results: [] });
    await expect(query({ project: 'node.json', files: ['shared.ts'] })).rejects.toMatchObject({ code: 'NoOwner' });
    const classes = cohesion(rt);
    const classRows = rows.map((row, i) => ({ ...row, name: ['Dep', 'Shared', 'External'][i], ...pairs(0, 0) }));
    expect(await classes()).toMatchObject({ results: classRows, total: 3, incomplete: false, external: [external] });
    expect(await classes({ cap: 2 })).toMatchObject({ total: 3, results: classRows.slice(0, 2) });
    expect(await classes({ project: 'node.json' })).toMatchObject({ total: 1, results: [classRows[2]] });
    expect(await classes({ files: ['shared.ts', './shared.ts', join(dir, 'src/shared.ts')] })).toMatchObject({ total: 1, results: [classRows[1]] });
    expect(await classes({ files: ['empty.ts'] })).toMatchObject({ total: 0, results: [] });
    await expect(classes({ project: 'node.json', files: ['shared.ts'] })).rejects.toMatchObject({ code: 'NoOwner' });
  });

  it('get_complexity_metrics caps complete callable scores after selection', async () => {
    const { write, load, rt } = solution();
    write(root, { files: ['a.ts'] });
    const first = 'function first() { if (a && b) return a ?? b }';
    write('a.ts', first + '\n' + Array.from({ length: 100 }, (_, i) => 'function f' + i + '() {}').join('\n'));
    await load();
    const query = metrics(rt);
    for (const cap of [undefined, 1, 500]) {
      const count = Math.min(101, cap ?? 100);
      const answer = await query({ cap });
      expect(answer).toMatchObject({ total: 101, omitted: 101 - count, truncated: count < 101,
        results: expect.arrayContaining([{ project: root, source: 'a.ts', kind: 'FunctionDeclaration',
          name: 'first', start: 0, length: first.length, line: 1, character: 1, score: 4, branches: { ...zero, if: 1, and: 1, nullish: 1 } }]) });
      expect(answer).toHaveProperty('results.length', count);
    }
    await expect(query({ cap: 501 })).rejects.toMatchObject({ code: 'InvalidArgument' });
  });

  it('get_cohesion_metrics caps whole class scores after selection', async () => {
    const { write, load, rt } = solution();
    write(root, { files: ['a.ts'] });
    const first = 'class First { x = 1; a() { return this.x } b() { return this.x } c() {} }';
    write('a.ts', first + '\n' + Array.from({ length: 100 }, (_, i) => 'class C' + i + ' {}').join('\n'));
    await load();
    const query = cohesion(rt);
    for (const cap of [undefined, 1, 500]) {
      const count = Math.min(101, cap ?? 100);
      const answer = await query({ cap });
      expect(answer).toMatchObject({ total: 101, omitted: 101 - count, truncated: count < 101 });
      expect(answer).toHaveProperty('results.length', count);
      expect(answer).toHaveProperty('results.0', {
        project: root, source: 'a.ts', kind: 'ClassDeclaration', name: 'First',
        start: 0, length: first.length, line: 1, character: 1, ...pairs(1, 3),
      });
    }
    await expect(query({ cap: 501 })).rejects.toMatchObject({ code: 'InvalidArgument' });
  });

  async function solutionGraph(name: string) {
    const { rt, load } = solution();
    const { workspaceId, projects } = await load();
    expect(projects).toHaveLength(2);
    const tool = SPINE_TOOLS.find((entry) => entry.name === name);
    expect(tool, `missing descriptor: ${name}`).toBeDefined();
    return tool!.run(rt, { workspaceId });
  }

  it('check_layer_violations reports only the upward type import and classifies targets outside files', async () => {
    const { dir, write, load, violations } = solution();
    const source = 'src/domain/model.ts';
    const target = 'src/app/api.ts';
    const src = "import type { Api } from '../app/api';";
    for (const name of ['domain', 'app', 'apps', 'domainish']) mkdirSync(join(dir, 'src', name));
    write(root, { files: [source, target, 'src/apps/api.ts', 'src/domainish/other.ts', 'src/isolated.ts', 'src/app/index.d.ts'] });
    write(source, [src, "import './peer';", "import '../domainish/other';", "import '../apps/api';"].join('\n'));
    write('src/domain/peer.ts', 'export {};');
    write(target, "import '../domain/model'; export interface Api {}");
    write('src/apps/api.ts', 'export {};');
    write('src/domainish/other.ts', 'export {};');
    write('src/isolated.ts', 'export {};');
    write('src/app/index.d.ts', 'export {};');
    const { workspaceId } = await load();
    const tool = SPINE_TOOLS.find((entry) => entry.name === 'check_layer_violations');
    expect(tool, 'missing descriptor: check_layer_violations').toBeDefined();
    expect(tool).toBe(checkLayerViolationsTool);
    const layers = [['src.app'], ['domain']];
    const answer = {
      results: [{
        project: root, source, target, sourceLayer: 1, targetLayer: 0, kind: 'import', typeOnly: true,
        specifier: '../app/api', line: 1, character: 26, start: 25, length: 12, src, incomplete: false,
      }],
      unmatchedLayerPatterns: [], projects: [root], incompleteProjects: [], incomplete: false,
      total: 1, omitted: 0, truncated: false,
    };
    expect(await violations({ workspaceId, layers })).toEqual(answer);
    const files = [source, source, './' + source, join(dir, source)];
    expect(await violations({ layers, files })).toEqual(answer);
    expect(await violations({ layers, files: [target] })).toMatchObject({ total: 0, results: [] });
    expect(await violations({
      files, cap: 1, layers: [
        ['src.app', 'typo', 'appsx', 'src.domainishx', 'src.app.index'],
        ['app', 'domain', 'domain', 'isolated', 'App'], ['src.app.api', 'src.domain.model', 'src.app.index.d'],
      ],
    })).toEqual({ ...answer, unmatchedLayerPatterns: ['typo', 'appsx', 'src.domainishx', 'App', 'src.app.index.d'] });
    expect(await violations({ layers: [] })).toMatchObject({ results: [], total: 0, unmatchedLayerPatterns: [] });
    await expect(violations({ layers: [['app'], ['app']] })).rejects.toMatchObject({ code: 'InvalidArgument' });
  });

  it('check_layer_violations counts sites and get_coupling_metrics counts distinct neighbors per project before capping', async () => {
    const { write, load, violations, coupling } = solution();
    write(root, { files: [], ...references(app, node) });
    const source = 'shared.ts';
    write(source, "import './allowed';\n".repeat(101) + "import 'mapped';\n".repeat(101));
    write('allowed.ts', 'export {};');
    write('first.ts', 'export {};');
    write('second.ts', 'export {};');
    write(app, { compilerOptions: { paths: { mapped: ['./first'] } }, files: [source] });
    write(node, { compilerOptions: { paths: { mapped: ['./second'] } }, files: [source] });
    await load();
    const files = [source, './shared.ts'];
    const rows = [
      couplingRow('allowed.ts', 1, 0, 0, app),
      couplingRow('first.ts', 1, 0, 0, app),
      couplingRow(source, 0, 2, 1, app),
      couplingRow('allowed.ts', 1, 0, 0, node),
      couplingRow('second.ts', 1, 0, 0, node),
      couplingRow(source, 0, 2, 1, node),
    ];
    expect(await coupling()).toMatchObject({ results: rows, total: 6, incomplete: false });
    expect(await coupling({ files })).toMatchObject({ results: [rows[2], rows[5]], total: 2 });
    expect(await coupling({ project: node, files })).toMatchObject({ results: [rows[5]], total: 1 });
    expect(await coupling({ files, cap: 1 })).toMatchObject({ results: [rows[2]], total: 2, omitted: 1, truncated: true });
    const layers = [['first', 'second'], ['shared', 'allowed']];
    const both = await violations({ layers, cap: 500, files });
    expect(both).toMatchObject({ total: 202, unmatchedLayerPatterns: [], results: [
      ...Array.from({ length: 101 }, (_, i) => ({ project: app, target: 'first.ts', line: 102 + i })),
      ...Array.from({ length: 101 }, (_, i) => ({ project: node, target: 'second.ts', line: 102 + i })),
    ] });
    for (const cap of [undefined, 1, 500]) {
      const returned = Math.min(cap ?? 100, 101);
      const answer = await violations({ layers, project: app, files, cap });
      expect(answer).toMatchObject({
        total: 101, omitted: 101 - returned, truncated: returned < 101, unmatchedLayerPatterns: ['second'],
        results: Array.from({ length: returned }, (_, i) => ({ project: app, target: 'first.ts', line: 102 + i })),
      });
    }
    expect(await violations({ layers: [['first'], ['shared', 'second']], files })).toMatchObject({ total: 101 });
    expect(await violations({ layers, project: node, files: ['allowed.ts'] })).toMatchObject({
      total: 0, unmatchedLayerPatterns: ['first'],
    });
  });

  it('check_layer_violations rejects malformed nested rules at the wire and worker boundaries', async () => {
    const { rt, load, violations } = solution();
    await load();
    const schema = z.object(checkLayerViolationsTool.inputSchema);
    for (const bad of [{ cap: 501 }, { files: [] }, { files: [''] }, { project: '' }]) {
      expect(schema.safeParse({ layers: [], ...bad }).success).toBe(false);
    }
    for (const layers of [undefined, ['app'], [[42]]]) {
      expect(schema.safeParse({ layers }).success).toBe(false);
      await expect(rt.query('checkLayerViolations', { layers })).rejects.toMatchObject({ code: 'InvalidArgument' });
    }
    const long = 'x'.repeat(1000);
    await expect(violations({ layers: [[long], [long]] })).rejects.toMatchObject({
      code: 'InvalidArgument', message: expect.stringContaining('1000 chars'),
    });
  });

  it('get_coupling_metrics counts distinct neighbors and isolated modules and find_circular_imports groups overlapping cycles', async () => {
    const { dir, write, load, cycles, rt } = solution();
    write(root, { files: ['a.ts', 'b.ts', 'c.ts', 'tail.ts', 'self.ts', 'isolated.ts'] });
    write('a.ts', "import './b'; import './b'; import './leaf';");
    write('b.ts', "export * from './a'; import('./c');");
    write('c.ts', "require('./b');");
    write('tail.ts', "import './a';");
    write('leaf.ts', 'export {};');
    write('self.ts', "import './self';");
    write('isolated.ts', 'export {};');
    const { workspaceId } = await load();
    const tool = SPINE_TOOLS.find((entry) => entry.name === 'get_coupling_metrics');
    expect(tool, 'missing descriptor: get_coupling_metrics').toBeDefined();
    expect(tool).toBe(getCouplingMetricsTool);
    const rows = [
      couplingRow('a.ts', 2, 2, 0.5),
      couplingRow('b.ts', 2, 2, 0.5),
      couplingRow('c.ts', 1, 1, 0.5),
      couplingRow('isolated.ts', 0, 0, null),
      couplingRow('leaf.ts', 1, 0, 0),
      couplingRow('self.ts', 1, 1, 0.5),
      couplingRow('tail.ts', 0, 1, 1),
    ];
    expect(await tool!.run(rt, { workspaceId })).toEqual({
      results: rows, projects: [root], incompleteProjects: [], incomplete: false, total: 7, omitted: 0, truncated: false,
    });
    expect(await tool!.run(rt, { files: ['a.ts', './a.ts', join(dir, 'a.ts')], cap: 1 })).toMatchObject({
      results: [rows[0]], total: 1, omitted: 0, truncated: false,
    });
    const answer = await cycles({ workspaceId });
    expect(answer).toEqual({
      results: [
        { project: root, files: ['a.ts', 'b.ts', 'c.ts'], incomplete: false },
        { project: root, files: ['self.ts'], incomplete: false },
      ],
      projects: [root], incompleteProjects: [], incomplete: false, total: 2, omitted: 0, truncated: false,
    });
    const files = ['a.ts', 'b.ts', './b.ts', join(dir, 'b.ts')];
    expect(await cycles({ files })).toMatchObject({ results: [answer.results[0]], total: 1 });
    expect(await cycles({ files: ['leaf.ts'] })).toMatchObject({ results: [], total: 0 });
    await expect(cycles({ files: ['src/app.ts'] })).rejects.toMatchObject({ code: 'NoOwner' });
  });

  it('find_circular_imports opts into type-only edges and get_coupling_metrics always counts them without rounding', async () => {
    const { write, load, cycles, coupling } = solution();
    write(root, { files: ['a.ts', 'b.ts', 'c.ts', 'd.ts'] });
    write('a.ts', "import { type T, value } from './b'; import './c'; export type A = T;");
    write('b.ts', "import './a'; export interface T {} export const value = 1;");
    write('c.ts', "export type { A } from './a';");
    write('d.ts', "import type { T } from './b';");
    await load();
    expect(await coupling()).toMatchObject({ results: [
      couplingRow('a.ts', 2, 2, 0.5),
      couplingRow('b.ts', 2, 1, 1 / 3),
      couplingRow('c.ts', 1, 1, 0.5),
      couplingRow('d.ts', 0, 1, 1),
    ] });
    const row = { project: root, files: ['a.ts', 'b.ts'], incomplete: false };
    for (const includeTypeOnly of [undefined, false]) {
      expect(await cycles({ includeTypeOnly })).toMatchObject({ results: [row], total: 1 });
    }
    expect(await cycles({ includeTypeOnly: true })).toMatchObject({
      results: [{ ...row, files: ['a.ts', 'b.ts', 'c.ts'] }], total: 1,
    });
  });

  it('graph project_graph includes the solution root and counts only first owners', async () => {
    expect(await solutionGraph('project_graph')).toMatchObject({
      results: [
        { project: 'tsconfig.json', references: ['tsconfig.app.json', 'tsconfig.node.json'], ownedFiles: 0, status: 'healthy' },
        { project: 'tsconfig.app.json', references: [], ownedFiles: 2, status: 'healthy' },
        { project: 'tsconfig.node.json', references: [], ownedFiles: 1, status: 'healthy' },
      ],
      total: 3, incomplete: false,
    });
  });

  it('graph module_dependencies resolves the app alias only in its project', async () => {
    expect(await solutionGraph('module_dependencies')).toMatchObject({
      results: { 'src/aliased.ts': [
        { project: 'tsconfig.app.json', target: 'src/app.ts', specifier: '@/app', kind: 'import', typeOnly: false, line: 1, character: 25 },
      ] },
      total: 1, unresolved: {}, nonliteral: {}, incomplete: false,
    });
  });

  it('graph and check_layer_violations preserve partial coverage and recover empty configs after repair', async () => {
    const { write, load, configs, modules, cycles, violations, coupling } = solution();
    const missing = 'missing.json';
    write(root, { files: [], ...references(app, './tsconfig.app.json', extra, missing) });
    write(extra, '{"files":[],"references":[{"path":"./tsconfig.node.json"}],');
    await load();
    const failed = [extra, missing].map((project) => expect.objectContaining({ project, code: 'InvalidTsconfig' }));
    const before = await configs();
    expect(before).toMatchObject({ incomplete: true, failed, total: 5 });
    expect(before.results).toEqual([
      { project: root, references: [app, extra, missing], ownedFiles: 0, status: 'healthy', incomplete: false },
      { project: app, references: [], ownedFiles: 2, status: 'healthy', incomplete: false },
      { project: extra, references: [node], ownedFiles: null, status: 'broken', incomplete: true },
      { project: node, references: [], ownedFiles: 1, status: 'healthy', incomplete: false },
      { project: missing, references: null, ownedFiles: null, status: 'missing', incomplete: true },
    ]);
    for (const project of [extra, missing]) {
      expect(await configs({ project })).toMatchObject({ results: before.results.filter((row) => row.project === project), failed });
      await expect(modules({ project })).rejects.toMatchObject({ code: 'InvalidTsconfig', message: expect.stringContaining(project) });
      await expect(violations({ project, layers: [] })).rejects.toMatchObject({ code: 'InvalidTsconfig' });
      await expect(coupling({ project })).rejects.toMatchObject({ code: 'InvalidTsconfig' });
      await expect(cycles({ project })).rejects.toMatchObject({ code: 'InvalidTsconfig', message: expect.stringContaining(project) });
    }
    expect(await modules()).toMatchObject({ failed, incomplete: true, total: 1, results: { 'src/aliased.ts': [{ project: app }] } });
    write('vite.config.ts', "import './vite.config';");
    expect(await cycles()).toMatchObject({
      results: [{ project: node, files: ['vite.config.ts'], incomplete: false }], failed, incomplete: true, total: 1,
    });
    expect(await cycles({ project: app })).toMatchObject({ results: [], failed, incomplete: true });
    expect(await coupling({ project: app })).toMatchObject({
      results: [couplingRow('src/aliased.ts', 0, 1, 1, app), couplingRow('src/app.ts', 1, 0, 0, app)],
      failed, incomplete: true, incompleteProjects: [],
    });
    expect(await violations({ layers: [['app'], ['aliased']] })).toMatchObject({
      results: [{ project: app, target: 'src/app.ts' }], total: 1, failed, incomplete: true,
    });
    write(extra, { files: [], ...references(node) });
    write(missing, { files: ['src/app.ts'] });
    expect(await configs()).toMatchObject({ incomplete: false, results: [
      { project: root }, { project: app }, { project: extra, ownedFiles: 0 }, { project: node }, { project: missing, ownedFiles: 0 },
    ] });
    expect(await modules()).not.toHaveProperty('failed');
    expect(await violations({ project: extra, layers: [['app']] })).toMatchObject({
      total: 0, incomplete: false, unmatchedLayerPatterns: ['app'],
    });
    expect(await modules({ project: extra })).toMatchObject({ total: 0, incomplete: false });
    expect(await coupling({ project: extra })).toMatchObject({ total: 0, results: [], incomplete: false });
  });

  it.each(['add', 'remove', 'reverse', 'hosted'] as const)('graph preserves installed topology until reload after %s', async (change) => {
    const { rt, write, load, configs, modules } = solution();
    write('shared.ts', 'export const bad: string = null;');
    write('extra.ts', 'export {};');
    const appConfig = { compilerOptions: { strict: true, paths: { '@/*': ['./src/*'] } }, files: ['src/app.ts', 'src/aliased.ts', 'shared.ts'] };
    write(app, appConfig);
    write(node, { compilerOptions: { strict: false }, files: ['vite.config.ts', 'shared.ts'] });
    write(extra, { files: ['extra.ts'] });
    await load();
    const order = change === 'remove' ? [node] : change === 'reverse' ? [node, app] : change === 'add' ? [app, node, extra] : [app, node];
    if (change === 'hosted') write(app, { ...appConfig, ...references(extra) });
    else write(root, { files: [], ...references(...order) });

    const verify = async (loaded: string[], direct: string[], hosted: string[]) => {
      const graph = await configs();
      expect(graph.results.map((row) => row.project)).toEqual([root, ...loaded]);
      expect(graph.results[0]!.references).toEqual(direct);
      expect(graph.results.find((row) => row.project === app)?.references ?? []).toEqual(hosted);
      const counts = new Map([[app, 2], [node, 1], [extra, 1]]);
      expect(graph.results.map((row) => row.ownedFiles)).toEqual([0, ...loaded.map((name, index) => counts.get(name)! + Number(index === 0))]);
      expect((await modules()).projects).toEqual(loaded);
      expect((await rt.status()).projects?.map((p) => p.path.split('/').pop())).toEqual(loaded);
      const diagnostic = await projectDiagnosticsTool.run(rt, { files: ['shared.ts'] });
      expect(diagnostic.total).toBe(loaded[0] === app ? 1 : 0);
    };
    await verify([app, node], [app, node], []);
    await load();
    await verify(change === 'hosted' ? [app, extra, node] : order, order, change === 'hosted' ? [extra] : []);
  });

  it.each(['missing', 'broken'] as const)('graph retains hosted ownership but drops module edges while config is %s', async (status) => {
    const { rt, dir, write, load, configs, modules, cycles, coupling } = solution();
    const good = readFileSync(join(dir, app), 'utf8');
    write('vite.config.ts', 'function healthy() {} class Healthy { x = 1; a() { return this.x } b() { return this.x } }');
    const classes = cohesion(rt);
    const query = metrics(rt);
    const goodNode = readFileSync(join(dir, node), 'utf8');
    await load();
    if (status === 'missing') rmSync(join(dir, app));
    else write(app, '{ broken');
    const failed = [expect.objectContaining({ project: app, code: 'InvalidTsconfig' })];
    expect(await configs({ project: app })).toMatchObject({ results: [{ status, ownedFiles: 2, incomplete: true }], failed });
    expect(await modules()).toMatchObject({ projects: [node], total: 0, failed, incomplete: true });
    expect(await coupling()).toMatchObject({
      projects: [node], results: [couplingRow('vite.config.ts', 0, 0, null, node)], failed, incomplete: true,
    });
    const callables = [{ name: 'healthy' }, { name: 'a' }, { name: 'b' }];
    expect(await query()).toMatchObject({ projects: [node], total: 3, results: callables, failed, incomplete: true });
    expect(await classes()).toMatchObject({
      projects: [node], total: 1, results: [{ name: 'Healthy', ...pairs(1, 1) }], failed, incomplete: true,
    });
    for (const filter of [{ project: app }, { files: ['src/app.ts'] }]) {
      await expect(modules(filter)).rejects.toMatchObject({ code: 'InvalidTsconfig', message: expect.stringContaining(app) });
      await expect(coupling(filter)).rejects.toMatchObject({ code: 'InvalidTsconfig', message: expect.stringContaining(app) });
      await expect(cycles(filter)).rejects.toMatchObject({ code: 'InvalidTsconfig', message: expect.stringContaining(app) });
      await expect(query(filter)).rejects.toMatchObject({ code: 'InvalidTsconfig', message: expect.stringContaining(app) });
      await expect(classes(filter)).rejects.toMatchObject({ code: 'InvalidTsconfig', message: expect.stringContaining(app) });
    }
    write(node, '{ broken');
    const bothFailed = [...failed, expect.objectContaining({ project: node, code: 'InvalidTsconfig' })];
    expect(await configs()).toMatchObject({
      results: [
        { project: root, ownedFiles: 0, status: 'healthy', references: [app, node] },
        { project: app, ownedFiles: 2, status, incomplete: true },
        { project: node, ownedFiles: 1, status: 'broken', incomplete: true },
      ],
      failed: bothFailed, incomplete: true,
    });
    expect(await modules({ project: root })).toMatchObject({ total: 0, failed: bothFailed, incomplete: true });
    expect(await coupling({ project: root })).toMatchObject({ total: 0, failed: bothFailed, incomplete: true });
    await expect(coupling()).rejects.toMatchObject({ code: 'InvalidTsconfig', message: expect.stringContaining(app) });
    await expect(modules()).rejects.toMatchObject({ code: 'InvalidTsconfig', message: expect.stringContaining(app) });
    expect(await cycles({ project: root })).toMatchObject({ results: [], projects: [], total: 0, failed: bothFailed, incomplete: true });
    await expect(cycles()).rejects.toMatchObject({ code: 'InvalidTsconfig', message: expect.stringContaining(app) });
    expect(await query({ project: root })).toMatchObject({ results: [], total: 0, failed: bothFailed, incomplete: true });
    await expect(query()).rejects.toMatchObject({ code: 'InvalidTsconfig', message: expect.stringContaining(app) });

    write(app, good);
    write(node, goodNode);
    expect(await configs({ project: app })).toMatchObject({ results: [{ status: 'healthy', ownedFiles: 2 }], incomplete: false });
    expect(await modules()).toMatchObject({ projects: [app, node], total: 1, incomplete: false });
    expect(await coupling()).toMatchObject({ projects: [app, node], total: 3, incomplete: false });
    expect(await query()).toMatchObject({ projects: [app, node], total: 3, results: callables, incomplete: false });
    expect(await classes()).toMatchObject({
      projects: [app, node], total: 1, results: [{ name: 'Healthy', ...pairs(1, 1) }], incomplete: false,
    });
  });

  it('graph rejects cyclic repair without installing partial topology', async () => {
    const { dir, write, load, configs, modules } = solution();
    const good = readFileSync(join(dir, app), 'utf8');
    write(root, { files: [], ...references(app, node, extra) });
    write(extra, '{ broken');
    await load();
    write(app, { ...JSON.parse(good), ...references(extra) });
    write(extra, { files: ['vite.config.ts'], ...references(app) });
    const failed = [expect.objectContaining({ project: extra, message: expect.stringContaining('tsconfig reference cycle') })];
    for (const answer of [await configs(), await modules()]) expect(answer).toMatchObject({ failed, incomplete: true });
    expect((await configs()).results).toMatchObject([{ references: [app, node, extra] }, { references: [] }, { references: [] }, { references: null }]);
    expect(await modules()).toMatchObject({ total: 1, projects: [app, node] });
    write(app, good);
    expect(await configs()).toMatchObject({ incomplete: false, results: [{}, {}, {}, { project: extra, references: [app], status: 'healthy' }] });
    expect(await modules()).toMatchObject({ projects: [app, node, extra], incomplete: false });
  });

  it.each(['single', 'shared', 'distinct'] as const)('graph resolves %s configured spelling without materializing a Program', async (layout) => {
    const { write, link, dir, load, modules, cycles } = solution();
    link('src', 'alias');
    link('src', 'third');
    write('src/app.ts', "import '../imported';");
    write('imported.ts', "import './importOnly/leaf';");
    mkdirSync(join(dir, 'importOnly'));
    write('importOnly/leaf.ts', "import '../imported';");
    link('importOnly', 'outsideAlias');
    if (layout !== 'single') write(node, { files: ['vite.config.ts', layout === 'shared' ? 'src/app.ts' : 'alias/app.ts'] });
    const state = initState(join(dir, root), 'ws_graph');
    const owner = async (file: string, project?: string) => {
      try {
        return await handle(state, { kind: 'projectGraph', files: [join(dir, file)], ...(project ? { project: join(dir, project) } : {}) });
      } finally {
        expect(projectsOf(state).every((host) => !host.materialized)).toBe(true);
      }
    };
    expect(await owner('src/app.ts')).toMatchObject({ items: [{ project: normalizePath(join(dir, app)), ownedFiles: 2 }] });
    const expected = layout === 'distinct' ? node : app;
    expect(await owner('alias/app.ts')).toMatchObject({ items: [{ project: normalizePath(join(dir, expected)), ownedFiles: 2 }] });
    if (layout === 'distinct') {
      for (const project of [undefined, app]) await expect(owner('third/app.ts', project)).rejects.toMatchObject({ name: 'InvalidArgumentError' });
    }
    await expect(owner('outsideAlias/leaf.ts')).rejects.toMatchObject({ name: 'NoOwnerError' });
    await load();
    // pathKey folds case only on Windows, where "e" sorts before "o".
    const members = ['importOnly/leaf.ts', 'imported.ts'];
    if (process.platform === 'win32') members.reverse();
    const group = { project: app, files: members, incomplete: false };
    for (const files of [['imported.ts'], ['outsideAlias/leaf.ts', 'importOnly/leaf.ts', join(dir, 'imported.ts')]]) {
      expect(await cycles({ files, project: app })).toMatchObject({ results: [group], total: 1 });
    }
    if (layout === 'single') {
      expect(await cycles({ files: ['alias/app.ts'] })).toMatchObject({ results: [], total: 0 });
      expect(await modules({ files: ['alias/app.ts'] })).toMatchObject({
        total: 1, results: { 'src/app.ts': [{ project: app, target: 'imported.ts' }] },
      });
      const answer = await modules({ files: ['alias/app.ts', 'src/../alias/app.ts', join(dir, 'alias/app.ts')], cap: 1 });
      expect(answer).toMatchObject({ total: 1, omitted: 0, results: { 'src/app.ts': [{ project: app, target: 'imported.ts' }] } });
      expect(answer).not.toHaveProperty('external');
    } else if (layout === 'distinct') {
      await expect(modules({ files: ['third/app.ts'], project: app })).rejects.toMatchObject({ code: 'InvalidArgument' });
      await expect(cycles({ files: ['third/app.ts'], project: app })).rejects.toMatchObject({ code: 'InvalidArgument' });
    }
  });

  it('graph keeps separate targets for import-only aliases with different parents', async () => {
    const { dir, write, link, load, modules, cycles, violations } = solution();
    mkdirSync(join(dir, 'shared'));
    mkdirSync(join(dir, 'nested'));
    link('shared', 'nested/alias');
    link('shared', 'third');
    write(app, { compilerOptions: { preserveSymlinks: true, module: 'ESNext', moduleResolution: 'Bundler' }, files: ['src/app.ts'] });
    write('src/app.ts', "import '../shared/base'; import '../nested/alias/base';");
    write('shared/base.ts', "import '../dep';");
    write('dep.ts', 'export {};');
    write('nested/dep.ts', 'export {};');
    const host = buildProjects(resolveTypeScript(dir).ts, join(dir, root))[0]!;
    try {
      const names = host.getProgram().getSourceFiles().filter((source) => source.fileName.endsWith('/base.ts')).map((source) => source.fileName);
      expect(new Set(names).size).toBe(2);
      expect(new Set(names.map((name) => realpathSync(name))).size).toBe(1);
    } finally {
      host.evict();
    }
    await load();
    const expected = { 'shared/base.ts': [{ target: 'dep.ts' }], 'nested/alias/base.ts': [{ target: 'nested/dep.ts' }] };
    expect(await modules()).toMatchObject({ total: 4, results: expected });
    for (const [name, edges] of Object.entries(expected)) {
      expect(await modules({ files: [name] })).toMatchObject({ total: 1, results: { [name]: edges } });
    }
    expect(await violations({ layers: [['dep'], ['app']], files: ['src/app.ts'] })).toMatchObject({
      total: 0, unmatchedLayerPatterns: [],
    });
    expect(await violations({ layers: [['shared', 'nested.alias'], ['app']] })).toMatchObject({
      total: 2, results: [{ target: 'shared/base.ts' }, { target: 'nested/alias/base.ts' }],
    });
    expect(await modules({ files: Object.keys(expected) })).toMatchObject({ total: 2, results: expected });
    await expect(modules({ files: ['third/base.ts'] })).rejects.toMatchObject({ code: 'InvalidArgument' });
    await expect(cycles({ files: ['third/base.ts'] })).rejects.toMatchObject({ code: 'InvalidArgument' });
  });

  it('graph checks broken physical owner before healthy sibling membership', async () => {
    const { write, link, load, modules, cycles, violations } = solution();
    link('src', 'alias');
    link('src', 'third');
    const good = { files: ['src/app.ts'] };
    write(app, good);
    write('src/app.ts', "import '../dep';");
    write('dep.ts', 'export {};');
    write('vite.config.ts', "import './alias/app';");
    await load();
    write(app, '{ broken');
    const filter = { files: ['third/app.ts'], project: node };
    await expect(modules(filter)).rejects.toMatchObject({ code: 'InvalidTsconfig', message: expect.stringContaining(app) });
    await expect(violations({ ...filter, layers: [] })).rejects.toMatchObject({ code: 'InvalidTsconfig' });
    await expect(cycles(filter)).rejects.toMatchObject({ code: 'InvalidTsconfig', message: expect.stringContaining(app) });
    expect(await modules({ project: node })).toMatchObject({ total: 2, incomplete: true, failed: [{ project: app }], results: {
      'alias/app.ts': [{ project: node, target: 'dep.ts' }],
    } });
    write(app, good);
    expect(await modules(filter)).toMatchObject({ total: 1, incomplete: false, results: { 'alias/app.ts': [{ project: node }] } });
  });

  it('graph keeps same source and repeated spans distinct across project-specific resolution', async () => {
    const { write, load, configs, modules, cycles } = solution();
    for (const [project, path] of [[app, 'src/app'], [node, 'vite.config']] as const) {
      write(project, { compilerOptions: { paths: { '@/*': ['./' + path] } }, files: ['shared.ts'] });
    }
    write('shared.ts', "import '@/x';\nimport '@/x';\nimport './indirect';");
    write('indirect.ts', "import './leaf';");
    write('leaf.ts', 'export {};');
    await load();
    expect((await configs()).results.map((row) => row.ownedFiles)).toEqual([0, 1, 0]);
    const result = await modules({ files: ['shared.ts', './shared.ts'] });
    expect(result.total).toBe(6);
    expect(result.results['shared.ts']).toMatchObject([
      { project: app, target: 'src/app.ts', line: 1 }, { project: app, target: 'src/app.ts', line: 2 }, { project: app, target: 'indirect.ts' },
      { project: node, target: 'vite.config.ts', line: 1 }, { project: node, target: 'vite.config.ts', line: 2 }, { project: node, target: 'indirect.ts' },
    ]);
    expect(await modules({ project: node, files: ['indirect.ts'] })).toMatchObject({ total: 1, results: {
      'indirect.ts': [{ project: node, target: 'leaf.ts' }],
    } });
    expect(await configs({ project: node, files: ['shared.ts'] })).toMatchObject({ total: 0 });
    write('src/app.ts', "import '../shared';");
    write('vite.config.ts', "import './shared';");
    const groups = [
      { project: app, files: ['shared.ts', 'src/app.ts'], incomplete: false },
      { project: node, files: ['shared.ts', 'vite.config.ts'], incomplete: false },
    ];
    expect(await cycles({ files: ['shared.ts'] })).toMatchObject({ results: groups, total: 2 });
    write('vite.config.ts', 'export {};');
    expect(await cycles()).toMatchObject({ results: [groups[0]], total: 1 });
  });

  it.each([false, true])('graph marks unavailable outgoing require adjacency when dep root listed = %s', async (listed) => {
    const { dir, write, load, modules, cycles } = solution();
    write(root, { files: listed ? ['root.ts', 'dep.ts', 'unrelated.ts'] : ['root.ts', 'unrelated.ts'] });
    write('unrelated.ts', 'export {};');
    write('root.ts', "const d = require('./dep');");
    write('dep.ts', "import './root';");
    const host = buildProjects(resolveTypeScript(dir).ts, join(dir, root))[0]!;
    try {
      expect(!!host.getProgram().getSourceFile(normalizePath(join(dir, 'dep.ts')))).toBe(listed);
    } finally {
      host.evict();
    }
    await load();
    const answer = await modules();
    expect(answer).toMatchObject({
      total: listed ? 2 : 1, incomplete: !listed, incompleteProjects: listed ? [] : [root],
      results: { 'root.ts': [{ target: 'dep.ts', kind: 'require', incomplete: !listed }] },
    });
    if (listed) expect(answer.results['dep.ts']).toMatchObject([{ target: 'root.ts', incomplete: false }]);
    expect(await cycles()).toMatchObject({
      results: listed ? [{ project: root, files: ['dep.ts', 'root.ts'], incomplete: false }] : [],
      total: listed ? 1 : 0, incomplete: !listed, incompleteProjects: listed ? [] : [root],
    });
    expect(await cycles({ files: ['unrelated.ts'] })).toMatchObject({
      results: [], total: 0, incomplete: !listed, incompleteProjects: listed ? [] : [root],
    });
  });

  const aliasOptions = { preserveSymlinks: true, module: 'ESNext', moduleResolution: 'Bundler' };

  it.each([0, 1, 2])('get_coupling_metrics distinguishes library targets with %i eligible aliases', async (count) => {
    const { dir, write, link, load, coupling } = solution();
    mkdirSync(join(dir, 'real'));
    mkdirSync(join(dir, 'node_modules'));
    write('real/package.json', { name: 'pkg', types: './index.d.ts' });
    write('real/index.d.ts', 'export {};');
    link('real', 'node_modules/pkg');
    link('real', 'alias');
    const target = 'node_modules/pkg/index.d.ts';
    const spellings = ['real/index.d.ts', 'alias/index.d.ts'];
    const aliases = spellings.slice(0, count);
    const files = ['root.ts', 'unrelated.ts', ...aliases];
    write(root, { compilerOptions: { ...aliasOptions, noResolve: true }, files });
    write('unrelated.ts', 'export {};');
    write('root.ts', count === 2 ? "import 'pkg'; import 'other';" : "import 'pkg';");
    if (count === 2) {
      mkdirSync(join(dir, 'node_modules/other'));
      write('node_modules/other/package.json', { name: 'other', types: './index.d.ts' });
      write('node_modules/other/index.d.ts', 'export {};');
    }
    const absolute = (file: string) => normalizePath(join(dir, file));
    for (const file of spellings) expect(realpathSync(absolute(file))).toBe(realpathSync(absolute(target)));
    const host = buildProjects(resolveTypeScript(dir).ts, join(dir, root))[0]!;
    try {
      const graph = host.moduleGraph();
      expect([...graph.sources.values()].sort()).toEqual(files.map(absolute).sort());
      expect(graph.aliases(absolute(target)).sort()).toEqual(aliases.map(absolute).sort());
      expect(graph.facts[0]).toMatchObject({ resolution: 'file', externalLibrary: true, target: absolute(target) });
    } finally {
      host.evict();
    }
    await load();
    const incomplete = count === 2;
    const incompleteProjects = incomplete ? [root] : [];
    const externalDependencies = count === 0 ? [target] : count === 2 ? ['node_modules/other/index.d.ts'] : [];
    const isolated = (source: string) => ({ ...couplingRow(source, 0, 0, null), incomplete });
    const source = count === 1 ? couplingRow('root.ts', 0, 1, 1) : { ...isolated('root.ts'), externalDependencies };
    const results = [
      ...(count === 2 ? [isolated('alias/index.d.ts')] : []),
      ...(count === 0 ? [] : [count === 1 ? couplingRow('real/index.d.ts', 1, 0, 0) : isolated('real/index.d.ts')]),
      source, isolated('unrelated.ts'),
    ];
    expect(await coupling()).toEqual({
      results, projects: [root], incomplete, incompleteProjects, total: files.length, truncated: false, omitted: 0,
    });
    expect(await coupling({ project: root, files: ['root.ts'] })).toMatchObject({ results: [source], total: 1 });
    expect(await coupling({ files: ['unrelated.ts'] })).toMatchObject({
      results: [isolated('unrelated.ts')], incomplete, incompleteProjects,
    });
  });

  it.each([false, true])('find_circular_imports and check_layer_violations resolve require targets only through unique Program aliases, double = %s', async (double) => {
    const { dir, write, link, load, modules, cycles, violations, coupling } = solution();
    mkdirSync(join(dir, 'real'));
    link('real', 'third');
    link('real', 'alias');
    const targets = double ? ['real/a.ts', 'alias/a.ts'] : ['real/a.ts'];
    write(root, { compilerOptions: { ...aliasOptions, noResolve: true }, files: ['root.ts', 'unrelated.ts', ...targets] });
    write('root.ts', "require('./third/a');");
    write('real/a.ts', "import '../root';");
    write('unrelated.ts', 'export {};');
    const host = buildProjects(resolveTypeScript(dir).ts, join(dir, root))[0]!;
    try {
      const names = host.getProgram().getSourceFiles().map((source) => source.fileName);
      for (const file of ['real/a.ts', 'alias/a.ts', 'third/a.ts']) {
        expect(names.includes(normalizePath(join(dir, file)))).toBe(targets.includes(file));
      }
    } finally {
      host.evict();
    }
    await load();
    const raw = await modules();
    expect(raw).toMatchObject({
      incomplete: false, incompleteProjects: [], results: { 'root.ts': [{ target: 'third/a.ts', kind: 'require' }] },
    });
    for (const target of targets) expect(raw.results[target]).toMatchObject([{ target: 'root.ts' }]);
    const unrelated = { ...couplingRow('unrelated.ts', 0, 0, null), incomplete: double };
    expect(await coupling()).toMatchObject({
      results: double ? [
        { ...couplingRow('alias/a.ts', 0, 1, 1), incomplete: true },
        { ...couplingRow('real/a.ts', 0, 1, 1), incomplete: true },
        { ...couplingRow('root.ts', 2, 0, 0), incomplete: true }, unrelated,
      ] : [couplingRow('real/a.ts', 1, 1, 0.5), couplingRow('root.ts', 1, 1, 0.5), unrelated],
      incomplete: double, incompleteProjects: double ? [root] : [],
    });
    expect(await coupling({ files: ['unrelated.ts'] })).toMatchObject({ results: [unrelated], incomplete: double });
    const layers = [['real'], ['root']];
    expect(await violations({ layers })).toMatchObject({
      results: double ? [] : [{ project: root, source: 'root.ts', target: 'real/a.ts', kind: 'require' }],
      total: double ? 0 : 1, incomplete: double, incompleteProjects: double ? [root] : [],
    });
    expect(await violations({ layers, files: ['unrelated.ts'] })).toMatchObject({
      results: [], total: 0, incomplete: double, incompleteProjects: double ? [root] : [],
    });
    if (double) {
      for (const files of [undefined, ['unrelated.ts']]) {
        expect(await cycles({ files })).toMatchObject({ results: [], total: 0, incomplete: true, incompleteProjects: [root] });
      }
      await expect(cycles({ files: ['third/a.ts'] })).rejects.toMatchObject({ code: 'InvalidArgument' });
      await expect(coupling({ files: ['third/a.ts'] })).rejects.toMatchObject({ code: 'InvalidArgument' });
    } else {
      expect(await cycles()).toMatchObject({
        results: [{ project: root, files: ['real/a.ts', 'root.ts'], incomplete: false }],
        total: 1, incomplete: false, incompleteProjects: [],
      });
    }
  });

  it('graph and check_layer_violations distinguish ambient declarations from unresolved literals', async () => {
    const { write, load, modules, cycles, violations, coupling } = solution();
    write(root, { files: ['root.ts', 'ambient.d.ts'] });
    write('ambient.d.ts', "declare module 'virtual' { export const a: number; }");
    write('root.ts', "import 'virtual';\nimport './missing';");
    await load();
    const answer = await modules();
    expect(answer).toMatchObject({
      total: 2, incomplete: true, incompleteProjects: [root],
      results: { 'root.ts': [{ resolution: 'ambient', ambient: 'virtual', incomplete: true,
        declarations: [{ file: 'ambient.d.ts', line: 1, character: 16 }] }] },
      unresolved: { 'root.ts': [{ specifier: './missing', line: 2 }] },
    });
    expect(await violations({ layers: [['virtual', 'ambient'], ['root']] })).toMatchObject({
      results: [], total: 0, incomplete: true, unmatchedLayerPatterns: ['virtual'],
    });
    expect(answer.results['root.ts']![0]).not.toHaveProperty('target');
    expect(await coupling()).toMatchObject({
      results: ['ambient.d.ts', 'root.ts'].map((file) => ({ ...couplingRow(file, 0, 0, null), incomplete: true })),
      incomplete: true, incompleteProjects: [root],
    });
    for (const files of [undefined, ['ambient.d.ts']]) {
      expect(await cycles({ files })).toMatchObject({ results: [], total: 0, incomplete: true, incompleteProjects: [root] });
    }
  });

  it('graph and check_layer_violations classify syntax, ignore decoys and use import and require export conditions', async () => {
    const { dir, write, load, modules, cycles, violations, coupling } = solution();
    mkdirSync(join(dir, 'node_modules/pkg'), { recursive: true });
    write('node_modules/pkg/package.json', { name: 'pkg', exports: { import: './esm.d.ts', require: './cjs.d.ts' } });
    for (const mode of ['esm', 'cjs']) write('node_modules/pkg/' + mode + '.d.ts', 'export {};');
    write(root, { compilerOptions: { module: 'ESNext', moduleResolution: 'Bundler' }, files: ['root.ts', 'dep.ts'] });
    write('dep.ts', 'export interface T {} export const v = 1;');
    const lines = [
      "import './dep';",
      "export * from './dep';",
      "import type { T } from './dep';",
      "export type { T } from './dep';",
      "import { type T as U } from './dep';",
      "export { type T as V } from './dep';",
      "import { type T as W, v } from './dep';",
      "export { type T as X, v } from './dep';",
      "type Y = import('./dep').T;",
      "import Z = require('./dep');",
      "import(`./dep`);",
      "require('./dep');",
      "import 'pkg';",
      "require('pkg');",
      "import('./missing');",
      "import(path);",
      "require(path + '.ts');",
      "function f(require: Function) { require('./dep'); }",
      "obj.require('./dep');",
      "/* import './dep'; */",
      'const lookalike = "require(\'./dep\')";',
      'export { v };',
      "const emoji = '😀'; import('./\\u0064ep');",
      "import 'pkg';",
    ];
    write('root.ts', lines.join('\r\n'));
    await load();
    const result = await modules();
    expect(result).toMatchObject({ total: 19, incomplete: false, unresolved: { 'root.ts': [{ line: 15, specifier: './missing' }] },
      nonliteral: { 'root.ts': [{ line: 16, expression: 'path' }, { line: 17, expression: "path + '.ts'" }] } });
    const answer = await violations({ layers: [['dep', 'pkg'], ['root']] });
    expect(answer).toMatchObject({
      total: 13, incomplete: true, incompleteProjects: [root], unmatchedLayerPatterns: ['pkg'],
      results: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 23].map((line) => ({
        line, source: 'root.ts', target: 'dep.ts', project: root, incomplete: true,
        typeOnly: [3, 4, 5, 6, 9].includes(line),
      })),
    });
    const edge = (line: number, kind: string, typeOnly: boolean, target = 'dep.ts') => ({
      line, kind, typeOnly, target, project: root, specifier: line < 13 ? './dep' : 'pkg',
      character: lines[line - 1]!.indexOf(line === 11 ? '`' : "'") + 1, src: lines[line - 1],
    });
    expect(result.results['root.ts']).toMatchObject([
      edge(1, 'import', false), edge(2, 'export', false), edge(3, 'import', true), edge(4, 'export', true),
      edge(5, 'import', true), edge(6, 'export', true), edge(7, 'import', false), edge(8, 'export', false),
      edge(9, 'importType', true), edge(10, 'importEquals', false), edge(11, 'dynamicImport', false), edge(12, 'require', false),
      edge(13, 'import', false, 'node_modules/pkg/esm.d.ts'), edge(14, 'require', false, 'node_modules/pkg/cjs.d.ts'),
      { line: 23, kind: 'dynamicImport', typeOnly: false, target: 'dep.ts', specifier: './\\u0064ep',
        character: lines[22]!.lastIndexOf("'./") + 1, src: lines[22] },
      edge(24, 'import', false, 'node_modules/pkg/esm.d.ts'),
    ]);
    expect(await coupling()).toEqual({
      results: [
        { ...couplingRow('dep.ts', 1, 0, 0), incomplete: true },
        { ...couplingRow('root.ts', 0, 1, 1), incomplete: true,
          externalDependencies: ['node_modules/pkg/cjs.d.ts', 'node_modules/pkg/esm.d.ts'] },
      ],
      projects: [root], incompleteProjects: [root], incomplete: true, total: 2, omitted: 0, truncated: false,
    });
    expect(await cycles()).toMatchObject({ results: [], total: 0, incomplete: false });
  });

  it('graph and check_layer_violations preserve external targets and partial failures when a sibling lists an absent source', async () => {
    const { dir, write, link, rt, configs, modules, cycles, violations, coupling } = solution();
    mkdirSync(join(dir, 'shared'));
    link('shared', 'alias');
    write('src/tsconfig.json', { files: [], ...references('app.json', '../tsconfig.node.json') });
    write('src/app.json', { files: ['app.ts'] });
    write('src/app.ts', "import '../shared/vite.config'; function local() {}");
    write('shared/vite.config.ts', 'export {};');
    write('isolated.ts', 'function isolated() {}');
    write(node, { files: ['shared/vite.config.ts', 'isolated.ts', 'missing.ts'] });
    await rt.load(join(dir, 'src/tsconfig.json'));
    const path = normalizePath(join(dir, node));
    const target = normalizePath(join(dir, 'shared/vite.config.ts'));
    expect(await configs()).toMatchObject({ external: [path], results: [{}, {}, { project: path, ownedFiles: 3 }] });
    expect(await modules({ files: ['./app.ts'], project: 'app.json' })).toMatchObject({
      total: 1, incomplete: true, results: { 'app.ts': [{ target, project: 'app.json' }] },
      failed: [{ project: path, code: 'SourceUnreadable' }], external: expect.arrayContaining([path, target]),
    });
    const query = metrics(rt);
    expect(await query()).toMatchObject({
      results: [{ project: 'app.json', name: 'local', score: 1 }], total: 1,
      failed: [{ project: path, code: 'SourceUnreadable' }], incomplete: true, external: [path],
    });
    const rows = [couplingRow('app.ts', 0, 1, 1, 'app.json'), couplingRow(target, 1, 0, 0, 'app.json')];
    expect(await coupling()).toMatchObject({
      results: rows, total: 2, failed: [{ project: path, code: 'SourceUnreadable' }], incomplete: true,
      external: [target, path],
    });
    expect(await coupling({ project: 'app.json', files: ['app.ts'] })).toMatchObject({ results: [rows[0]], external: [path] });
    for (const filter of [{ project: path }, { files: [target] }, { project: 'app.json', files: ['../alias/vite.config.ts'] }]) {
      await expect(query(filter)).rejects.toMatchObject({ code: 'SourceUnreadable' });
      await expect(coupling(filter)).rejects.toMatchObject({ code: 'SourceUnreadable' });
    }
    const layers = [['shared'], ['app']];
    expect(await violations({ layers, files: ['./app.ts'], project: 'app.json' })).toMatchObject({
      results: [{ source: 'app.ts', project: 'app.json', target }], total: 1, incomplete: true,
      unmatchedLayerPatterns: [], failed: [{ project: path, code: 'SourceUnreadable' }],
      external: expect.arrayContaining([path, target]),
    });
    await expect(violations({ layers, files: [target] })).rejects.toMatchObject({ code: 'SourceUnreadable' });
    await expect(modules({ project: path })).rejects.toMatchObject({ code: 'SourceUnreadable' });
    await expect(modules({ files: [join(dir, 'isolated.ts')] })).rejects.toMatchObject({ code: 'SourceUnreadable' });
    await expect(modules({ files: [target] })).rejects.toMatchObject({ code: 'SourceUnreadable' });
    await expect(modules({ files: ['../alias/vite.config.ts'], project: 'app.json' })).rejects.toMatchObject({ code: 'SourceUnreadable' });
    expect(await modules()).toMatchObject({ total: 1, incomplete: true, failed: [{ project: path, code: 'SourceUnreadable' }] });
    write('shared/vite.config.ts', "import '../src/app';");
    const answer = await cycles({ project: 'app.json' });
    expect(answer).toMatchObject({
      results: [{ project: 'app.json', files: [target, 'app.ts'], incomplete: false }],
      total: 1, incomplete: true, failed: [{ project: path, code: 'SourceUnreadable' }],
      external: expect.arrayContaining([path, target]),
    });
    const { project, files } = answer.results[0]!;
    for (const filter of [{ project, files, cap: 1 }, { project: path }, { files: ['../alias/vite.config.ts'] }]) {
      await expect(cycles(filter)).rejects.toMatchObject({ code: 'SourceUnreadable', message: expect.stringContaining(node) });
    }
    for (const query of [configs, modules, cycles, coupling]) {
      await expect(query({ project: 'unknown.json' })).rejects.toMatchObject({ code: 'InvalidArgument' });
      await expect(query({ files: ['missing.ts'] })).rejects.toMatchObject({ code: 'FileNotFound' });
      await expect(query({ files: ['.'] })).rejects.toMatchObject({ code: 'InvalidArgument' });
    }
    write('missing.ts', 'export {};');
    expect(await coupling({ project: 'app.json', files: [target] })).toMatchObject({
      results: [couplingRow(target, 1, 1, 0.5, 'app.json')], incomplete: false, external: [target, path],
    });
    expect(await query()).toMatchObject({ total: 2, incomplete: false, results: [{ name: 'local' }, { name: 'isolated' }] });
  });

  it('caps a large module result without losing repeated sites or overflowing the argument limit', async () => {
    const { write, load, modules } = solution();
    write(root, { compilerOptions: { module: 'ESNext', target: 'ESNext', types: [] }, files: ['large.ts'] });
    // TypeScript walks preceding siblings for each dynamic import. Limit siblings per block.
    const block = '{\n' + 'import(p);\n'.repeat(50) + '}\n';
    write('large.ts', 'declare const p: string;\n' + ('{\n' + block.repeat(50) + '}\n').repeat(60));
    await load();
    const site = {
      project: root, kind: 'dynamicImport', typeOnly: false, expression: 'p', resolution: 'nonliteral',
      src: 'import(p);', character: 8, length: 1, incomplete: false,
    };
    expect(await modules({ cap: 2 })).toEqual({
      projects: [root], incomplete: false, incompleteProjects: [],
      total: 150_000, omitted: 149_998, truncated: true, results: {}, unresolved: {},
      nonliteral: { 'large.ts': [{ ...site, line: 4, start: 36 }, { ...site, line: 5, start: 47 }] },
    });
  });

  it('graph applies one cap across repeated resolved, unresolved and nonliteral sites after filtering', async () => {
    const { write, load, modules, configs } = solution();
    write('src/aliased.ts', "import './app';\n".repeat(99) + "import './missing';\nimport(name);");
    await load();
    for (const cap of [undefined, 1, 500]) {
      const answer = await modules({ cap, files: ['src/aliased.ts', './src/aliased.ts'], project: app });
      const returned = Math.min(cap ?? 100, 101);
      expect(answer).toMatchObject({ total: 101, omitted: 101 - returned, truncated: returned < 101, projects: [app, node] });
      expect(answer.results['src/aliased.ts']).toHaveLength(Math.min(99, returned));
      expect(Object.keys(answer.unresolved)).toHaveLength(Number(returned >= 100));
      expect(Object.keys(answer.nonliteral)).toHaveLength(Number(returned === 101));
    }
    expect(await configs({ cap: 1 })).toMatchObject({ total: 3, omitted: 2, truncated: true, results: [{ references: [app, node] }] });
    const complexity = SPINE_TOOLS.find((tool) => tool.name === 'get_complexity_metrics')!;
    const classMetrics = SPINE_TOOLS.find((tool) => tool.name === 'get_cohesion_metrics')!;
    for (const tool of [projectGraphTool, moduleDependenciesTool, findCircularImportsTool, complexity, classMetrics, getCouplingMetricsTool]) {
      const schema = z.object(tool.inputSchema);
      for (const bad of [{ cap: 501 }, { files: [] }, { files: [''] }, { project: '' }]) expect(schema.safeParse(bad).success).toBe(false);
    }
    expect(z.object(findCircularImportsTool.inputSchema).safeParse({ includeTypeOnly: 'true' }).success).toBe(false);
  });

  it.each(["import './missing';", "import(name);"])('get_coupling_metrics preserves coverage outside project and file filters for %s', async (site) => {
    const { write, load, coupling } = solution();
    write('src/aliased.ts', site);
    await load();
    const coverage = { incomplete: true, incompleteProjects: [app], total: 1 };
    expect(await coupling({ project: node })).toMatchObject({
      ...coverage, results: [couplingRow('vite.config.ts', 0, 0, null, node)],
    });
    expect(await coupling({ files: ['src/app.ts'] })).toMatchObject({
      ...coverage, results: [{ ...couplingRow('src/app.ts', 0, 0, null, app), incomplete: true }],
    });
  });

  it('find_circular_imports and get_coupling_metrics cap complete rows after deduplication, even past 100 repeated sites', async () => {
    const { write, load, cycles, coupling } = solution();
    const loops = Array.from({ length: 101 }, (_, index) => 'self' + index);
    write(root, { files: ['a.ts', 'b.ts', ...loops.map((name) => name + '.ts')] });
    write('a.ts', "import './b';\n".repeat(101));
    write('b.ts', "import './a';");
    for (const name of loops) write(name + '.ts', "import './" + name + "';");
    await load();
    const first = { project: root, files: ['a.ts', 'b.ts'], incomplete: false };
    for (const cap of [undefined, 1, 500]) {
      const answer = await cycles({ cap });
      const count = Math.min(cap ?? 100, 102);
      expect(answer).toMatchObject({ total: 102, omitted: 102 - count, truncated: count < 102 });
      expect(answer.results).toHaveLength(count);
      expect(answer.results[0]).toEqual(first);
      const scores = await coupling({ cap });
      const returned = Math.min(cap ?? 100, 103);
      expect(scores).toMatchObject({ total: 103, omitted: 103 - returned, truncated: returned < 103 });
      expect(scores.results).toHaveLength(returned);
      expect(scores.results[0]).toEqual(couplingRow('a.ts', 1, 1, 0.5));
    }
    expect(await cycles({ files: ['a.ts', 'b.ts', 'self0.ts'], cap: 1 })).toMatchObject({
      results: [first], total: 2, omitted: 1, truncated: true,
    });
    await expect(cycles({ files: ['a.ts', 'missing.ts'], cap: 1 })).rejects.toMatchObject({ code: 'FileNotFound' });
  });

  function linkedRoot() {
    const fixture = solution();
    const { dir, link, write, rt } = fixture;
    mkdirSync(join(dir, 'real'));
    link('real', 'link');
    write('real/a.ts', "import './a';");
    const config = join(dir, 'link', root);
    const load = () => rt.load(config);
    const verifyMembers = (expected: string[][]) => {
      const hosts = buildProjects(resolveTypeScript(dir).ts, config);
      try {
        expect(hosts.map((host) => host.getProgram().getSourceFiles()
          .map((source) => source.fileName).filter((file) => file.endsWith('/a.ts')).sort()))
          .toEqual(expected.map((files) => files.map((file) => normalizePath(join(dir, 'link', file))).sort()));
      } finally {
        for (const host of hosts) host.evict();
      }
    };
    return { ...fixture, load, verifyMembers };
  }

  const configured = ['a.ts', '../real/a.ts'];
  const third = '../third/a.ts';
  const fourth = '../fourth/a.ts';
  const allMembers = [...configured, third];

  function linkedMembers() {
    const fixture = linkedRoot();
    fixture.link('real', 'third');
    fixture.link('real', 'fourth');
    fixture.write('real/a.ts', "import './a'; import '../third/a';");
    return fixture;
  }

  it.each([false, true])('graphs replay distinct linked self-edges, import-only third = %s', async (withThird) => {
    const { write, load, cycles, modules, verifyMembers, coupling } = withThird ? linkedMembers() : linkedRoot();
    write('real/tsconfig.json', { files: configured, ...(withThird ? { compilerOptions: aliasOptions } : {}) });
    const members = withThird ? allMembers : configured;
    verifyMembers([members]);
    await load();
    const results = members.map((file) => ({ project: root, files: [file], incomplete: false }));
    const scores = members.map((file) => withThird
      ? couplingRow(file, file === third ? 3 : 1, file === third ? 1 : 2, file === third ? 1 / 4 : 2 / 3)
      : couplingRow(file, 1, 1, 0.5));
    expect(await coupling()).toEqual({
      results: scores, projects: [root], incompleteProjects: [], incomplete: false, total: members.length, omitted: 0, truncated: false,
    });
    for (const row of scores) {
      expect(await coupling({ project: row.project, files: [row.source], cap: 1 })).toMatchObject({ results: [row], total: 1 });
    }
    const answer = await cycles();
    expect(answer).toEqual({
      results, projects: [root], incompleteProjects: [], incomplete: false, total: members.length, omitted: 0, truncated: false,
    });
    for (const row of answer.results) {
      const { project, files } = row;
      expect(await cycles({ project, files, cap: 1 })).toMatchObject({ results: [row], total: 1, omitted: 0, truncated: false });
      expect(await cycles({ files })).toMatchObject({ results: [row], total: 1 });
    }
    expect(await cycles({ files: [...configured, ...configured], cap: 1 })).toMatchObject({
      results: [results[0]], total: 2, omitted: 1, truncated: true,
    });
    if (withThird) {
      for (const project of [undefined, root]) {
        await expect(cycles({ project, files: [fourth] })).rejects.toMatchObject({ code: 'InvalidArgument' });
        await expect(modules({ project, files: [fourth] })).rejects.toMatchObject({ code: 'InvalidArgument' });
        const exact = await modules({ project, files: [third], cap: 1 });
        expect(exact).toMatchObject({ results: { [third]: [{ project: root, target: third }] }, total: 2, omitted: 1 });
      }
    }
    const edges = await modules();
    expect(Object.keys(edges.results)).toEqual(members);
    expect(edges).toMatchObject({
      projects: [root], total: members.length * (withThird ? 2 : 1), omitted: 0, truncated: false,
    });
    expect(edges.external).toBeUndefined();
    for (const [file, sites] of Object.entries(edges.results)) {
      expect(sites).toHaveLength(withThird ? 2 : 1);
      expect(sites[0]).toMatchObject({ project: root, specifier: './a', target: file });
      for (const project of [edges.projects[0], undefined]) {
        const replay = await modules({ project, files: [file], cap: 1 });
        expect(replay.results).toEqual({ [file]: [sites[0]] });
        expect(replay).toMatchObject({ total: sites.length, omitted: sites.length - 1, truncated: withThird });
        expect(replay.external).toBeUndefined();
      }
    }
    const capped = await modules({ files: [...configured, ...configured], cap: 1 });
    expect(capped.results).toEqual({ 'a.ts': [edges.results['a.ts']![0]] });
    expect(capped).toMatchObject({ total: withThird ? 4 : 2, omitted: withThird ? 3 : 1, truncated: true });
  });

  const owner = 'owner.json';
  const healthy = 'healthy.json';

  function linkedSiblings(ownerFiles: string[]) {
    const fixture = linkedMembers();
    const { write } = fixture;
    write('real/tsconfig.json', { files: [], ...references(owner, healthy) });
    write('real/owner.json', { files: ownerFiles, compilerOptions: { ...aliasOptions, noResolve: true } });
    write('real/healthy.json', { files: configured, compilerOptions: aliasOptions });
    return fixture;
  }

  it('graphs accept an exact import-only spelling only in the selected Program', async () => {
    const { load, cycles, modules, verifyMembers, coupling } = linkedSiblings(configured);
    verifyMembers([configured, allMembers]);
    await load();
    expect(await cycles({ project: healthy, files: [third] })).toMatchObject({
      results: [{ project: healthy, files: [third], incomplete: false }], total: 1,
    });
    expect(await modules({ project: healthy, files: [third] })).toMatchObject({
      results: { [third]: [{ project: healthy, target: third }, { project: healthy, target: third }] }, total: 2,
    });
    expect(await coupling({ project: healthy, files: [third] })).toMatchObject({
      results: [couplingRow(third, 3, 1, 1 / 4, healthy)], total: 1, incomplete: true, incompleteProjects: [owner],
    });
    const edges = await modules();
    expect(edges.projects).toEqual([owner, healthy]);
    for (const project of edges.projects) {
      const files = project === healthy ? allMembers : configured;
      for (const file of files) {
        const sites = edges.results[file]!.filter((site) => 'project' in site && site.project === project);
        expect(sites[0]).toMatchObject({ project, target: file, specifier: './a' });
        const replay = await modules({ project, files: [file] });
        expect(replay.results).toEqual({ [file]: sites });
        expect(replay.total).toBe(sites.length);
      }
    }
    for (const project of [undefined, owner]) {
      await expect(cycles({ project, files: [third] })).rejects.toMatchObject({ code: 'InvalidArgument' });
      await expect(modules({ project, files: [third] })).rejects.toMatchObject({ code: 'InvalidArgument' });
      await expect(coupling({ project, files: [third] })).rejects.toMatchObject({ code: 'InvalidArgument' });
    }
    for (const project of [undefined, owner, healthy]) {
      await expect(cycles({ project, files: [fourth] })).rejects.toMatchObject({ code: 'InvalidArgument' });
      await expect(modules({ project, files: [fourth] })).rejects.toMatchObject({ code: 'InvalidArgument' });
      await expect(coupling({ project, files: [fourth] })).rejects.toMatchObject({ code: 'InvalidArgument' });
    }
  });

  it.each(['SourceUnreadable', 'InvalidTsconfig'])('graphs preserve %s before ambiguous owner fallback', async (code) => {
    const { load, write, cycles, modules, coupling } = linkedSiblings(code === 'SourceUnreadable' ? ['a.ts', 'missing.ts'] : ['a.ts']);
    await load();
    if (code === 'InvalidTsconfig') write('real/owner.json', '{ broken');
    const answer = await cycles({ project: healthy });
    expect(answer).toMatchObject({
      projects: [healthy], failed: [{ project: owner, code }], incomplete: true,
      results: allMembers.map((file) => ({ project: healthy, files: [file], incomplete: false })),
    });
    const { project, files } = answer.results.find((row) => row.files[0] === third)!;
    const partial = await modules({ project });
    expect(await coupling({ project })).toMatchObject({
      projects: [healthy], failed: [{ project: owner, code }], incomplete: true, incompleteProjects: [],
      results: [
        couplingRow('a.ts', 1, 2, 2 / 3, healthy),
        couplingRow('../real/a.ts', 1, 2, 2 / 3, healthy),
        couplingRow(third, 3, 1, 1 / 4, healthy),
      ],
    });
    for (const selected of [files, [fourth], ['a.ts']]) {
      await expect(coupling({ project, files: selected, cap: 1 })).rejects.toMatchObject({
        code, message: expect.stringContaining(owner),
      });
      await expect(cycles({ project, files: selected, cap: 1 })).rejects.toMatchObject({
        code, message: expect.stringContaining(owner),
      });
      await expect(modules({ project: partial.projects[0], files: selected, cap: 1 })).rejects.toMatchObject({
        code, message: expect.stringContaining(owner),
      });
    }
    expect(partial).toMatchObject({
      projects: [healthy], failed: [{ project: owner, code }], incomplete: true,
      results: { [third]: [{ project: healthy, target: third }, { project: healthy, target: third }] },
    });
  });

  it('graphs preserve distinct linked config addresses on replay and failure', async () => {
    const { write, load, cycles, modules, configs, verifyMembers, link, rt, coupling } = linkedRoot();
    link('real', 'third');
    const pick = 'export function pick(x: boolean) { return x ? 1 : 0; }';
    write('real/a.ts', "import './a';\n" + pick + '\nclass Pick {}');
    const projects = ['child.json', '../real/child.json'];
    write('real/tsconfig.json', { files: [], ...references('./child.json', '../real/child.json') });
    write('real/child.json', { files: ['a.ts'] });
    verifyMembers(configured.map((file) => [file]));
    await load();
    const answer = await cycles();
    expect(answer).toEqual({
      projects, results: projects.map((project, i) => ({ project, files: [configured[i]], incomplete: false })),
      total: 2, omitted: 0, truncated: false, incomplete: false, incompleteProjects: [],
    });
    const query = metrics(rt);
    const expected = projects.map((project, i) => ({
      project, source: configured[i], kind: 'FunctionDeclaration', name: 'pick', start: 14, length: pick.length,
      line: 2, character: 1, score: 2, branches: { ...zero, ternary: 1 },
    }));
    expect(await query()).toEqual({
      projects, results: expected, total: 2, omitted: 0, truncated: false, incomplete: false,
    });
    for (const row of expected) {
      const { project, source } = row;
      for (const filter of [
        { files: [source] }, { project, files: [source] }, { files: [source, source] }, { project, files: [third] },
      ]) {
        expect(await query(filter)).toMatchObject({ results: [row], total: 1 });
      }
    }
    await expect(query({ files: [third] })).rejects.toMatchObject({ code: 'InvalidArgument' });
    const classes = cohesion(rt);
    const classRows = projects.map((project, i) => ({ project, source: configured[i], name: 'Pick', ...pairs(0, 0) }));
    expect(await classes()).toMatchObject({ results: classRows, total: 2 });
    for (const row of classRows) {
      expect(await classes({ project: row.project, files: [row.source] })).toMatchObject({ results: [row], total: 1 });
    }
    await expect(classes({ files: [third] })).rejects.toMatchObject({ code: 'InvalidArgument' });
    const topology = await configs();
    const rows = [
      { project: root, references: projects, ownedFiles: 0, status: 'healthy', incomplete: false },
      ...projects.map((project) => ({ project, references: [], ownedFiles: 1, status: 'healthy', incomplete: false })),
    ];
    expect(topology).toEqual({
      projects: [root, ...projects], results: rows, total: 3, omitted: 0, truncated: false, incomplete: false,
    });
    const edges = await modules();
    expect(edges.projects).toEqual(projects);
    expect(edges.external).toBeUndefined();
    for (const row of answer.results) {
      const { project, files } = row;
      expect(await cycles({ project, files, cap: 1 })).toMatchObject({ results: [row], total: 1 });
      const config = topology.results.find((entry) => entry.project === project)!;
      expect(await configs({ project })).toMatchObject({ results: [config], total: 1 });
      expect(await configs({ project, files })).toMatchObject({ results: [config], total: 1 });
      const file = files[0]!;
      expect(await coupling({ project, files })).toMatchObject({ results: [couplingRow(file, 1, 1, 0.5, project)], total: 1 });
      expect(edges.results[file]).toMatchObject([{ project, target: file }]);
      const replay = await modules({ project, files, cap: 1 });
      expect(replay.results).toEqual({ [file]: edges.results[file] });
      expect(replay.total).toBe(1);
    }
    write('real/child.json', '{ broken');
    const broken = await configs();
    const failed = projects.map((project) => ({ project, code: 'InvalidTsconfig' }));
    expect(broken).toMatchObject({
      projects: [root, ...projects], failed, incomplete: true,
      results: [rows[0], ...projects.map((project) => ({ project, ownedFiles: 1, status: 'broken', incomplete: true }))],
    });
    expect(broken.external).toBeUndefined();
    for (const { project, files } of answer.results) {
      expect(await configs({ project, files })).toMatchObject({
        results: [{ project, status: 'broken', ownedFiles: 1 }], total: 1, failed,
      });
      await expect(modules({ project, files })).rejects.toMatchObject({ code: 'InvalidTsconfig' });
      await expect(coupling({ project, files })).rejects.toMatchObject({ code: 'InvalidTsconfig' });
      await expect(query({ project, files })).rejects.toMatchObject({ code: 'InvalidTsconfig' });
    }
  });

  it('graph config aliases preserve distinct installed identities and reject ambiguous physical fallback', async () => {
    const { dir, write, link, load, configs, modules } = solution();
    mkdirSync(join(dir, 'configs'));
    const first = 'configs/tsconfig.json';
    const second = 'alias/tsconfig.json';
    write(first, { files: ['../vite.config.ts'] });
    link('configs', 'alias');
    link('configs', 'third');
    write(root, { files: [], ...references(first) });
    await load();
    expect(await configs({ project: second })).toMatchObject({ results: [{ project: first }] });
    write(root, { files: [], ...references(first, second) });
    await load();
    for (const project of [first, second]) {
      expect(await configs({ project })).toMatchObject({ results: [{ project }], total: 1 });
    }
    for (const query of [configs, modules]) {
      await expect(query({ project: 'third/tsconfig.json' })).rejects.toMatchObject({ code: 'InvalidArgument' });
    }
  });

  it('graph reports the latest root failure when an unhosted sibling repair cannot rebuild', async () => {
    const { write, load, configs, modules } = solution();
    const refs = { files: [], ...references(app, node, extra) };
    write(root, refs);
    write(extra, '{ broken');
    await load();
    write(root, '{ broken');
    write(extra, { files: ['vite.config.ts'] });
    const failure = { project: extra, code: 'InvalidTsconfig', message: expect.stringContaining(root) };
    expect(await configs()).toMatchObject({ incomplete: true, failed: [failure],
      results: [{ references: [app, node, extra] }, {}, {}, { project: extra, ownedFiles: null, status: 'broken' }] });
    expect(await modules()).toMatchObject({ incomplete: true, failed: [failure], total: 1, projects: [app, node] });
    write(root, refs);
    expect(await modules()).toMatchObject({ incomplete: false, projects: [app, node, extra] });
  });

  it('resolves an @/* path alias in a solution-style workspace (two of four real targets use this shape)', () => {
    const dir = work(version, 'solution');
    const ts = resolveTypeScript(dir).ts;
    const app = buildProjects(ts, join(dir, 'tsconfig.json')).find((p) => p.node.path.endsWith('tsconfig.app.json'))!;
    const diags = app.getLanguageService().getSemanticDiagnostics(normalizePath(join(dir, 'src/aliased.ts')));
    expect(diags.map((d: { code: number }) => d.code)).toEqual([]);
  });
});

describe('TypeScript 7.x (the native Go port) is refused', () => {
  it('spawning a workspace whose resolvable typescript is 7.x fails with the supported range named', async () => {
    sup = new Supervisor();
    // The repo root's own devDependency is typescript@7.0.2.
    await expect(sup.spawn('ws_7', resolve('tsconfig.json'))).rejects.toThrowError(/supported range is >=5\.6\.0 <7\.0\.0; found 7\./);
    await expect(sup.request('ws_7', { kind: 'ping' })).rejects.toThrowError(/not loaded/);
  });

  it('the matrix trees contain no stray scratch dirs after a run', () => {
    for (const v of VERSIONS) {
      const leftovers = readdirSync(resolve('test/matrix', `ts-${v}`)).filter((n) => n.startsWith('.tmp-'));
      expect(leftovers).toEqual([]);
    }
  });
});
