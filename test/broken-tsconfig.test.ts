import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { handle, initState, type WorkerRequest, type WorkerState } from '../src/worker/handlers.js';
import { projectsOf } from '../src/worker/context.js';
import type { Diagnostic, EditPreview } from '../src/core/types.js';
import type { ProjectHost } from '../src/compiler/project.js';
import { normalizePath } from '../src/core/paths.js';
import { SourceUnreadableError } from '../src/core/request-errors.js';
import { usageResult } from '../src/tools/shape.js';
import { workspaceLoadTool, workspaceStatusTool } from '../src/tools/workspace.js';
import type { UsageRaw } from '../src/worker/handlers/queries.js';

// Same three-sibling layout as cross-project-refs.test.ts: A owns lib.ts, B imports it, C is unrelated.
let root: string;
let rt: Runtime;
let ws: string;

function layout(): void {
  const opts = '{ "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }';
  for (const d of ['a', 'b', 'c']) mkdirSync(join(root, 'src', d), { recursive: true });
  writeFileSync(
    join(root, 'tsconfig.json'),
    '{ "files": [], "references": [{ "path": "./tsconfig.a.json" }, { "path": "./tsconfig.b.json" }, { "path": "./tsconfig.c.json" }] }',
  );
  for (const d of ['a', 'b', 'c']) writeFileSync(join(root, `tsconfig.${d}.json`), `{ "compilerOptions": ${opts}, "include": ["src/${d}"] }`);
  writeFileSync(join(root, 'src/a/lib.ts'), "export function shared(): string {\n  return 'a';\n}\n");
  writeFileSync(join(root, 'src/b/consumer.ts'), "import { shared } from '../a/lib';\nexport const label = shared();\n");
  writeFileSync(join(root, 'src/c/other.ts'), 'export const other = 1;\n');
}

beforeEach(async () => {
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-broken-'));
  layout();
  rt = new Runtime(createApplyIo);
  ws = (await rt.load(join(root, 'tsconfig.json'))).workspaceId;
});
afterEach(() => {
  rt.dispose();
  rmSync(root, { recursive: true, force: true });
});

const libPos = () => readFileSync(join(root, 'src/a/lib.ts'), 'utf8').indexOf('shared');

