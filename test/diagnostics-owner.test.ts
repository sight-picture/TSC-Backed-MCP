import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { diagnosticDetailsTool } from '../src/tools/diagnostic-details.js';
import { documentSymbolsTool } from '../src/tools/document-symbols.js';
import { projectDiagnosticsTool } from '../src/tools/project-diagnostics.js';
import { workspaceDiagnosticsTool } from '../src/tools/workspace-diagnostics.js';

// A file included by two tsconfigs (the tsconfig.json + tsconfig.test.json shape) with DIFFERENT
// strictness: `src/shared.ts` has an implicit-any parameter (TS7006), an error only under strict.
// project_diagnostics answers each file ONCE, under its owner's options (design row 100); the
// owner of a shared file is the first project (workspace graph order) that lists it.
// workspace_diagnostics fans out over all projects (D1), so it sees the strict project's view.
const opts = (strict: boolean): string =>
  `{ "compilerOptions": { "strict": ${strict}, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }, "include": ["src"] }`;

let root: string;
let rt: Runtime;
afterEach(() => {
  rt?.dispose();
  if (root) rmSync(root, { recursive: true, force: true });
});

// `order` lists the projects in reference order: the first one is the shared file's owner.
async function load(order: ('lax' | 'strict')[]): Promise<void> {
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-owner-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src/shared.ts'), 'export function f(x) {\n  return x;\n}\n');
  writeFileSync(join(root, 'src/only-lax.ts'), 'export const ok = 1;\n');
  writeFileSync(join(root, 'tsconfig.lax.json'), opts(false));
  writeFileSync(join(root, 'tsconfig.strict.json'), opts(true));
  writeFileSync(
    join(root, 'tsconfig.json'),
    `{ "files": [], "references": [${order.map((o) => `{ "path": "./tsconfig.${o}.json" }`).join(', ')}] }`,
  );
  rt = new Runtime(createApplyIo);
  await rt.load(join(root, 'tsconfig.json'));
}

type Res = { results: Record<string, { code: number }[]>; total: number; summary: { total: number } };
const pd = (args: Record<string, unknown> = {}) => projectDiagnosticsTool.run(rt, args) as Promise<Res>;

describe('project_diagnostics answers a shared file once, under its owner', () => {
  it('lax owner: the strict-only diagnostic is NOT reported (default mode)', async () => {
    await load(['lax', 'strict']);
    const r = await pd();
    expect(r.total).toBe(0);
    expect(r.summary.total).toBe(0);
    expect(r.results).toEqual({});
  });

  it('lax owner: `files` naming the shared file answers under the owner (no ambiguity error)', async () => {
    await load(['lax', 'strict']);
    expect((await pd({ files: ['src/shared.ts'] })).total).toBe(0);
  });

  it('lax owner: project=<the non-owner strict project> does not report the shared file', async () => {
    await load(['lax', 'strict']);
    const r = await pd({ project: 'tsconfig.strict.json' });
    expect(r.total).toBe(0);
    expect(r.results).toEqual({});
  });

  it('strict owner: the diagnostic is reported exactly once, by default and via project=<owner>', async () => {
    await load(['strict', 'lax']);
    for (const args of [{}, { project: 'tsconfig.strict.json' }, { files: ['src/shared.ts'] }]) {
      const r = await pd(args);
      expect(r.total).toBe(1);
      expect(r.results['src/shared.ts']).toHaveLength(1);
      expect(r.results['src/shared.ts']![0]!.code).toBe(7006);
    }
    expect((await pd({ project: 'tsconfig.lax.json' })).total).toBe(0); // non-owner: shared not reported
  });

  it('a project still reports the files it owns exclusively', async () => {
    await load(['strict', 'lax']);
    writeFileSync(join(root, 'src/only-lax.ts'), 'export const ok: string = 1;\n'); // in BOTH projects: owned by strict
    expect((await pd({ project: 'tsconfig.strict.json' })).total).toBe(2); // shared.ts (7006) + only-lax.ts (2322)
    expect((await pd({ project: 'tsconfig.lax.json' })).total).toBe(0);
  });
});

