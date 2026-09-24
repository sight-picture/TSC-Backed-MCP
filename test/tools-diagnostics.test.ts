import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import type { WorkerRemoteError } from '../src/host/supervisor.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { projectDiagnosticsTool } from '../src/tools/project-diagnostics.js';
import { workspaceDiagnosticsTool } from '../src/tools/workspace-diagnostics.js';

const oopTsconfig = resolve('test/fixtures/oop/tsconfig.json');

let rt: Runtime;
beforeEach(async () => {
  rt = new Runtime(createApplyIo);
  await rt.load(oopTsconfig);
});
afterEach(() => rt.dispose());

describe('project_diagnostics (agent-facing)', () => {
  it('groups by relative file and carries a summary; `files` accepts workspace-relative paths', async () => {
    const r = (await projectDiagnosticsTool.run(rt, { files: ['src/bad.ts', 'src/shapes.ts'] })) as {
      results: Record<string, { line: number; character: number; code: number; severity: string; message: string }[]>;
      total: number;
      summary: { total: number };
    };
    expect(Object.keys(r.results)).toEqual(['src/bad.ts']);
    expect(r.results['src/bad.ts']![0]).toMatchObject({ line: 1, character: 14, code: 2322, severity: 'error' });
    expect(r).toMatchObject({ total: 1, summary: { total: 1 } });
  });

  it('an unowned workspace-relative file is listed relative in `unchecked`', async () => {
    const r = (await projectDiagnosticsTool.run(rt, { files: ['tsconfig.json'] })) as { unchecked?: string[] };
    expect(r.unchecked).toEqual(['tsconfig.json']);
  });

  it('a nonexistent workspace-relative file fails the request with FileNotFound', async () => {
    const err = (await projectDiagnosticsTool.run(rt, { files: ['src/missing.ts'] }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('FileNotFound');
    expect(err.message).toMatch(/file not found: .*src\/missing\.ts/);
  });
});

describe('workspace_diagnostics (agent-facing)', () => {
  it('returns relative top files and the summary, and no details', async () => {
    const r = (await workspaceDiagnosticsTool.run(rt, {})) as { topFiles: { file: string; count: number }[]; summary: { total: number }; results?: unknown };
    expect(r.topFiles).toEqual([{ file: 'src/bad.ts', count: 1 }]);
    expect(r.summary.total).toBe(1);
    expect(r).not.toHaveProperty('results');
  });
});