describe('a tsconfig that stops parsing after load', () => {
  it('a fan-out request still answers from the healthy projects and reports the broken one in `failed`', async () => {
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    const r = (await rt.query<{ items: { file: string }[]; failed?: { project: string; code: string; message: string }[] }>(
      'findReferences',
      { workspaceId: ws, file: join(root, 'src/a/lib.ts'), position: libPos() },
    )).result;
    expect(r.items.length).toBeGreaterThanOrEqual(2); // declaration in A + the import/use in B
    expect(r.failed).toHaveLength(1);
    expect(r.failed![0]!.code).toBe('InvalidTsconfig');
    expect(r.failed![0]!.project).toMatch(/tsconfig\.c\.json$/);
    expect(r.failed![0]!.message).toMatch(/Invalid tsconfig .*tsconfig\.c\.json/);
  });

  it('a request owned by the broken project fails with an attributed error naming the path', async () => {
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    // a project-wide request refreshes and detects the breakage...
    await rt.query('findReferences', { workspaceId: ws, file: join(root, 'src/a/lib.ts'), position: libPos() });
    // ...after which the broken project's own files are refused with the attributed error
    await expect(rt.query('documentSymbols', { workspaceId: ws, file: join(root, 'src/c/other.ts') })).rejects.toThrowError(
      /Invalid tsconfig .*tsconfig\.c\.json/,
    );
  });

  it('repairing the file clears the failure', async () => {
    const good = readFileSync(join(root, 'tsconfig.c.json'), 'utf8');
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    await rt.query('findReferences', { workspaceId: ws, file: join(root, 'src/a/lib.ts'), position: libPos() });
    writeFileSync(join(root, 'tsconfig.c.json'), good);
    const r = (await rt.query<{ failed?: unknown[] }>('findReferences', {
      workspaceId: ws,
      file: join(root, 'src/a/lib.ts'),
      position: libPos(),
    })).result;
    expect(r.failed).toBeUndefined();
  });

  it('workspace_status refreshes: fileCount reflects a new file and a broken project is listed in `failed`', async () => {
    writeFileSync(join(root, 'src/a/extra.ts'), 'export const extra = 1;\n');
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    const s = await rt.status(ws);
    const a = s.projects!.find((p) => p.path.endsWith('tsconfig.a.json'))!;
    expect(a.fileCount).toBe(2);
    expect(s.failed).toHaveLength(1);
    expect(s.failed![0]!.project).toMatch(/tsconfig\.c\.json$/);
  });

  it('the "after" diagnostics batch checks healthy files and lists a broken-owner file as unchecked, without throwing', async () => {
    writeFileSync(join(root, 'src/a/lib.ts'), "export function shared(): string {\n  return 1;\n}\n"); // a real error in a healthy project
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    await rt.status(ws); // a refresh detects and remembers the breakage
    const aFile = join(root, 'src/a/lib.ts').replace(/\\/g, '/');
    const cFile = join(root, 'src/c/other.ts').replace(/\\/g, '/');
    const r = (await rt.query<{ diagnostics: { file: string; code: number }[]; unchecked: string[] }>('diagnostics', {
      workspaceId: ws,
      fileNames: [cFile, aFile],
    })).result;
    expect(r.diagnostics.map((d) => d.code)).toEqual([2322]);
    expect(r.unchecked).toEqual([cFile]);
  });

  it('project_diagnostics: a file owned by the broken project is unchecked, healthy files still answer, the project is in `failed`', async () => {
    writeFileSync(join(root, 'src/a/lib.ts'), "export function shared(): string {\n  return 1;\n}\n");
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    const r = await rt.query<{
      total: number;
      unchecked?: string[];
      failed?: { project: string; code: string }[];
    }>('projectDiagnostics', { workspaceId: ws, files: ['src/a/lib.ts', 'src/c/other.ts'] });
    expect(r.result.total).toBe(1);
    expect(r.result.unchecked).toHaveLength(1);
    expect(r.result.unchecked![0]).toMatch(/src\/c\/other\.ts$/);
    expect(r.result.failed).toHaveLength(1);
    expect(r.result.failed![0]!.code).toBe('InvalidTsconfig');
  });

  it('workspace_diagnostics fans out over every project: healthy ones answer, the broken one is in `failed`', async () => {
    writeFileSync(join(root, 'src/a/lib.ts'), "export function shared(): string {\n  return 1;\n}\n");
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    const r = await rt.query<{ summary: { total: number }; projects: number; failed?: { project: string }[] }>(
      'workspaceDiagnostics',
      { workspaceId: ws },
    );
    expect(r.result.summary.total).toBe(1);
    expect(r.result.projects).toBe(2);
    expect(r.result.failed).toHaveLength(1);
    expect(r.result.failed![0]!.project).toMatch(/tsconfig\.c\.json$/);
  });

  it('a workspace whose ROOT config is broken at load fails with the attributed error', async () => {
    const bad = mkdtempSync(join(resolve('test/fixtures'), '.tmp-broken-root-'));
    try {
      writeFileSync(join(bad, 'tsconfig.json'), '{ nope');
      await expect(rt.load(join(bad, 'tsconfig.json'))).rejects.toThrowError(/Invalid tsconfig .*tsconfig\.json/);
    } finally {
      rmSync(bad, { recursive: true, force: true });
    }
  });

  it('a repeat workspace_load WHILE a sibling is broken keeps healthy files answerable and reports the broken one', async () => {
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    const loaded = await rt.load(join(root, 'tsconfig.json')); // same path: reload + rebuild from disk
    expect(loaded.failed?.map((f) => f.project)).toEqual([expect.stringMatching(/tsconfig\.c\.json$/)]);
    const r = (await rt.query<{ symbols: unknown[] }>('documentSymbols', { workspaceId: ws, file: join(root, 'src/a/lib.ts') })).result;
    expect(r.symbols).toHaveLength(1);
    const refs = (await rt.query<{ items: unknown[]; failed?: unknown[] }>('findReferences', {
      workspaceId: ws,
      file: join(root, 'src/a/lib.ts'),
      position: libPos(),
    })).result;
    expect(refs.items.length).toBeGreaterThanOrEqual(2);
    expect(refs.failed).toHaveLength(1);
  });

  it('a repeat workspace_load after repairing the config clears the remembered breakage', async () => {
    const good = readFileSync(join(root, 'tsconfig.c.json'), 'utf8');
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    await rt.status(ws); // a refresh detects and remembers the breakage
    writeFileSync(join(root, 'tsconfig.c.json'), good);
    await rt.load(join(root, 'tsconfig.json')); // same path: the worker reloads its project table
    const r = (await rt.query<{ symbols: unknown[] }>('documentSymbols', { workspaceId: ws, file: join(root, 'src/c/other.ts') })).result;
    expect(r.symbols).toHaveLength(1);
  });
});