// The SAME owner rule for every tool (D1): no tool takes a `project` to break a tie, so a shared
// file must answer everywhere, under the owner project_diagnostics attributes it to.
describe('a shared file answers in every tool, under the same owner', () => {
  it('diagnostic_details answers the diagnostic project_diagnostics reported for a shared file', async () => {
    await load(['strict', 'lax']);
    expect((await pd()).results['src/shared.ts']![0]!.code).toBe(7006);
    const r = (await diagnosticDetailsTool.run(rt, { file: 'src/shared.ts', line: 1, code: 7006 })) as { diagnostic: { code: number } };
    expect(r.diagnostic.code).toBe(7006);
  });

  it('a position tool answers on a shared file (no AmbiguousOwner dead end)', async () => {
    await load(['lax', 'strict']);
    const r = (await documentSymbolsTool.run(rt, { file: 'src/shared.ts' })) as { symbols: { name: string }[] };
    expect(r.symbols.map((s) => s.name)).toEqual(['f']);
  });

  it('the post-apply diagnostics batch checks a shared file under its owner (lax first: clean; strict first: 7006)', async () => {
    const shared = () => join(root, 'src/shared.ts').replace(/\\/g, '/');
    await load(['lax', 'strict']);
    type Diags = { diagnostics: { code: number }[]; unchecked: string[] };
    let r = (await rt.query<Diags>('diagnostics', { fileNames: [shared()] })).result;
    expect(r).toMatchObject({ diagnostics: [], unchecked: [] });
    rt.dispose();
    rmSync(root, { recursive: true, force: true });
    await load(['strict', 'lax']);
    r = (await rt.query<Diags>('diagnostics', { fileNames: [shared()] })).result;
    expect(r.diagnostics.map((d) => d.code)).toEqual([7006]);
  });

  it('default mode lists a file whose owner is broken as unchecked, even when a healthy sibling also lists it', async () => {
    await load(['lax', 'strict']);
    writeFileSync(join(root, 'tsconfig.lax.json'), '{ this is not json');
    const r = (await pd()) as Res & { unchecked?: string[]; failed?: { project: string }[] };
    expect([...(r.unchecked ?? [])].sort()).toEqual(['src/only-lax.ts', 'src/shared.ts']);
    expect(r.failed).toHaveLength(1);
    expect(r.failed![0]!.project).toMatch(/tsconfig\.lax\.json$/);
  });
});

describe('workspace_diagnostics fans out over ALL projects (D1)', () => {
  it('sees a shared file under every project that lists it: the strict view surfaces even with a lax owner', async () => {
    await load(['lax', 'strict']);
    const r = (await workspaceDiagnosticsTool.run(rt, {})) as { summary: { total: number; byCode: { code: number; count: number }[] }; projects: number };
    expect(r.projects).toBe(2);
    expect(r.summary).toMatchObject({ total: 1, byCode: [{ code: 7006, count: 1 }] });
  });
});

describe('cap and explicit requests', () => {
  it('total is the true count, omitted/truncated say what was dropped, and the summary covers the FULL set', async () => {
    await load(['strict']);
    writeFileSync(join(root, 'src/a.ts'), 'export const a: string = 1;\n');
    writeFileSync(join(root, 'src/b.ts'), 'export const b: string = 2;\n');
    const r = (await pd({ cap: 2 })) as Res & {
      omitted: number;
      truncated: boolean;
      summary: { total: number; byCode: { code: number; count: number }[] };
    };
    expect(Object.values(r.results).flat()).toHaveLength(2);
    expect(r).toMatchObject({ total: 3, omitted: 1, truncated: true });
    expect(r.summary.total).toBe(3);
    expect(r.summary.byCode).toEqual([
      { code: 2322, count: 2 },
      { code: 7006, count: 1 },
    ]);
  });

  it('project=<a broken project> is refused with InvalidTsconfig (an explicit request cannot be answered honestly)', async () => {
    await load(['strict', 'lax']);
    writeFileSync(join(root, 'tsconfig.lax.json'), '{ this is not json');
    await expect(pd({ project: 'tsconfig.lax.json' })).rejects.toThrowError(/Invalid tsconfig .*tsconfig\.lax\.json/);
  });
});
