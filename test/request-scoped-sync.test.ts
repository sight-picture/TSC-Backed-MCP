import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeSync, cpSync, fstatSync, futimesSync, mkdtempSync, openSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { handle, initState, type WorkerState } from '../src/worker/handlers.js';
import { projectsOf, workerCancellation } from '../src/worker/context.js';
import { ScriptVersions } from '../src/compiler/snapshot-host.js';
import { beginRequest, buildProjects, endRequest, projectsSeeing, readConfigWith } from '../src/compiler/project.js';
import { at } from './helpers/at.js';

// Without a project version, TypeScript re-syncs host data (one getScriptVersion = one statSync per
// program file) on EVERY LanguageService call. A request that makes one call per file or per hit
// then stats the whole program that many times. Inside a worker request it must sync once.
const FILES = 12;

let root: string;
let state: WorkerState;
let versionSpy: ReturnType<typeof vi.spyOn>;

const src = (name: string) => join(root, 'src', name);
const programSize = () => (projectsOf(state)[0]!.getProgram().getSourceFiles() as unknown[]).length;
const versionCalls = () => versionSpy.mock.calls.length;

beforeEach(() => {
  // under test/fixtures so the workspace resolves the fixtures' own TypeScript
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-rss-'));
  cpSync(resolve('test/fixtures/flat/tsconfig.json'), join(root, 'tsconfig.json'));
  cpSync(resolve('test/fixtures/flat/src'), join(root, 'src'), { recursive: true });
  writeFileSync(src('shape.ts'), 'export interface Shape {\n  area(): number;\n}\n');
  for (let i = 0; i < FILES; i++) {
    const n = String(i).padStart(2, '0');
    writeFileSync(
      src(`f${n}.ts`),
      `import type { Shape } from './shape';\nexport function f${n}(s: Shape): Shape {\n  return s;\n}\nexport const e${n}: number = 'x';\n`,
    );
  }
  state = initState(join(root, 'tsconfig.json'), 'ws-rss');
  versionSpy = vi.spyOn(ScriptVersions.prototype, 'version');
});

afterEach(() => {
  versionSpy.mockRestore();
  rmSync(root, { recursive: true, force: true });
});

type Diags = { total: number; items: { file: string; line: number; code: number }[] };

