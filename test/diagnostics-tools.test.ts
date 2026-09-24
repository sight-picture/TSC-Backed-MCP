import { afterEach, describe, expect, it } from 'vitest';
import { basename, resolve } from 'node:path';
import { normalizePath } from '../src/core/paths.js';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';

const oopTsconfig = resolve('test/fixtures/oop/tsconfig.json');
const bad = resolve('test/fixtures/oop/src/bad.ts');
const shapes = resolve('test/fixtures/oop/src/shapes.ts');

let sup: Supervisor;
afterEach(() => sup?.killAll());

type Diag = { file: string; line: number; character: number; code: number; severity: string; message: string };
type Project = {
  items: Diag[];
  total: number;
  truncated: boolean;
  summary: { total: number; bySeverity: Record<string, number>; byCode: { code: number; count: number }[] };
  unchecked?: string[];
};
async function ask(kind: string, extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  sup ??= new Supervisor();
  if (!sup.has('ws_1')) await sup.spawn('ws_1', oopTsconfig);
  return (await sup.request('ws_1', { kind, ...extra })) as Record<string, unknown>;
}

describe('projectDiagnostics', () => {
  it('reports the one known error with line, character, code, severity and message', async () => {
    const r = (await ask('projectDiagnostics')) as unknown as Project;
    expect(r.total).toBe(1);
    expect(r.items[0]).toMatchObject({ line: 1, character: 14, code: 2322, severity: 'error' });
    expect(basename(r.items[0]!.file)).toBe('bad.ts');
    expect(r.items[0]!.message).toMatch(/not assignable/);
    expect(r.summary).toEqual({ total: 1, bySeverity: { error: 1 }, byCode: [{ code: 2322, count: 1 }] });
  });

  it('files: checks exactly those files (compile_check), each by its owner', async () => {
    const hit = (await ask('projectDiagnostics', { files: [normalizePath(bad)] })) as unknown as Project;
    expect(hit.total).toBe(1);
    const clean = (await ask('projectDiagnostics', { files: [normalizePath(shapes)] })) as unknown as Project;
    expect(clean.total).toBe(0);
    expect(clean.summary.total).toBe(0);
  });

  it('a repeated file is checked once', async () => {
    const r = (await ask('projectDiagnostics', { files: [normalizePath(bad), normalizePath(bad)] })) as unknown as Project;
    expect(r.total).toBe(1);
  });

  it('an existing file no project owns is reported in `unchecked`, not treated as clean and not an error', async () => {
    const r = (await ask('projectDiagnostics', { files: [normalizePath(oopTsconfig)] })) as unknown as Project;
    expect(r.total).toBe(0);
    expect(r.unchecked).toEqual([normalizePath(oopTsconfig)]);
  });

  it('a path that does not exist fails the request with FileNotFound, never `unchecked`', async () => {
    const missing = normalizePath(resolve('test/fixtures/oop/src/missing.ts'));
    const err = await ask('projectDiagnostics', { files: [normalizePath(bad), missing] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WorkerRemoteError);
    expect((err as WorkerRemoteError).code).toBe('FileNotFound');
    expect((err as WorkerRemoteError).message).toContain(`file not found: ${missing}`);
  });

  it('severity filters both the details and the summary', async () => {
    const none = (await ask('projectDiagnostics', { severity: 'warning' })) as unknown as Project;
    expect(none.total).toBe(0);
    expect(none.summary.total).toBe(0);
    const errors = (await ask('projectDiagnostics', { severity: 'error' })) as unknown as Project;
    expect(errors.total).toBe(1);
  });

  it('an unknown severity is an InvalidArgument, not an empty answer', async () => {
    const err = (await ask('projectDiagnostics', { severity: 'fatal' }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('InvalidArgument');
  });

  it('project: restricts to one project by its tsconfig path; an unknown project lists the loaded ones', async () => {
    const ok = (await ask('projectDiagnostics', { project: normalizePath(oopTsconfig) })) as unknown as Project;
    expect(ok.total).toBe(1);
    const err = (await ask('projectDiagnostics', { project: normalizePath(resolve('test/fixtures/oop/nope.json')) }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('InvalidArgument');
    expect(err.message).toMatch(/loaded projects: .*tsconfig\.json/);
  });

  // cap/truncation with total > cap is pinned in test/diagnostics-owner.test.ts ("cap and explicit
  // requests"): the oop fixture has exactly one diagnostic, so it cannot exercise truncation.
});

describe('workspaceDiagnostics', () => {
  it('is summary only: counts, the worst files, and how much was checked; never a diagnostic list', async () => {
    const r = (await ask('workspaceDiagnostics')) as {
      summary: { total: number; byCode: { code: number; count: number }[] };
      topFiles: { file: string; count: number }[];
      filesChecked: number;
      filesWithDiagnostics: number;
      items?: unknown;
    };
    expect(r.summary).toMatchObject({ total: 1, byCode: [{ code: 2322, count: 1 }] });
    expect(r.topFiles).toHaveLength(1);
    expect(basename(r.topFiles[0]!.file)).toBe('bad.ts');
    expect(r.filesChecked).toBeGreaterThanOrEqual(4);
    expect(r.filesWithDiagnostics).toBe(1);
    expect(r).not.toHaveProperty('items');
  });
});
