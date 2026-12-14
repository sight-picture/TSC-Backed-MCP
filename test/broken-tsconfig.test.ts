import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';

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
    const s = await fresh.status(id);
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
