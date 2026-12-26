import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { existsSync, mkdirSync, realpathSync, symlinkSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { projectGraphTool } from '../../src/tools/project-graph.js';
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

it('uses the installer version list for matrix coverage', () => {
  expect(VERSIONS).toBe(installerVersions);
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
    return { rt, dir, write, link, load, configs, modules };
  }

  async function solutionGraph(name: string) {
    const { rt, load } = solution();
    const { workspaceId, projects } = await load();
    expect(projects).toHaveLength(2);
    const tool = SPINE_TOOLS.find((entry) => entry.name === name);
    expect(tool, `missing descriptor: ${name}`).toBeDefined();
    return tool!.run(rt, { workspaceId });
  }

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

  it('graph keeps recovered descendants, unique direct links and unknown counts until repair', async () => {
    const { write, load, configs, modules } = solution();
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
    }
    expect(await modules()).toMatchObject({ failed, incomplete: true, total: 1, results: { 'src/aliased.ts': [{ project: app }] } });
    write(extra, { files: [], ...references(node) });
    write(missing, { files: ['src/app.ts'] });
    expect(await configs()).toMatchObject({ incomplete: false, results: [
      { project: root }, { project: app }, { project: extra, ownedFiles: 0 }, { project: node }, { project: missing, ownedFiles: 0 },
    ] });
    expect(await modules()).not.toHaveProperty('failed');
    expect(await modules({ project: extra })).toMatchObject({ total: 0, incomplete: false });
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
    const { dir, write, load, configs, modules } = solution();
    const good = readFileSync(join(dir, app), 'utf8');
    const goodNode = readFileSync(join(dir, node), 'utf8');
    await load();
    if (status === 'missing') rmSync(join(dir, app));
    else write(app, '{ broken');
    const failed = [expect.objectContaining({ project: app, code: 'InvalidTsconfig' })];
    expect(await configs({ project: app })).toMatchObject({ results: [{ status, ownedFiles: 2, incomplete: true }], failed });
    expect(await modules()).toMatchObject({ projects: [node], total: 0, failed, incomplete: true });
    for (const filter of [{ project: app }, { files: ['src/app.ts'] }]) {
      await expect(modules(filter)).rejects.toMatchObject({ code: 'InvalidTsconfig', message: expect.stringContaining(app) });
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
    await expect(modules()).rejects.toMatchObject({ code: 'InvalidTsconfig', message: expect.stringContaining(app) });

    write(app, good);
    write(node, goodNode);
    expect(await configs({ project: app })).toMatchObject({ results: [{ status: 'healthy', ownedFiles: 2 }], incomplete: false });
    expect(await modules()).toMatchObject({ projects: [app, node], total: 1, incomplete: false });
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
    const { write, link, dir, load, modules } = solution();
    link('src', 'alias');
    link('src', 'third');
    write('src/app.ts', "import '../imported';");
    write('imported.ts', "import './importOnly/leaf';");
    mkdirSync(join(dir, 'importOnly'));
    write('importOnly/leaf.ts', 'export {};');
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
    if (layout === 'single') {
      expect(await modules({ files: ['alias/app.ts'] })).toMatchObject({
        total: 1, results: { 'src/app.ts': [{ project: app, target: 'imported.ts' }] },
      });
      const answer = await modules({ files: ['alias/app.ts', 'src/../alias/app.ts', join(dir, 'alias/app.ts')], cap: 1 });
      expect(answer).toMatchObject({ total: 1, omitted: 0, results: { 'src/app.ts': [{ project: app, target: 'imported.ts' }] } });
      expect(answer).not.toHaveProperty('external');
    } else if (layout === 'distinct') {
      await expect(modules({ files: ['third/app.ts'], project: app })).rejects.toMatchObject({ code: 'InvalidArgument' });
    }
  });

  it('graph keeps separate targets for import-only aliases with different parents', async () => {
    const { dir, write, link, load, modules } = solution();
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
    expect(await modules({ files: Object.keys(expected) })).toMatchObject({ total: 2, results: expected });
    await expect(modules({ files: ['third/base.ts'] })).rejects.toMatchObject({ code: 'InvalidArgument' });
  });

  it('graph checks broken physical owner before healthy sibling membership', async () => {
    const { write, link, load, modules } = solution();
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
    expect(await modules({ project: node })).toMatchObject({ total: 2, incomplete: true, failed: [{ project: app }], results: {
      'alias/app.ts': [{ project: node, target: 'dep.ts' }],
    } });
    write(app, good);
    expect(await modules(filter)).toMatchObject({ total: 1, incomplete: false, results: { 'alias/app.ts': [{ project: node }] } });
  });

  it('graph keeps same source and repeated spans distinct across project-specific resolution', async () => {
    const { write, load, configs, modules } = solution();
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
  });

  it.each([false, true])('graph marks unavailable outgoing require adjacency when dep root listed = %s', async (listed) => {
    const { dir, write, load, modules } = solution();
    write(root, { files: listed ? ['root.ts', 'dep.ts'] : ['root.ts'] });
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
  });

  it('graph distinguishes checker-bound ambient declarations from unresolved literals', async () => {
    const { write, load, modules } = solution();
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
    expect(answer.results['root.ts']![0]).not.toHaveProperty('target');
  });

  it('graph classifies syntax, ignores decoys and uses import and require export conditions', async () => {
    const { dir, write, load, modules } = solution();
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
    ];
    write('root.ts', lines.join('\r\n'));
    await load();
    const result = await modules();
    expect(result).toMatchObject({ total: 18, incomplete: false, unresolved: { 'root.ts': [{ line: 15, specifier: './missing' }] },
      nonliteral: { 'root.ts': [{ line: 16, expression: 'path' }, { line: 17, expression: "path + '.ts'" }] } });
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
    ]);
  });

  it('graph preserves external targets and partial failures when a sibling lists an absent source', async () => {
    const { dir, write, link, rt, configs, modules } = solution();
    mkdirSync(join(dir, 'shared'));
    link('shared', 'alias');
    write('src/tsconfig.json', { files: [], ...references('app.json', '../tsconfig.node.json') });
    write('src/app.json', { files: ['app.ts'] });
    write('src/app.ts', "import '../shared/vite.config';");
    write('shared/vite.config.ts', 'export {};');
    write('isolated.ts', 'export {};');
    write(node, { files: ['shared/vite.config.ts', 'isolated.ts', 'missing.ts'] });
    await rt.load(join(dir, 'src/tsconfig.json'));
    const path = normalizePath(join(dir, node));
    const target = normalizePath(join(dir, 'shared/vite.config.ts'));
    expect(await configs()).toMatchObject({ external: [path], results: [{}, {}, { project: path, ownedFiles: 3 }] });
    expect(await modules({ files: ['./app.ts'], project: 'app.json' })).toMatchObject({
      total: 1, incomplete: true, results: { 'app.ts': [{ target, project: 'app.json' }] },
      failed: [{ project: path, code: 'SourceUnreadable' }], external: expect.arrayContaining([path, target]),
    });
    await expect(modules({ project: path })).rejects.toMatchObject({ code: 'SourceUnreadable' });
    await expect(modules({ files: [join(dir, 'isolated.ts')] })).rejects.toMatchObject({ code: 'SourceUnreadable' });
    await expect(modules({ files: [target] })).rejects.toMatchObject({ code: 'SourceUnreadable' });
    await expect(modules({ files: ['../alias/vite.config.ts'], project: 'app.json' })).rejects.toMatchObject({ code: 'SourceUnreadable' });
    expect(await modules()).toMatchObject({ total: 1, incomplete: true, failed: [{ project: path, code: 'SourceUnreadable' }] });
    for (const query of [configs, modules]) {
      await expect(query({ project: 'unknown.json' })).rejects.toMatchObject({ code: 'InvalidArgument' });
      await expect(query({ files: ['missing.ts'] })).rejects.toMatchObject({ code: 'FileNotFound' });
      await expect(query({ files: ['.'] })).rejects.toMatchObject({ code: 'InvalidArgument' });
    }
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
    for (const tool of [projectGraphTool, moduleDependenciesTool]) {
      const schema = z.object(tool.inputSchema);
      for (const bad of [{ cap: 501 }, { files: [] }, { files: [''] }, { project: '' }]) expect(schema.safeParse(bad).success).toBe(false);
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
