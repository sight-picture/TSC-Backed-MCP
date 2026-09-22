import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { EditStore } from '../src/host/edit-store.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { PathEscapeError, normalizePath } from '../src/core/paths.js';

// I3: a preview that touches a file outside the workspace root can never be applied (FileWriter
// refuses it). rename_preview must refuse up front rather than hand out an editId that cannot be honoured.
let base: string;
let app: string;
let shared: string;
let rt: Runtime;
const consumer = () => join(app, 'src/index.ts');
const lib = () => join(shared, 'lib.ts');

beforeEach(() => {
  base = mkdtempSync(join(resolve('test/fixtures'), '.tmp-rc-'));
  app = join(base, 'app');
  shared = join(base, 'shared');
  mkdirSync(join(app, 'src'), { recursive: true });
  mkdirSync(shared, { recursive: true });
  writeFileSync(
    join(app, 'tsconfig.json'),
    '{ "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }, "include": ["src", "../shared"] }',
  );
  writeFileSync(lib(), 'export const sharedValue = 1;\n');
  writeFileSync(consumer(), "import { sharedValue } from '../../shared/lib';\nexport const twice = sharedValue * 2;\n");
  delete process.env.TS_MCP_READONLY;
  rt = new Runtime(createApplyIo);
});
afterEach(() => {
  rt.dispose();
  rmSync(base, { recursive: true, force: true });
});

describe('rename_preview containment (I3)', () => {
  it('refuses a rename that reaches outside the workspace root, names the outside files, stages nothing, touches nothing', async () => {
    const { workspaceId } = await rt.load(join(app, 'tsconfig.json'));
    const stage = vi.spyOn(EditStore.prototype, 'stage');
    const libBefore = readFileSync(lib(), 'utf8');
    const consumerBefore = readFileSync(consumer(), 'utf8');
    const err = await rt
      .renamePreview({ workspaceId, file: lib(), position: libBefore.indexOf('sharedValue'), newName: 'renamed' })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PathEscapeError);
    expect((err as Error).message).toContain(normalizePath(lib()));
    expect((err as Error).message).toMatch(/outside the workspace root/);
    expect(readFileSync(lib(), 'utf8')).toBe(libBefore);
    expect(readFileSync(consumer(), 'utf8')).toBe(consumerBefore);
    expect(stage).not.toHaveBeenCalled(); // nothing staged: no editId that apply could never honour
    stage.mockRestore();
  });

  it('a rename wholly inside the root still previews and applies', async () => {
    const { workspaceId } = await rt.load(join(app, 'tsconfig.json'));
    const text = readFileSync(consumer(), 'utf8');
    const p = await rt.renamePreview({ workspaceId, file: consumer(), position: text.indexOf('twice'), newName: 'double' });
    await expect(rt.renameApply({ workspaceId, editId: p.editId })).resolves.toMatchObject({ sequence: 1 });
    expect(readFileSync(consumer(), 'utf8')).toContain('export const double');
  });
});

// Read-tool containment: unlike rename_preview/FileWriter (which REFUSE a file outside the
// workspace root), the three read tools ANSWER for it and flag the miss instead — a read has no
// follow-on disk mutation to protect against, and refusing would break this exact sibling-include
// fixture. Reuses the app/shared fixture above.
describe('read-tool containment (queriedFileExternal / external)', () => {
  it('document_symbols on an outside-root file still answers, flagged queriedFileExternal: true', async () => {
    const { workspaceId } = await rt.load(join(app, 'tsconfig.json'));
    const r = await rt.read<{ symbols: { name: string }[]; queriedFileExternal: boolean }>('documentSymbols', {
      workspaceId,
      file: lib(),
    });
    expect(r.queriedFileExternal).toBe(true);
    expect(r.symbols.map((s) => s.name)).toContain('sharedValue');
  });

  it('document_symbols on an in-root file is flagged queriedFileExternal: false', async () => {
    const { workspaceId } = await rt.load(join(app, 'tsconfig.json'));
    const r = await rt.read<{ symbols: { name: string }[]; queriedFileExternal: boolean }>('documentSymbols', {
      workspaceId,
      file: consumer(),
    });
    expect(r.queriedFileExternal).toBe(false);
  });

  it('find_references queried from in-root still answers hits in the outside-root sibling, each flagged external', async () => {
    const { workspaceId } = await rt.load(join(app, 'tsconfig.json'));
    const text = readFileSync(consumer(), 'utf8');
    const r = await rt.read<{
      items: { file: string; external?: boolean }[];
      queriedFileExternal: boolean;
    }>('findReferences', { workspaceId, file: consumer(), position: text.indexOf('sharedValue') });
    expect(r.queriedFileExternal).toBe(false);
    expect(r.items.length).toBeGreaterThan(1); // the import use in consumer + the declaration in lib
    const inLib = r.items.find((i) => normalizePath(i.file) === normalizePath(lib()));
    const inConsumer = r.items.find((i) => normalizePath(i.file) === normalizePath(consumer()));
    expect(inLib?.external).toBe(true);
    expect(inConsumer?.external).toBe(false);
  });

  it('goto_definition queried from in-root still answers a definition in the outside-root sibling, flagged external', async () => {
    const { workspaceId } = await rt.load(join(app, 'tsconfig.json'));
    const text = readFileSync(consumer(), 'utf8');
    const r = await rt.read<{
      items: { file: string; external?: boolean }[];
      queriedFileExternal: boolean;
    }>('gotoDefinition', { workspaceId, file: consumer(), position: text.indexOf('sharedValue') });
    expect(r.queriedFileExternal).toBe(false);
    expect(r.items).toHaveLength(1);
    expect(normalizePath(r.items[0]!.file)).toBe(normalizePath(lib()));
    expect(r.items[0]!.external).toBe(true);
  });

  it('goto_definition queried directly on the outside-root file is flagged queriedFileExternal: true', async () => {
    const { workspaceId } = await rt.load(join(app, 'tsconfig.json'));
    const text = readFileSync(lib(), 'utf8');
    const r = await rt.read<{ items: unknown[]; queriedFileExternal: boolean }>('gotoDefinition', {
      workspaceId,
      file: lib(),
      position: text.indexOf('sharedValue'),
    });
    expect(r.queriedFileExternal).toBe(true);
  });
});