// The partial-results promise must also hold when the breakage exists BEFORE the first build: the
// broken sibling has no last-good node, so it is skipped and reported, never fatal to the others.
describe('a sibling tsconfig that is broken when the workspace is first loaded', () => {
  let fresh: Runtime;
  let id: string;
  const load = async () => {
    fresh = new Runtime(createApplyIo);
    return fresh.load(join(root, 'tsconfig.json'));
  };
  afterEach(() => fresh?.dispose());

  it('workspace_load and refreshed workspace_status shorten only contained failure paths', async () => {
    const dir = join(root, 'src');
    const path = join(dir, 'tsconfig.json');
    const references = ['./a', './b', '../missing/tsconfig.json'].map(path => ({ path }));
    writeFileSync(path, JSON.stringify({ files: [], references }));
    writeFileSync(join(dir, 'a/tsconfig.json'), '{}');
    writeFileSync(join(dir, 'b/tsconfig.json'), '{ broken');
    const loaded = await workspaceLoadTool.run(rt, { path });
    writeFileSync(join(dir, 'a/extra.ts'), 'export const extra = 1;');
    const status = await workspaceStatusTool.run(rt, { workspaceId: loaded.workspaceId });
    expect(status.projects).toMatchObject([{ path: normalizePath(join(dir, 'a/tsconfig.json')), fileCount: 2 }]);
    for (const result of [loaded, status]) {
      expect(result.failed).toMatchObject([
        { project: 'b/tsconfig.json', code: 'InvalidTsconfig', message: expect.stringContaining('Invalid tsconfig') },
        { project: normalizePath(join(root, 'missing/tsconfig.json')), code: 'InvalidTsconfig' },
      ]);
    }
  });

  it('workspace_load answers, lists the broken project in `failed`, and the healthy projects answer', async () => {
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    const loaded = await load();
    id = loaded.workspaceId;
    expect(loaded.projects.map((p) => p.path)).toEqual([expect.stringMatching(/tsconfig\.a\.json$/), expect.stringMatching(/tsconfig\.b\.json$/)]);
    expect(loaded.failed).toHaveLength(1);
    expect(loaded.failed![0]).toMatchObject({ code: 'InvalidTsconfig', project: expect.stringMatching(/tsconfig\.c\.json$/) });
    const refs = (await fresh.query<{ items: unknown[]; failed?: { project: string }[] }>('findReferences', {
      workspaceId: id,
      file: join(root, 'src/a/lib.ts'),
      position: libPos(),
    })).result;
    expect(refs.items.length).toBeGreaterThanOrEqual(2);
    expect(refs.failed).toHaveLength(1);
  });

  it('a stale `references` entry (a tsconfig that does not exist) is reported, not fatal', async () => {
    rmSync(join(root, 'tsconfig.c.json'));
    const loaded = await load();
    expect(loaded.failed?.map((f) => f.project)).toEqual([expect.stringMatching(/tsconfig\.c\.json$/)]);
    expect(loaded.projects).toHaveLength(2);
  });

  it.each(['"./tsconfig.a.json"', '{}', '[null]', '[{}]', '[{"path":5}]'])(
    'a sibling whose `references` is %s is reported as InvalidTsconfig, not fatal',
    async (references) => {
      writeFileSync(join(root, 'tsconfig.c.json'), `{ "include": ["src/c"], "references": ${references} }`);
      const loaded = await load();
      expect(loaded.failed).toHaveLength(1);
      expect(loaded.failed![0]).toMatchObject({ code: 'InvalidTsconfig', project: expect.stringMatching(/tsconfig\.c\.json$/) });
      expect(loaded.failed![0]!.message).toMatch(/Invalid tsconfig .*tsconfig\.c\.json: "references" must be/);
      expect(loaded.projects).toHaveLength(2);
    },
  );

  it('repairing the sibling brings it back on the next project-wide request', async () => {
    const good = readFileSync(join(root, 'tsconfig.c.json'), 'utf8');
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    id = (await load()).workspaceId;
    writeFileSync(join(root, 'tsconfig.c.json'), good);
    const s = await workspaceStatusTool.run(fresh, { workspaceId: id });
    expect(s).not.toHaveProperty('failed');
    expect(s.failed).toBeUndefined();
    expect(s.projects).toHaveLength(3);
    const r = (await fresh.query<{ symbols: unknown[] }>('documentSymbols', { workspaceId: id, file: join(root, 'src/c/other.ts') })).result;
    expect(r.symbols).toHaveLength(1);
  });

  it('repairing it rebuilds the graph WITHOUT dropping a sibling broken since load: that one keeps its last-good node', async () => {
    const good = readFileSync(join(root, 'tsconfig.c.json'), 'utf8');
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    id = (await load()).workspaceId;
    writeFileSync(join(root, 'tsconfig.b.json'), '{ this is not json'); // B breaks mid-session...
    const before = await fresh.status(id);
    expect(before.projects?.map((p) => p.path)).toContainEqual(expect.stringMatching(/tsconfig\.b\.json$/)); // ...and keeps its last-good host
    writeFileSync(join(root, 'tsconfig.c.json'), good); // repairing C rebuilds the graph from disk
    const s = await fresh.status(id);
    expect(s.failed?.map((f) => f.project)).toEqual([expect.stringMatching(/tsconfig\.b\.json$/)]);
    expect(s.projects).toHaveLength(3);
    expect(s.projects!.map((p) => p.path)).toContainEqual(expect.stringMatching(/tsconfig\.b\.json$/));
    const err = await fresh
      .query('documentSymbols', { workspaceId: id, file: join(root, 'src/b/consumer.ts') })
      .then(() => undefined, (e: unknown) => e as { code?: string; message: string });
    expect(err?.code).toBe('InvalidTsconfig');
    expect(err?.message).toMatch(/Invalid tsconfig .*tsconfig\.b\.json/);
    const d = (await fresh.query<{ unchecked?: string[] }>('projectDiagnostics', { workspaceId: id })).result;
    expect(d.unchecked).toContainEqual(expect.stringMatching(/src\/b\/consumer\.ts$/));
  });

  it('a repair that introduces a reference cycle keeps fan-outs answering and names the cycle in `failed`, on every refresh', async () => {
    const good = readFileSync(join(root, 'tsconfig.c.json'), 'utf8');
    const goodA = readFileSync(join(root, 'tsconfig.a.json'), 'utf8');
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    id = (await load()).workspaceId;
    // A now references C, and C is "repaired" to reference A: the rebuild from disk is cyclic.
    const withRef = (text: string, ref: string) => text.replace(/\}\s*$/, `, "references": [{ "path": "${ref}" }] }`);
    writeFileSync(join(root, 'tsconfig.a.json'), withRef(goodA, './tsconfig.c.json'));
    writeFileSync(join(root, 'tsconfig.c.json'), withRef(good, './tsconfig.a.json'));
    const cycleFailure = [
      expect.objectContaining({
        project: expect.stringMatching(/tsconfig\.c\.json$/),
        message: expect.stringMatching(/tsconfig reference cycle: .*tsconfig\.(a|c)\.json -> .*tsconfig\.(a|c)\.json/),
      }),
    ];
    const refs = (await fresh.query<{ items: unknown[]; failed?: { project: string; message: string }[] }>('findReferences', {
      workspaceId: id,
      file: join(root, 'src/a/lib.ts'),
      position: libPos(),
    })).result;
    expect(refs.items.length).toBeGreaterThanOrEqual(2); // answered from the restored table
    expect(refs.failed).toEqual(cycleFailure);
    for (let i = 0; i < 2; i++) {
      // a later refresh re-attempts the rebuild and still reports the cycle, not a thrown error
      const s = await fresh.status(id);
      expect(s.projects).toHaveLength(2);
      expect(s.failed).toEqual(cycleFailure);
    }
    writeFileSync(join(root, 'tsconfig.a.json'), goodA); // breaking the cycle lets C join
    const s = await fresh.status(id);
    expect(s.failed).toBeUndefined();
    expect(s.projects).toHaveLength(3);
  });

  it('a position request on a file of the broken-at-load project is NoOwner naming the broken tsconfig', async () => {
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    id = (await load()).workspaceId;
    const err = await fresh
      .query('documentSymbols', { workspaceId: id, file: join(root, 'src/c/other.ts') })
      .then(() => undefined, (e: unknown) => e as { code?: string; message: string });
    expect(err?.code).toBe('NoOwner');
    expect(err?.message).toMatch(/Registered: .*tsconfig\.a\.json/);
    expect(err?.message).toMatch(/not loaded because their tsconfig does not parse: .*tsconfig\.c\.json/);
  });

  it('when EVERY referenced project is broken the load fails with the attributed error, not "zero projects"', async () => {
    for (const d of ['a', 'b', 'c']) writeFileSync(join(root, `tsconfig.${d}.json`), '{ this is not json');
    await expect(load()).rejects.toThrowError(/Invalid tsconfig .*tsconfig\.a\.json/);
  });
});