describe('programs sync once per request, not once per LanguageService call', () => {
  it('project_diagnostics stats each program file a constant number of times, not once per checked file', async () => {
    await handle(state, { kind: 'projectDiagnostics' }); // warm: build the program
    const p = programSize();
    versionSpy.mockClear();
    const r = (await handle(state, { kind: 'projectDiagnostics' })) as Diags;
    expect(r.total).toBe(FILES); // one TS2322 per fNN.ts
    // per-call sync would cost >= FILES x p (2 LS calls per file); one sync per request costs ~p
    expect(versionCalls()).toBeLessThanOrEqual(2 * p);
  });

  it('find_references only:"type-positions" stats each program file a constant number of times, not once per hit', async () => {
    const shape = src('shape.ts');
    await handle(state, { kind: 'findReferences', ...at(shape, 'Shape') }); // warm
    const p = programSize();
    versionSpy.mockClear();
    const r = (await handle(state, { kind: 'findReferences', ...at(shape, 'Shape'), only: 'type-positions' })) as { total: number };
    expect(r.total).toBe(2 * FILES); // parameter + return annotation in every fNN.ts
    expect(versionCalls()).toBeLessThanOrEqual(2 * p);
  });

  it('a write + invalidate between requests is seen by the next request', async () => {
    await handle(state, { kind: 'projectDiagnostics' });
    const f = src('f00.ts');
    writeFileSync(f, readFileSync(f, 'utf8').replace("'x'", '1')); // fixes f00's error
    await handle(state, { kind: 'invalidate', fileNames: [f] });
    const r = (await handle(state, { kind: 'projectDiagnostics' })) as Diags;
    expect(r.total).toBe(FILES - 1);
    expect(r.items.some((d) => d.file.endsWith('f00.ts'))).toBe(false);
  });

  it.each(['projectDiagnostics', 'workspaceDiagnostics', 'renamePreview'])(
    'stops %s at its first diagnostic checkpoint without leaving a pass or pin', async (kind) => {
      const controller = new AbortController();
      const checked = vi.spyOn(projectsOf(state)[0]!.getLanguageService(), 'getSemanticDiagnostics');
      try {
        const req = kind === 'renamePreview'
          ? { kind, ...at(src('shape.ts'), 'Shape'), newName: 'Figure', previewSequence: 1 }
          : { kind };
        const pending = workerCancellation.run(controller.signal, handle, state, req);
        controller.abort();
        await expect(pending).rejects.toBe(controller.signal.reason);
        expect(checked).toHaveBeenCalledTimes(1);
        expect(state.diagnosticPasses.size).toBe(0);
        expect(state.pins.size).toBe(0);
        await expect(handle(state, { kind: 'projectDiagnostics' })).resolves.toMatchObject({ total: FILES });
      } finally {
        checked.mockRestore();
      }
    },
  );

  it('invalidate during a yielding pass invalidates even a rebuilt graph’s unchanged negative', async () => {
    const config = join(root, 'tsconfig.json');
    const solution = join(root, 'solution.json');
    writeFileSync(solution, JSON.stringify({ files: [], references: [{ path: './tsconfig.json' }, { path: './second.json' }] }));
    writeFileSync(join(root, 'second.json'), JSON.stringify({ files: ['second.ts'], compilerOptions: { noLib: true } }));
    writeFileSync(join(root, 'second.ts'), 'export {};');
    state = initState(solution, 'ws-rss');
    state.maxMaterialized = 1;
    utimesSync(config, 1000, 1000);
    utimesSync(join(root, 'src'), 1000, 1000);
    const pending = handle(state, { kind: 'projectDiagnostics', project: config }) as Promise<Diags>;
    await handle(state, { kind: 'reload' });
    const hosts = projectsOf(state);
    expect(hosts).toHaveLength(2);
    const absent = join(root, 'not-in-program.ts');
    expect(projectsSeeing(hosts, absent)).toEqual([]);
    hosts[0]!.evict();
    expect(projectsSeeing(hosts, absent)).toEqual([]);
    expect(hosts[0]!.materialized).toBe(false);
    await handle(state, { kind: 'invalidate', fileNames: [absent] });
    expect(projectsSeeing(hosts, absent)).toEqual([]);
    expect(hosts[0]!.materialized).toBe(true);
    expect((await pending).total).toBe(FILES);
  });

  it('an invalidate interleaved with a yielding request makes that request resync', async () => {
    const last = src(`f${String(FILES - 1).padStart(2, '0')}.ts`);
    await handle(state, { kind: 'projectDiagnostics' });
    // The pass syncs, checks the first file, then yields; the write+invalidate lands in the gap.
    const pending = handle(state, { kind: 'projectDiagnostics' }) as Promise<Diags>;
    writeFileSync(last, readFileSync(last, 'utf8').replace("'x'", '1'));
    await handle(state, { kind: 'invalidate', fileNames: [last] });
    const r = await pending;
    expect(r.items.some((d) => d.file.endsWith(`f${String(FILES - 1).padStart(2, '0')}.ts`))).toBe(false);
  });

  it('a yielding pass keeps its targets across reload but sees an invalidated same-stat edit', async () => {
    const config = join(root, 'tsconfig.json');
    const { compilerOptions } = JSON.parse(readFileSync(config, 'utf8'));
    const files = ['src/f00.ts', 'src/f01.ts'];
    writeFileSync(config, JSON.stringify({ compilerOptions, files }));
    const second = src('f01.ts');
    const stamp = 1_700_000_000;
    const before = "export const value: number = 'x';\n";
    const after = before.replace("'x'", '123');
    expect(Buffer.byteLength(after)).toBe(Buffer.byteLength(before));
    const metadata = { size: Buffer.byteLength(before), mtimeMs: stamp * 1000 };
    writeFileSync(second, before);
    const run = () => handle(state, { kind: 'projectDiagnostics' }) as Promise<Diags>;
    const errors = (r: Diags) => r.items.map(({ file, code }) => [basename(file), code]);
    const fd = openSync(second, 'r+');
    let pending: Promise<Diags>;
    try {
      futimesSync(fd, stamp, stamp);
      expect(fstatSync(fd)).toMatchObject(metadata);
      expect(errors(await run())).toEqual([['f00.ts', 2322], ['f01.ts', 2322]]);

      pending = run(); // yielded after f00.ts
      writeFileSync(src('late.ts'), "export const late: number = 'x';\n");
      writeFileSync(config, JSON.stringify({ compilerOptions, files: [...files, 'src/late.ts'] }));
      await handle(state, { kind: 'reload' });
      await handle(state, { kind: 'projects' });
      writeFileSync(fd, after);
      futimesSync(fd, stamp, stamp);
    } finally {
      closeSync(fd);
    }
    expect(statSync(second)).toMatchObject(metadata);
    await handle(state, { kind: 'invalidate', fileNames: [second] });

    const resumed = await pending;
    expect(errors(resumed)).toEqual([['f00.ts', 2322]]);
    expect(resumed).not.toHaveProperty('unchecked');
    expect(resumed).not.toHaveProperty('failed');
    const later = await run();
    expect(later.total).toBe(2);
    expect(errors(later)).toEqual([['f00.ts', 2322], ['late.ts', 2322]]);
  });

  it('a file created mid-session is picked up by the refresh that precedes the pass', async () => {
    await handle(state, { kind: 'projectDiagnostics' });
    writeFileSync(src('late.ts'), "export const late: number = 'x';\n");
    const r = (await handle(state, { kind: 'projectDiagnostics' })) as Diags;
    expect(r.items.some((d) => d.file.endsWith('late.ts'))).toBe(true);
  });

  it('a refresh inside a request (new fileNames) changes the project version, so the next call sees it', () => {
    const [p] = buildProjects(state.ts, join(root, 'tsconfig.json'));
    beginRequest();
    try {
      expect(p!.getProgram().getSourceFile(src('late.ts'))).toBeUndefined();
      writeFileSync(src('late.ts'), 'export const late = 1;\n');
      p!.refresh(readConfigWith(state.ts)(join(root, 'tsconfig.json')));
      expect(p!.getProgram().getSourceFile(src('late.ts'))).toBeDefined();
    } finally {
      endRequest();
    }
  });

  it('inside a request, a peer write without invalidate is NOT seen until the next request (one snapshot per request)', () => {
    const [p] = buildProjects(state.ts, join(root, 'tsconfig.json'));
    const f = src('f00.ts');
    beginRequest();
    try {
      const before = (p!.getProgram().getSourceFile(f) as { text: string }).text;
      writeFileSync(f, `${before}// peer\n`);
      expect((p!.getProgram().getSourceFile(f) as { text: string }).text).toBe(before);
    } finally {
      endRequest();
    }
    beginRequest();
    try {
      expect((p!.getProgram().getSourceFile(f) as { text: string }).text).toContain('// peer');
    } finally {
      endRequest();
    }
  });

  it('direct ProjectHost use outside any request keeps the full per-call sync', () => {
    const [p] = buildProjects(state.ts, join(root, 'tsconfig.json'));
    const f = src('f00.ts');
    const n = (p!.getProgram().getSourceFiles() as unknown[]).length;
    versionSpy.mockClear();
    p!.getProgram();
    expect(versionCalls()).toBeGreaterThanOrEqual(n); // every call re-stats the program
    writeFileSync(f, `${readFileSync(f, 'utf8')}// edited\n`);
    expect((p!.getProgram().getSourceFile(f) as { text: string }).text).toContain('// edited');
  });
});
