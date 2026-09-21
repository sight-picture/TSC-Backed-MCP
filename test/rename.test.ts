import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Supervisor } from '../src/host/supervisor.js';
import { EditStore, PreconditionDriftError } from '../src/host/edit-store.js';
import { ReadOnlyViolationError } from '../src/core/read-only.js';
import { commitEdit, revertLastEdit, type ApplyDeps } from '../src/host/apply.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { renameApply, renamePreview } from '../src/tools/rename.js';
import { resolveTypeScript } from '../src/compiler/resolve-typescript.js';
import { buildProjects } from '../src/compiler/project.js';
import { InvalidIdentifierError } from '../src/compiler/edits.js';
import { normalizePath } from '../src/core/paths.js';

// Copies live under test/fixtures so `typescript` resolves from test/fixtures/node_modules.
let root: string;
let sup: Supervisor;
let deps: ApplyDeps;

beforeEach(async () => {
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-rn-'));
  cpSync(resolve('test/fixtures/flat'), root, { recursive: true });
  delete process.env.TS_MCP_READONLY;
  sup = new Supervisor();
  await sup.spawn('ws_1', join(root, 'tsconfig.json'));
  deps = { workspaceId: 'ws_1', supervisor: sup, store: new EditStore('ws_1'), io: createApplyIo(root) };
});
afterEach(() => {
  sup?.killAll();
  rmSync(root, { recursive: true, force: true });
  delete process.env.TS_MCP_READONLY;
});

const idx = () => join(root, 'src/index.ts');
const posOf = (file: string, needle: string) => readFileSync(file, 'utf8').indexOf(needle);
const rename = (file: string, needle: string, newName: string) =>
  renamePreview(deps, { file, position: posOf(file, needle), newName });

async function symbolNames(file: string): Promise<string[]> {
  const r = (await sup.request('ws_1', { kind: 'documentSymbols', file })) as { symbols: { name: string }[] };
  return r.symbols.map((s) => s.name);
}