// root -> z (healthy leaf) + mid (solution-style, broken at load) -> x (by directory) + y (by file).
// The projects reachable only through the broken intermediate must load or be reported, never vanish.
describe('an intermediate (solution-style) tsconfig that is broken when the workspace is first loaded', () => {
  let dir: string;
  let fresh: Runtime;
  const leaf = (name: string, ref?: string) => {
    mkdirSync(join(dir, name), { recursive: true });
    const refs = ref ? `, "references": [{ "path": "${ref}" }]` : '';
    writeFileSync(join(dir, name, 'tsconfig.json'), `{ "compilerOptions": { "noEmit": true }, "include": ["*.ts"]${refs} }`);
    writeFileSync(join(dir, name, `${name}.ts`), `export const ${name} = 1;\n`);
  };
  const load = async () => {
    fresh = new Runtime(createApplyIo);
    return fresh.load(join(dir, 'tsconfig.json'));
  };
  const projectPaths = (ps: { path: string }[]) => ps.map((p) => p.path.replace(/\\/g, '/')).sort();

  beforeEach(() => {
    dir = mkdtempSync(join(resolve('test/fixtures'), '.tmp-broken-mid-'));
    writeFileSync(join(dir, 'tsconfig.json'), '{ "files": [], "references": [{ "path": "./z" }, { "path": "./tsconfig.mid.json" }] }');
    for (const n of ['x', 'y', 'z']) leaf(n);
  });
  afterEach(() => {
    fresh?.dispose();
    rmSync(dir, { recursive: true, force: true });
  });

  it('a syntax error that still names its references: every project below it loads, and it alone is in `failed`', async () => {
    // Missing comma: invalid, yet TypeScript's reader still recovers `references` (directory + file forms).
    writeFileSync(join(dir, 'tsconfig.mid.json'), '{ "files": [] "references": [{ "path": "./x" }, { "path": "./y/tsconfig.json" }] }');
    const loaded = await load();
    expect(projectPaths(loaded.projects)).toEqual([
      expect.stringMatching(/\/x\/tsconfig\.json$/),
      expect.stringMatching(/\/y\/tsconfig\.json$/),
      expect.stringMatching(/\/z\/tsconfig\.json$/),
    ]);
    expect(loaded.failed?.map((f) => f.project)).toEqual([expect.stringMatching(/tsconfig\.mid\.json$/)]);
    expect(loaded.failed![0]!.message).not.toMatch(/not loaded/);
    const r = (await fresh.query<{ symbols: unknown[] }>('documentSymbols', { workspaceId: loaded.workspaceId, file: join(dir, 'x/x.ts') }))
      .result;
    expect(r.symbols).toHaveLength(1);
  });

  it('a config too broken to name any reference is in `failed` with the stated reason, which survives a refresh', async () => {
    writeFileSync(join(dir, 'tsconfig.mid.json'), '{ this is not json');
    const loaded = await load();
    expect(projectPaths(loaded.projects)).toEqual([expect.stringMatching(/\/z\/tsconfig\.json$/)]);
    expect(loaded.failed?.map((f) => f.project)).toEqual([expect.stringMatching(/tsconfig\.mid\.json$/)]);
    expect(loaded.failed![0]!.message).toMatch(/any projects it references are not loaded until it parses/);
    const s = await fresh.status(loaded.workspaceId);
    expect(s.failed?.map((f) => f.message)).toEqual([expect.stringMatching(/not loaded until it parses/)]);
  });

  it('a reference cycle through the broken intermediate still fails the load as a cycle', async () => {
    writeFileSync(join(dir, 'tsconfig.mid.json'), '{ "files": [] "references": [{ "path": "./x" }] }');
    leaf('x', '../tsconfig.mid.json');
    await expect(load()).rejects.toThrowError(/tsconfig reference cycle: .*tsconfig\.mid\.json/);
  });
});

// Real compiler hosts exercise each independent fanout body and its late materialization phase.
// More than three cases are needed: these six bodies do not share their result projections.
describe('compiler fanout contribution atomicity', () => {
  let state: WorkerState;
  let a: ProjectHost;
  let b: ProjectHost;
  const file = (s: string) => normalizePath(join(root, s));
  const request = (kind: string, text = 'shared', extra: Record<string, unknown> = {}): WorkerRequest => ({
    kind, file: file('src/a/lib.ts'), position: readFileSync(file('src/a/lib.ts'), 'utf8').indexOf(text), ...extra,
  });
  type Answer = UsageRaw & {
    subs: UsageRaw; supers: unknown[]; callers: UsageRaw; callees: UsageRaw;
    summary: { total: number; byCode: { code: number; count: number }[] };
    unchecked?: string[] | number; filesChecked: number; filesWithDiagnostics: number;
    topFiles: { file: string; count: number }[]; fetchLimited?: boolean;
  };
  const query = (req: WorkerRequest) => handle(state, req) as Promise<Answer>;
  const fault = () => new Error('Debug Failure. compiler fanout');
  const failed = (p: ProjectHost, e: Error, code = 'TsInternal') => [{ project: p.node.path, code, message: e.message }];
  beforeEach(() => {
    writeFileSync(file('tsconfig.json'), JSON.stringify({ files: [], references: [{ path: './tsconfig.a.json' }, { path: './tsconfig.b.json' }] }));
    writeFileSync(file('src/a/lib.ts'), [
      'export function leaf() {}', 'export function shared() { leaf(); }',
      'export function aCaller() { shared(); }', 'export class Root {}', 'export class AChild extends Root {}',
      'export interface Shape { value: number }', 'export const shape: Shape = { value: 1 };',
      'export type Alias = Shape;', "export const aError: number = 'a';", '',
    ].join('\n'));
    writeFileSync(file('src/b/consumer.ts'), [
      "import { shared, Root, Shape } from '../a/lib';", 'export function bCaller() { shared(); }',
      'export class BChild extends Root {}', 'export class BShape implements Shape { value = 1; }',
      "export const bError: number = 'b';", '',
    ].join('\n'));
    writeFileSync(file('src/b/second.ts'), [
      "import { shared, Root, Shape } from '../a/lib';", 'export function secondCaller() { shared(); }',
      'export class SecondChild extends Root {}', 'export const secondShape: Shape = { value: 2 };',
      "export const secondError: number = 'c';", '',
    ].join('\n'));
    state = initState(file('tsconfig.json'), 'ws_compiler_fanout');
    [a, b] = projectsOf(state) as [ProjectHost, ProjectHost];
    a.getProgram(); b.getProgram();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    for (const p of state.projects ?? []) p.evict();
  });

  it('deduplicates a large rename batch without losing the last distinct location', async () => {
    const fileName = file('src/a/lib.ts');
    const source = readFileSync(fileName, 'utf8');
    const first = { start: source.indexOf('shared'), length: 'shared'.length };
    const last = { ...first, start: source.lastIndexOf('shared') };
    // Avoid 150,000 identical filesystem calls on the immutable fixture.
    const native = realpathSync.native;
    const resolved = native(fileName);
    vi.spyOn(realpathSync, 'native').mockImplementation((path, options) =>
      path === fileName && options === undefined ? resolved : native(path, options));
    const locations = Array.from({ length: 149_999 }, () => ({ fileName, textSpan: first }));
    locations.push({ fileName, textSpan: last });
    const find = vi.spyOn(a.getLanguageService(), 'findRenameLocations').mockReturnValue(locations);
    vi.spyOn(b.getLanguageService(), 'findRenameLocations').mockReturnValue([]);

    const preview = await handle(state, request('renamePreview', 'shared', { previewSequence: 1, newName: 'renamed' })) as EditPreview;
    expect(find).toHaveBeenCalled();
    expect(preview.fileChanges).toEqual([{
      fileName, textChanges: [{ span: first, newText: 'renamed' }, { span: last, newText: 'renamed' }],
    }]);
  });

  it('keeps every diagnostic from a large owner batch before checking the next file', async () => {
    const lib = file('src/a/lib.ts');
    const consumer = file('src/b/consumer.ts');
    const ls = a.getLanguageService();
    const diagnostic = ls.getSemanticDiagnostics(lib).find(d => d.code === 2322)!;
    const batch = Array<typeof diagnostic>(150_000).fill(diagnostic);
    batch[batch.length - 1] = { ...diagnostic, code: 2304 };
    vi.spyOn(ls, 'getSemanticDiagnostics').mockReturnValue(batch);

    const { diagnostics, unchecked } = await handle(state, {
      kind: 'diagnostics', fileNames: [lib, consumer],
    }) as { diagnostics: Diagnostic[]; unchecked: string[] };
    expect(unchecked).toEqual([]);
    expect(diagnostics).toHaveLength(batch.length + 1);
    expect(diagnostics.slice(0, -2).every(d => d.file === lib && d.code === 2322)).toBe(true);
    expect(diagnostics.slice(-2)).toMatchObject([{ file: lib, code: 2304 }, { file: consumer, code: 2322 }]);
  });

  it('compiler fanout membership failure preserves a real sibling answer and is request-local', async () => {
    const e = fault();
    const ask = vi.spyOn(b.getLanguageService(), 'getReferencesAtPosition');
    const broken = vi.spyOn(b, 'getProgram').mockImplementation(() => { throw e; });
    const result = await query(request('findReferences', 'shared', { cap: 1 }));
    expect(result).toMatchObject({ projects: [a.node.path], total: 2, omitted: 1, truncated: true, failed: failed(b, e) });
    expect(ask).not.toHaveBeenCalled();
    expect(usageResult(result, root).failed).toEqual([{ ...failed(b, e)[0], project: 'tsconfig.b.json' }]);
    broken.mockRestore();
    expect(await query(request('findReferences'))).toMatchObject({ projects: [a.node.path, b.node.path] });
    expect((await query(request('findReferences'))).failed).toBeUndefined();
  });

  it.each([
    ['findReferences', 'shared', undefined, 'extraction'], ['findReferences', 'Shape', 'type-positions', 'extraction'],
    ['findImplementations', 'Root', undefined, 'extraction'],
    ['findReferences', 'shared', undefined, 'late'], ['findReferences', 'Shape', 'type-positions', 'late'],
    ['findImplementations', 'Root', undefined, 'late'],
  ] as const)('compiler fanout %s %s only=%s phase=%s discards the failed contribution', async (kind, text, only, phase) => {
    const ls = b.getLanguageService();
    const method = kind === 'findReferences' ? 'getReferencesAtPosition' : 'getImplementationAtPosition';
    const e = fault();
    const broken = vi.spyOn(ls, method).mockImplementation(() => { throw e; });
    const expectedTotal = text === 'shared' ? 2 : text === 'Shape' ? 2 : 1;
    const req = request(kind, text, { cap: 1, ...(only ? { only } : {}) });
    if (phase === 'extraction') {
      expect(await query(req)).toMatchObject({ projects: [a.node.path], total: expectedTotal, omitted: expectedTotal - 1, failed: failed(b, e) });
      return;
    }
    broken.mockRestore();
    const real = b.sourcePositions.bind(b);
    let rendered = 0;
    const late = vi.spyOn(b, 'sourcePositions').mockImplementation(f => {
      if (++rendered === 2) throw e;
      return real(f);
    });
    const result = await query(req);
    expect(rendered).toBe(2);
    expect(result).toMatchObject({ projects: [a.node.path], total: expectedTotal, omitted: expectedTotal - 1, failed: failed(b, e) });
    expect(result.items.every(h => h.file.includes('/src/a/'))).toBe(true);
    late.mockRestore();
  });

  it.each([['Root', 'extraction'], ['Root', 'late'], ['Alias', 'extraction']])('compiler fanout hierarchy %s %s rolls back the contribution', async (text, phase) => {
    const e = fault();
    const checker = b.getProgram().getTypeChecker();
    const extraction = vi.spyOn(checker, 'getTypeAtLocation').mockImplementation(() => { throw e; });
    if (text === 'Root' && phase === 'extraction') {
      const result = await query(request('typeHierarchy', text));
      expect(result).toMatchObject({ projects: [a.node.path], failed: failed(b, e), subs: { total: 1 } });
      return;
    }
    extraction.mockRestore();
    const real = a.sourcePositions.bind(a);
    let rendered = 0;
    // Owner preparation is strict; fail only after it and the first subtype are rendered.
    const late = vi.spyOn(a, 'sourcePositions').mockImplementation(f => {
      if (++rendered === 3) throw e;
      return real(f);
    });
    if (text === 'Root') {
      // A needs two descendants to fail after reserving the duplicate AChild identity.
      writeFileSync(file('src/a/extra.ts'), "import { Root } from './lib'; export class ExtraChild extends Root {}\n");
      const result = await query(request('typeHierarchy', text));
      expect(result).toMatchObject({ projects: [b.node.path], failed: failed(a, e), subs: { total: 3 } });
      expect(result.subs.items.map(h => h.text)).toContain('AChild');
    } else {
      late.mockRestore();
      const ls = b.getLanguageService();
      const broken = vi.spyOn(ls, 'getImplementationAtPosition').mockImplementation(() => { throw e; });
      expect(await query(request('typeHierarchy', text))).toMatchObject({ projects: [a.node.path], failed: failed(b, e) });
      broken.mockRestore();
    }
    late.mockRestore();
  });

  it.each(['callers', 'both'] as const)('compiler fanout incoming %s removes a partially rendered caller batch', async direction => {
    const e = fault(); const real = b.sourcePositions.bind(b); let count = 0;
    vi.spyOn(b, 'sourcePositions').mockImplementation(f => { if (++count === 2) throw e; return real(f); });
    const result = await query(request('callersCallees', 'shared', { direction }));
    expect(count).toBe(2);
    expect(result).toMatchObject({ projects: [a.node.path], callers: { total: 1 }, failed: failed(b, e) });
    expect(result.callers.items.map(h => h.text)).toEqual(['aCaller']);
    if (direction === 'both') expect(result.callees.items.map(h => h.text)).toEqual(['leaf']);
  });

  it.each(['extraction', 'late-mapped', 'late-unknown'])('compiler fanout symbols %s refills ranked duplicates and discards fetch flags', async phase => {
    const e = phase === 'late-mapped' ? new SourceUnreadableError(file('src/b/second.ts')) : phase === 'late-unknown' ? new Error('render failed') : fault();
    const code = phase === 'late-mapped' ? 'SourceUnreadable' : phase === 'late-unknown' ? 'Unknown' : 'TsInternal';
    const ls = a.getLanguageService();
    const real = ls.getNavigateToItems('shared', 1000)!.find(i => i.name === 'shared')!;
    const refill = ls.getNavigateToItems('aCaller', 1000)!.find(i => i.name === 'aCaller')!;
    const other = b.getLanguageService().getNavigateToItems('bCaller', 1000)!.find(i => i.name === 'bCaller')!;
    vi.spyOn(ls, 'getNavigateToItems').mockReturnValue([{ ...real, matchKind: 'prefix' }, { ...refill, matchKind: 'prefix' }]);
    vi.spyOn(b.getLanguageService(), 'getNavigateToItems').mockImplementation(() => {
      if (phase === 'extraction') throw e;
      return [real, other, ...Array.from({ length: 998 }, () => other)];
    });
    const original = b.sourcePositions.bind(b);
    const positions = vi.spyOn(b, 'sourcePositions');
    if (phase !== 'extraction') positions.mockImplementationOnce(original).mockImplementation(() => { throw e; });
    const result = await query({ kind: 'symbolSearch', query: 'shared', cap: 2 });
    expect(result).toMatchObject({ total: 2, omitted: 0, truncated: false, failed: failed(b, e, code), items: [{ name: 'shared' }, { name: 'aCaller' }] });
    expect(result.fetchLimited).toBeUndefined();
    if (phase !== 'extraction') expect(positions).toHaveBeenCalledTimes(2);
  });

  it.each(['default', 'files', 'workspace', 'workspace-shared'] as const)('compiler fanout diagnostics %s rolls back all files after the first yield', async mode => {
    if (mode === 'workspace-shared') {
      const config = JSON.parse(readFileSync(file('tsconfig.b.json'), 'utf8')) as Record<string, unknown>;
      writeFileSync(file('tsconfig.b.json'), JSON.stringify({ ...config, include: [], files: ['src/a/lib.ts', 'src/b/consumer.ts', 'src/b/second.ts'] }));
    }
    const e = fault(); const ls = b.getLanguageService(); const real = ls.getSemanticDiagnostics.bind(ls);
    let calls = 0;
    vi.spyOn(ls, 'getSemanticDiagnostics').mockImplementation(f => { calls++; if (f.endsWith('second.ts')) throw e; return real(f); });
    const req = mode.startsWith('workspace') ? { kind: 'workspaceDiagnostics' } : { kind: 'projectDiagnostics', ...(mode === 'files' ? { files: [file('src/b/consumer.ts'), file('src/b/second.ts'), file('src/a/lib.ts')], project: 'ignored' } : {}) };
    const result = await query(req);
    expect(calls).toBe(mode === 'workspace-shared' ? 3 : 2);
    expect(result).toMatchObject({ summary: { total: 1, byCode: [{ code: 2322, count: 1 }] }, failed: failed(b, e) });
    if (mode.startsWith('workspace')) {
      expect(result).toMatchObject({ filesChecked: 1, filesWithDiagnostics: 1, projects: 1, unchecked: 2, topFiles: [{ file: file('src/a/lib.ts'), count: 1 }] });
    } else {
      expect(result).toMatchObject({ total: 1, items: [{ file: file('src/a/lib.ts'), code: 2322 }] });
      expect(result.unchecked).toEqual([file('src/b/consumer.ts'), file('src/b/second.ts')]);
    }
  });

  it('compiler fanout diagnostics keeps request attribution and live resynchronization across yields', async () => {
    writeFileSync(file('tsconfig.json'), JSON.stringify({ files: [], references: ['a', 'b', 'c'].map(d => ({ path: './tsconfig.' + d + '.json' })) }));
    for (const p of state.projects ?? []) p.evict();
    state = initState(file('tsconfig.json'), 'ws_overlap'); [a, b] = projectsOf(state) as [ProjectHost, ProjectHost];
    const e = fault(); const ls = b.getLanguageService(); const real = ls.getSemanticDiagnostics.bind(ls);
    const visited: string[] = [];
    vi.spyOn(ls, 'getSemanticDiagnostics').mockImplementation(f => {
      visited.push(f); const diagnostics = real(f);
      if (f.endsWith('second.ts')) { expect(diagnostics).toHaveLength(0); throw e; }
      return diagnostics;
    });
    const pending = query({ kind: 'projectDiagnostics', files: [file('src/b/consumer.ts'), file('src/b/second.ts'), file('src/a/lib.ts')] });
    expect(visited).toEqual([file('src/b/consumer.ts')]);
    writeFileSync(file('tsconfig.c.json'), '{ invalid');
    await handle(state, { kind: 'projects' });
    writeFileSync(file('src/b/second.ts'), readFileSync(file('src/b/second.ts'), 'utf8').replace("'c'", '3'));
    await handle(state, { kind: 'invalidate', fileNames: [file('src/b/second.ts')] });
    expect(await pending).toMatchObject({ total: 1, failed: failed(b, e), unchecked: [file('src/b/consumer.ts'), file('src/b/second.ts')] });
    vi.restoreAllMocks();
    expect((await query({ kind: 'workspaceDiagnostics' })).failed).toMatchObject([{ project: file('tsconfig.c.json'), code: 'InvalidTsconfig' }]);
  });

  it('compiler fanout distinguishes a healthy zero from a clean membership miss and preserves first original errors', async () => {
    const e = fault(); const own = vi.spyOn(a.getLanguageService(), 'getReferencesAtPosition').mockImplementation(() => { throw e; });
    const second = vi.spyOn(b.getLanguageService(), 'getReferencesAtPosition').mockReturnValue([]);
    expect(await query(request('findReferences'))).toMatchObject({ total: 0, projects: [b.node.path], failed: failed(a, e) });
    second.mockImplementation(() => { throw new Error('second'); });
    await expect(query(request('findReferences'))).rejects.toBe(e);
    second.mockRestore(); own.mockRestore();
    // B is healthy but contains no unrelated A-only file, so it cannot conceal A's failure.
    writeFileSync(file('src/a/alone.ts'), 'export const alone = 1;\n');
    const member = vi.spyOn(a.getLanguageService(), 'getReferencesAtPosition').mockImplementation(() => { throw e; });
    await expect(query({ kind: 'findReferences', file: file('src/a/alone.ts'), position: 13 })).rejects.toBe(e);
    member.mockRestore();
  });

  it('compiler fanout unowned discovery survives the first probe and retains the original error on a miss', async () => {
    writeFileSync(file('unowned.ts'), 'export const imported = 1;\n');
    writeFileSync(file('src/b/consumer.ts'), "import { imported } from '../../unowned'; export const use = imported;\n");
    const e = fault(); vi.spyOn(a, 'getProgram').mockImplementation(() => { throw e; });
    const r = await query({ kind: 'findReferences', file: file('unowned.ts'), position: 13 });
    expect(r).toMatchObject({ projects: [b.node.path], total: 3, failed: failed(a, e) });
    writeFileSync(file('absent-from-program.ts'), 'export const absent = 1;\n');
    await expect(query({ kind: 'findReferences', file: file('absent-from-program.ts'), position: 13 })).rejects.toBe(e);
    await expect(query({ kind: 'gotoDefinition', file: file('unowned.ts'), position: 13 })).rejects.toBe(e);
    await expect(query({ kind: 'callersCallees', direction: 'callees', file: file('unowned.ts'), position: 13 })).rejects.toBe(e);
  });

  it.each([false, true])('compiler fanout default diagnostics excludes empty nonowners with unrelated broken config hosted=%s', async hosted => {
    const config = { compilerOptions: { strict: true, noEmit: true }, files: ['src/a/lib.ts'] };
    writeFileSync(file('tsconfig.a.json'), JSON.stringify(config)); writeFileSync(file('tsconfig.b.json'), JSON.stringify(config));
    writeFileSync(file('tsconfig.json'), JSON.stringify({ files: [], references: ['c', 'a', 'b'].map(d => ({ path: './tsconfig.' + d + '.json' })) }));
    for (const p of state.projects ?? []) p.evict();
    if (!hosted) writeFileSync(file('tsconfig.c.json'), '{ bad');
    state = initState(file('tsconfig.json'), 'ws_empty_owner');
    const ps = projectsOf(state); a = ps.find(p => p.node.path.endsWith('tsconfig.a.json'))!; b = ps.find(p => p.node.path.endsWith('tsconfig.b.json'))!;
    writeFileSync(file('tsconfig.c.json'), '{ bad');
    const e = fault(); const bad = vi.spyOn(a, 'getProgram').mockImplementation(() => { throw e; });
    const untouched = vi.spyOn(b, 'getLanguageService');
    await expect(query({ kind: 'projectDiagnostics' })).rejects.toBe(e);
    expect(untouched).not.toHaveBeenCalled();
    expect(await query({ kind: 'projectDiagnostics', project: b.node.path })).toMatchObject({ total: 0 });
    bad.mockRestore();
  });

  it('compiler fanout all-failed diagnostics use graph order rather than reverse requested file order', async () => {
    const first = fault(); const second = new Error('second');
    vi.spyOn(a, 'getProgram').mockImplementation(() => { throw first; });
    vi.spyOn(b, 'getProgram').mockImplementation(() => { throw second; });
    await expect(query({ kind: 'projectDiagnostics', files: [file('src/b/consumer.ts'), file('src/a/lib.ts')] })).rejects.toBe(first);
  });

  it('compiler fanout preserves strict preparation, properties, explicit diagnostics and writers without pins', async () => {
    const e = fault();
    const member = vi.spyOn(b, 'getProgram').mockImplementation(() => { throw e; });
    expect(await query(request('callersCallees', 'shared', { direction: 'callees' }))).toMatchObject({ projects: [a.node.path], callees: { total: 1 } });
    expect(member).not.toHaveBeenCalled();
    await expect(query(request('renamePreview', 'shared', { previewSequence: 1, newName: 'renamed' }))).rejects.toBe(e);
    expect(state.pins.size).toBe(0); member.mockRestore();
    const owner = vi.spyOn(a, 'getProgram').mockImplementation(() => { throw e; });
    for (const req of [request('findReferences'), request('gotoDefinition'), request('typeHierarchy', 'Root'), request('callersCallees'),
      { kind: 'projectDiagnostics', project: a.node.path }, request('diagnosticDetails', 'shared', { line: 9, code: 2322 }),
      request('organizeImportsPreview', 'shared', { previewSequence: 1 }),
      request('removeUnusedImportsPreview', 'shared', { previewSequence: 1 })]) await expect(query(req)).rejects.toBe(e);
    expect(state.pins.size).toBe(0); owner.mockRestore();
    const internal = vi.spyOn(a.getLanguageService(), 'getSemanticDiagnostics').mockImplementation(() => { throw e; });
    await expect(query({ kind: 'diagnostics', fileNames: [file('src/a/lib.ts')] })).rejects.toBe(e);
    internal.mockRestore();
    const positions = vi.spyOn(a, 'sourcePositions').mockImplementation(() => { throw e; });
    await expect(query(request('findReferences'))).rejects.toBe(e); positions.mockRestore();
    const outgoing = vi.spyOn(a.getLanguageService(), 'provideCallHierarchyOutgoingCalls').mockImplementation(() => { throw e; });
    await expect(query(request('callersCallees'))).rejects.toBe(e); outgoing.mockRestore();
    const prep = vi.spyOn(a.getLanguageService(), 'prepareCallHierarchy').mockImplementation(() => { throw e; });
    await expect(query(request('callersCallees'))).rejects.toBe(e); prep.mockRestore();
    await expect(query(request('findReferences', 'shared', { only: 'invalid' }))).rejects.toThrow('only must');
    writeFileSync(file('tsconfig.a.json'), '{ bad');
    await expect(query(request('findReferences'))).rejects.toThrow(/Invalid tsconfig .*tsconfig.a.json/);
  });
});