describe('rename', () => {
  it('previews without touching disk, stages it, and guards every affected file', async () => {
    const before = readFileSync(idx(), 'utf8');
    const p = await rename(idx(), 'greet', 'salute');
    expect(p.fileChanges.length).toBeGreaterThan(0);
    expect(Object.keys(p.preconditions).sort()).toEqual([...p.affectedFiles].sort());
    expect(p.diff).toContain('salute');
    expect(readFileSync(idx(), 'utf8')).toBe(before);
  });

  it('applies the preview and renames both declaration and call site', async () => {
    const p = await rename(idx(), 'greet', 'salute');
    const r = await renameApply(deps, p.editId);
    expect(r.sequence).toBe(1);
    expect(r.files).toEqual([normalizePath(idx())]);
    expect(r.warnings).toEqual([]);
    const after = readFileSync(idx(), 'utf8');
    expect(after).toContain('export function salute(');
    expect(after).toContain("salute('world')");
    expect(after).not.toMatch(/\bgreet\b/);
    expect(after).toContain('greeting'); // an unrelated identifier that merely starts with the old name is untouched
  });

  it('preserves surrounding formatting exactly (including CRLF)', async () => {
    writeFileSync(idx(), 'export function greet( who : string ) : string {\r\n  return who;\r\n}\r\n');
    const p = await rename(idx(), 'greet', 'salute');
    await renameApply(deps, p.editId);
    expect(readFileSync(idx(), 'utf8')).toBe('export function salute( who : string ) : string {\r\n  return who;\r\n}\r\n');
  });

  it('a BOM+CRLF file renames without a drift refusal, lands on the right characters and keeps its BOM (A1)', async () => {
    const bytes = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('export function greet(who: string): string {\r\n  return who;\r\n}\r\nexport const g = greet("x");\r\n'),
    ]);
    writeFileSync(idx(), bytes);
    const p = await rename(idx(), 'greet', 'salute');
    await renameApply(deps, p.editId);
    const after = readFileSync(idx());
    expect(after.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true);
    expect(after.subarray(3).toString('utf8')).toBe(
      'export function salute(who: string): string {\r\n  return who;\r\n}\r\nexport const g = salute("x");\r\n',
    );
  });

  it('refuses to apply after the file drifts, changing nothing, and consumes the editId', async () => {
    const p = await rename(idx(), 'greet', 'salute');
    writeFileSync(idx(), '// clobbered by a peer\n');
    await expect(renameApply(deps, p.editId)).rejects.toThrowError(PreconditionDriftError);
    expect(readFileSync(idx(), 'utf8')).toBe('// clobbered by a peer\n');
    await expect(renameApply(deps, p.editId)).rejects.toThrowError(/unknown editId/);
  });

  it('TS_MCP_READONLY=1 refuses with a read-only error, touches nothing, and keeps the edit applicable afterwards', async () => {
    const p = await rename(idx(), 'greet', 'salute');
    const before = readFileSync(idx(), 'utf8');
    process.env.TS_MCP_READONLY = '1';
    await expect(renameApply(deps, p.editId)).rejects.toThrowError(ReadOnlyViolationError);
    expect(readFileSync(idx(), 'utf8')).toBe(before);
    delete process.env.TS_MCP_READONLY;
    await expect(renameApply(deps, p.editId)).resolves.toMatchObject({ sequence: 1 });
  });

  it('reports a non-renameable position cleanly instead of an empty edit set', async () => {
    await expect(rename(idx(), 'return', 'x')).rejects.toThrowError(/not renameable/i);
  });

  it.each([
    ['', 'empty'],
    ['not valid', 'not an identifier'],
    ['1abc', 'not an identifier'],
    ['class', 'reserved word'],
    ['eval', 'reserved word'],
    ['a-b', 'not an identifier'],
    ['x;y', 'not an identifier'],
  ])('rejects the invalid new name %j before any compiler work, with exactly that error', async (bad, reason) => {
    // Worker errors cross IPC as plain messages prefixed with the workspace id (the class name does not survive).
    await expect(rename(idx(), 'greet', bad)).rejects.toThrowError(
      new Error(`[ws_1] ${new InvalidIdentifierError(bad, reason).message}`),
    );
    expect(readFileSync(idx(), 'utf8')).toContain('greet');
  });

  it('refuses to rename a symbol declared in node_modules (pinned: the guarantee is inherited from TypeScript)', async () => {
    const pkg = join(root, 'node_modules/tiny-pkg');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, 'package.json'), '{ "name": "tiny-pkg", "version": "1.0.0", "types": "index.d.ts" }');
    writeFileSync(join(pkg, 'index.d.ts'), 'export declare function pkgFn(): void;\n');
    const user = join(root, 'src/usepkg.ts');
    writeFileSync(user, "import { pkgFn } from 'tiny-pkg';\npkgFn();\n");
    const declBefore = readFileSync(join(pkg, 'index.d.ts'), 'utf8');
    // both the import specifier and the call site resolve to the node_modules declaration
    const userText = readFileSync(user, 'utf8');
    for (const at of [userText.indexOf('pkgFn'), userText.lastIndexOf('pkgFn')]) {
      await expect(renamePreview(deps, { file: user, position: at, newName: 'renamed' })).rejects.toThrowError(
        /not renameable.*node_modules/is,
      );
    }
    expect(readFileSync(join(pkg, 'index.d.ts'), 'utf8')).toBe(declBefore);
    expect(readFileSync(user, 'utf8')).toBe("import { pkgFn } from 'tiny-pkg';\npkgFn();\n");
  });

  it('InvalidIdentifierError is the class used for bad names', async () => {
    await expect(rename(idx(), 'greet', 'no way')).rejects.toThrowError(/not a valid new name/);
    expect(new InvalidIdentifierError('x', 'y')).toBeInstanceOf(Error);
  });

  it('a shorthand property keeps its key: { greet2 } -> { greet2: renamed }, not { renamed }', async () => {
    const f = join(root, 'src/short.ts');
    writeFileSync(f, 'export const greet2 = 1;\nexport const o = { greet2 };\n');
    const p = await rename(f, 'greet2', 'renamed');
    await renameApply(deps, p.editId);
    expect(readFileSync(f, 'utf8')).toBe('export const renamed = 1;\nexport const o = { greet2: renamed };\n');
  });

  it('an importing file keeps compiling: the untouched local name is preserved via an alias', async () => {
    const other = join(root, 'src/other.ts');
    writeFileSync(other, "import { greet } from './index';\nexport const s: string = greet('a');\n");
    const p = await rename(idx(), 'greet', 'salute');
    expect(p.affectedFiles.length).toBe(2);
    await renameApply(deps, p.editId);
    // Semantic check with a fresh in-process compiler: no diagnostics anywhere after the rename.
    const ts = resolveTypeScript(root).ts;
    const project = buildProjects(ts, join(root, 'tsconfig.json'))[0]!;
    for (const f of [idx(), other]) {
      expect(project.getLanguageService().getSemanticDiagnostics(normalizePath(f))).toEqual([]);
    }
    expect(readFileSync(other, 'utf8')).toContain('salute');
  });

  // Integer seconds are exactly representable, so a pinned mtime is reproducible bit-for-bit
  // (restoring a fractional mtimeMs from statSync is not).
  const PINNED_S = 1_700_000_000;
  const pin = (f: string) => utimesSync(f, PINNED_S, PINNED_S);

  it('after apply the worker sees the new text even when size AND mtime are unchanged (invalidate seam, A2)', async () => {
    pin(idx());
    const before = statSync(idx());
    expect(await symbolNames(idx())).toContain('greet'); // materialize + cache the old snapshot
    const p = await rename(idx(), 'greet', 'hello'); // same length: 5 -> 5
    await renameApply(deps, p.editId);
    pin(idx()); // now indistinguishable from the old file by mtime+size
    expect(statSync(idx()).mtimeMs).toBe(before.mtimeMs);
    expect(statSync(idx()).size).toBe(before.size);
    expect(await symbolNames(idx())).toContain('hello');
    expect(await symbolNames(idx())).not.toContain('greet');
  });

  it('revert restores the original bytes and the worker sees the old text again (A2 on the revert path)', async () => {
    pin(idx());
    const original = readFileSync(idx());
    const p = await rename(idx(), 'greet', 'hello');
    await renameApply(deps, p.editId);
    pin(idx());
    const renamed = statSync(idx());
    expect(await symbolNames(idx())).toContain('hello');
    const r = await revertLastEdit(deps);
    expect(r.files).toEqual([normalizePath(idx())]);
    expect(readFileSync(idx()).equals(original)).toBe(true);
    pin(idx()); // same size+mtime as the renamed version the worker last saw
    expect(statSync(idx()).mtimeMs).toBe(renamed.mtimeMs);
    expect(statSync(idx()).size).toBe(renamed.size);
    expect(await symbolNames(idx())).toContain('greet');
  });

  it('a BOM file survives apply then revert byte-for-byte', async () => {
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('export function greet(): void {}\r\n')]);
    writeFileSync(idx(), bytes);
    const p = await rename(idx(), 'greet', 'salute');
    await renameApply(deps, p.editId);
    await revertLastEdit(deps);
    expect(readFileSync(idx()).equals(bytes)).toBe(true);
  });

  it('a preview from another workspace cannot be staged into this workspace store', async () => {
    const p = await rename(idx(), 'greet', 'salute');
    const other = new EditStore('ws_2');
    expect(() => other.stage(p)).toThrowError(/belongs to workspace ws_1/);
  });

  it('commitEdit on an unknown editId is an error and writes nothing', async () => {
    const before = readFileSync(idx(), 'utf8');
    await expect(commitEdit(deps, 'nope')).rejects.toThrowError(/unknown editId/);
    expect(readFileSync(idx(), 'utf8')).toBe(before);
    expect(existsSync(idx())).toBe(true);
  });
});
