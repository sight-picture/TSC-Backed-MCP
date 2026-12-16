import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { EditStore, PreconditionDriftError } from '../src/host/edit-store.js';
import { Runtime } from '../src/host/runtime.js';
import { commitEditWithVerify, stagePreview, type ApplyDeps } from '../src/host/apply.js';
import { ReadOnlyViolationError } from '../src/core/read-only.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { resolveTypeScript } from '../src/compiler/resolve-typescript.js';
import { buildProjects } from '../src/compiler/project.js';
import { InvalidIdentifierError } from '../src/compiler/edits.js';
import { WorkerRemoteError } from '../src/host/supervisor.js';
import { normalizePath } from '../src/core/paths.js';

// Copies live under test/fixtures so `typescript` resolves from test/fixtures/node_modules.
let root: string;
// Everything goes through Runtime — the path the server actually takes (containment check included).
let rt: Runtime;
const W = 'ws_1';

beforeEach(async () => {
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-rn-'));
  cpSync(resolve('test/fixtures/flat'), root, { recursive: true });
  delete process.env.TS_MCP_READONLY;
  rt = new Runtime(createApplyIo);
  await rt.load(join(root, 'tsconfig.json'));
});
afterEach(() => {
  rt?.dispose();
  rmSync(root, { recursive: true, force: true });
  delete process.env.TS_MCP_READONLY;
});

const idx = () => join(root, 'src/index.ts');
const posOf = (file: string, needle: string) => readFileSync(file, 'utf8').indexOf(needle);
const rename = (file: string, needle: string, newName: string) =>
  rt.renamePreview({ workspaceId: W, file, position: posOf(file, needle), newName });

async function symbolNames(file: string): Promise<string[]> {
  const r = (await rt.supervisor.request(W, { kind: 'documentSymbols', file })) as { symbols: { name: string }[] };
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
    const r = await rt.renameApply({ workspaceId: W, editId: p.editId });
    expect(r.sequence).toBe(1);
    expect(r.files).toEqual([normalizePath(idx())]);
    expect(r.warnings).toEqual([]);
    const after = readFileSync(idx(), 'utf8');
    expect(after).toContain('export function salute(');
    expect(after).toContain("salute('world')");
    expect(after).not.toMatch(/\bgreet\b/);
    expect(after).toContain('greeting'); // an unrelated identifier that merely starts with the old name is untouched
  });

  it.each([
    ['field', '#p = 1; q = 2; read(x: C) { return this.#p + (#p in x ? 1 : 0); }'],
    ['static field', 'static #p = 1; static q = 2; static read() { return C.#p; }'],
    ['method', '#p() { return 1; } q = 2; read() { return this.#p(); }'],
    ['accessor', 'get #p() { return 1; } set #p(value: number) {} q = 2; read() { this.#p = 3; return this.#p; }'],
  ])('preserves privacy renaming a private %s from declaration and reference', async (_kind, members) => {
    const before = 'export class C { ' + members + ' }\n';
    for (const reference of [false, true]) {
      writeFileSync(idx(), before);
      await rt.supervisor.request(W, { kind: 'invalidate', fileNames: [normalizePath(idx())] });
      const position = reference ? before.lastIndexOf('#p') + 1 : before.indexOf('#p');
      const p = await rt.renamePreview({ workspaceId: W, file: idx(), position, newName: 'q' });
      expect(readFileSync(idx(), 'utf8')).toBe(before);
      await rt.renameApply({ workspaceId: W, editId: p.editId });
      expect(readFileSync(idx(), 'utf8')).toBe(before.replaceAll('#p', '#q'));
      const ts = resolveTypeScript(root).ts;
      const project = buildProjects(ts, join(root, 'tsconfig.json'))[0]!;
      try {
        const ls = project.getLanguageService();
        expect(ls.getSyntacticDiagnostics(normalizePath(idx()))).toEqual([]);
        expect(ls.getSemanticDiagnostics(normalizePath(idx()))).toEqual([]);
      } finally {
        project.evict();
      }
    }
  });

  it('refuses a private rename to its current bare name', async () => {
    const before = 'export class C { #p = 1; read() { return this.#p; } }\n';
    writeFileSync(idx(), before);
    await expect(rename(idx(), '#p', 'p')).rejects.toMatchObject({
      name: 'InvalidIdentifierError', code: 'InvalidIdentifier',
    });
    expect(readFileSync(idx(), 'utf8')).toBe(before);
  });

  it('preserves surrounding formatting exactly (including CRLF)', async () => {
    writeFileSync(idx(), 'export function greet( who : string ) : string {\r\n  return who;\r\n}\r\n');
    const p = await rename(idx(), 'greet', 'salute');
    await rt.renameApply({ workspaceId: W, editId: p.editId });
    expect(readFileSync(idx(), 'utf8')).toBe('export function salute( who : string ) : string {\r\n  return who;\r\n}\r\n');
  });

  it('a BOM+CRLF file renames without a drift refusal, lands on the right characters and keeps its BOM (A1)', async () => {
    const bytes = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('export function greet(who: string): string {\r\n  return who;\r\n}\r\nexport const g = greet("x");\r\n'),
    ]);
    writeFileSync(idx(), bytes);
    const p = await rename(idx(), 'greet', 'salute');
    await rt.renameApply({ workspaceId: W, editId: p.editId });
    const after = readFileSync(idx());
    expect(after.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true);
    expect(after.subarray(3).toString('utf8')).toBe(
      'export function salute(who: string): string {\r\n  return who;\r\n}\r\nexport const g = salute("x");\r\n',
    );
  });

  it('refuses to apply after the file drifts, changing nothing, and consumes the editId', async () => {
    const p = await rename(idx(), 'greet', 'salute');
    writeFileSync(idx(), '// clobbered by a peer\n');
    await expect(rt.renameApply({ workspaceId: W, editId: p.editId })).rejects.toThrowError(PreconditionDriftError);
    expect(readFileSync(idx(), 'utf8')).toBe('// clobbered by a peer\n');
    await expect(rt.renameApply({ workspaceId: W, editId: p.editId })).rejects.toThrowError(/unknown editId/);
  });

  it('TS_MCP_READONLY=1 refuses with a read-only error, touches nothing, and keeps the edit applicable afterwards', async () => {
    const p = await rename(idx(), 'greet', 'salute');
    const before = readFileSync(idx(), 'utf8');
    process.env.TS_MCP_READONLY = '1';
    await expect(rt.renameApply({ workspaceId: W, editId: p.editId })).rejects.toThrowError(ReadOnlyViolationError);
    expect(readFileSync(idx(), 'utf8')).toBe(before);
    delete process.env.TS_MCP_READONLY;
    await expect(rt.renameApply({ workspaceId: W, editId: p.editId })).resolves.toMatchObject({ sequence: 1 });
  });

  it('reports a non-renameable position cleanly instead of an empty edit set', async () => {
    await expect(rename(idx(), 'return', 'x')).rejects.toThrowError(/not renameable/i);
  });

  it('refuses a rename to the current name', async () => {
    await expect(rename(idx(), 'greet', 'greet')).rejects.toMatchObject({ name: 'InvalidIdentifierError', code: 'InvalidIdentifier' });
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
    // Worker errors cross IPC as WorkerRemoteError: the message keeps the `[ws] ...` prefix and the
    // class identity survives as `name` + a structured `code`.
    const e = (await rename(idx(), 'greet', bad).catch((x: unknown) => x)) as WorkerRemoteError;
    expect(e).toBeInstanceOf(WorkerRemoteError);
    expect(e.message).toBe(`[ws_1] ${new InvalidIdentifierError(bad, reason).message}`);
    expect(e.name).toBe('InvalidIdentifierError');
    expect(e.code).toBe('InvalidIdentifier');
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
      await expect(rt.renamePreview({ workspaceId: W, file: user, position: at, newName: 'renamed' })).rejects.toThrowError(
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
    await rt.renameApply({ workspaceId: W, editId: p.editId });
    expect(readFileSync(f, 'utf8')).toBe('export const renamed = 1;\nexport const o = { greet2: renamed };\n');
  });

  it('an importing file keeps compiling: the untouched local name is preserved via an alias', async () => {
    const other = join(root, 'src/other.ts');
    writeFileSync(other, "import { greet } from './index';\nexport const s: string = greet('a');\n");
    const p = await rename(idx(), 'greet', 'salute');
    expect(p.affectedFiles.length).toBe(2);
    await rt.renameApply({ workspaceId: W, editId: p.editId });
    // Semantic check with a fresh in-process compiler: no diagnostics anywhere after the rename.
    const ts = resolveTypeScript(root).ts;
    const project = buildProjects(ts, join(root, 'tsconfig.json'))[0]!;
    for (const f of [idx(), other]) {
      expect(project.getLanguageService().getSemanticDiagnostics(normalizePath(f))).toEqual([]);
    }
    expect(readFileSync(other, 'utf8')).toContain('salute');
  });

  it(
    'a cheap concurrent request resolves before a multi-file rename preview finishes its diagnostics pass ' +
      '(proves the worker yields mid-pass instead of blocking the IPC handler to completion; resolution order, not wall-clock timing, is the assertion)',
    async () => {
      const other = join(root, 'src/other.ts');
      writeFileSync(other, "import { greet } from './index';\nexport const s: string = greet('a');\n");
      const order: string[] = [];
      // Fire both requests back-to-back, in the same synchronous turn, before either can reply:
      // the rename's diagnostics pass now touches 2 files (index.ts + other.ts), giving the
      // per-file yield in diagnosticsByOwner two chances to let the queued 'ping' interleave.
      const renamePromise = rename(idx(), 'greet', 'salute').then((p) => {
        order.push('rename');
        return p;
      });
      const pingPromise = rt.supervisor.request(W, { kind: 'ping' }).then((r) => {
        order.push('ping');
        return r;
      });
      await Promise.all([renamePromise, pingPromise]);
      // Before the fix, `handle`/`diagnosticsByOwner` ran fully synchronously: a queued 'ping'
      // could not even be dispatched until the rename's IPC handler returned, so 'rename' would
      // always resolve first. The yield makes 'ping' win the race deterministically.
      expect(order).toEqual(['ping', 'rename']);
    },
  );

  it(
    'a reload landing mid-diagnostics-pass is honored for the file diagnosed after the yield, ' +
      'not served from a project captured before the pass started (reentrancy regression for the mid-loop yield)',
    async () => {
      const middle = join(root, 'src/middle.ts');
      const other = join(root, 'src/other.ts');
      // `unused` is a genuinely local (non-exported) binding: invisible to TS6133 unless
      // noUnusedLocals is on, so it is a clean probe for "which compilerOptions were in effect".
      writeFileSync(middle, 'export const mid = 1;\n');
      writeFileSync(other, 'export function f(): number {\n  const unused = 1;\n  return 2;\n}\n');
      const files = [idx(), middle, other]; // 3 files -> 2 yields, widening 'reload's landing window

      // Baseline: noUnusedLocals is not yet set, so other.ts reports nothing.
      const before = (await rt.supervisor.request(W, { kind: 'diagnostics', fileNames: files })) as {
        diagnostics: { file: string; code: number }[];
      };
      expect(before.diagnostics.filter((d) => d.file === normalizePath(other))).toEqual([]);

      // Flip a compiler option that changes what counts as an error, then fire 'reload' in the same
      // synchronous turn as a fresh diagnostics pass over the same files — mirrors the 'ping' race
      // above, but proves effect (fresh project used for a later file), not just resolution order.
      const tsconfigPath = join(root, 'tsconfig.json');
      const cfg = JSON.parse(readFileSync(tsconfigPath, 'utf8'));
      cfg.compilerOptions.noUnusedLocals = true;
      writeFileSync(tsconfigPath, JSON.stringify(cfg));

      const diagnosticsPromise = rt.supervisor.request(W, { kind: 'diagnostics', fileNames: files }) as Promise<{
        diagnostics: { file: string; code: number }[];
      }>;
      const reloadPromise = rt.supervisor.request(W, { kind: 'reload' });
      const [after] = await Promise.all([diagnosticsPromise, reloadPromise]);

      // other.ts is diagnosed last, after 2 yields: if the loop had kept resolving owners against
      // a project snapshot captured before 'reload' landed (the stale-read this test guards
      // against), noUnusedLocals would still read false for this pass and TS6133 would never
      // appear. Seeing it here proves a later iteration rebuilt against the reloaded project, not
      // a project reference held from before the loop started.
      expect(after.diagnostics.some((d) => d.file === normalizePath(other) && d.code === 6133)).toBe(true);
    },
  );

  // Integer seconds are exactly representable, so a pinned mtime is reproducible bit-for-bit
  // (restoring a fractional mtimeMs from statSync is not).
  const PINNED_S = 1_700_000_000;
  const pin = (f: string) => utimesSync(f, PINNED_S, PINNED_S);

  it('after apply the worker sees the new text even when size AND mtime are unchanged (invalidate seam, A2)', async () => {
    pin(idx());
    const before = statSync(idx());
    expect(await symbolNames(idx())).toContain('greet'); // materialize + cache the old snapshot
    const p = await rename(idx(), 'greet', 'hello'); // same length: 5 -> 5
    await rt.renameApply({ workspaceId: W, editId: p.editId });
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
    await rt.renameApply({ workspaceId: W, editId: p.editId });
    pin(idx());
    const renamed = statSync(idx());
    expect(await symbolNames(idx())).toContain('hello');
    const r = await rt.revertLast({ workspaceId: W });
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
    await rt.renameApply({ workspaceId: W, editId: p.editId });
    await rt.revertLast({ workspaceId: W });
    expect(readFileSync(idx()).equals(bytes)).toBe(true);
  });

  it('a preview from another workspace cannot be staged into this workspace store', async () => {
    const p = await rename(idx(), 'greet', 'salute');
    const other = new EditStore('ws_2');
    expect(() => other.stage(p)).toThrowError(/belongs to workspace ws_1/);
  });

  it('commitEdit on an unknown editId is an error and writes nothing', async () => {
    const before = readFileSync(idx(), 'utf8');
    await expect(rt.renameApply({ workspaceId: W, editId: 'nope' })).rejects.toThrowError(/unknown editId/);
    expect(readFileSync(idx(), 'utf8')).toBe(before);
    expect(existsSync(idx())).toBe(true);
  });

  describe('apply_with_verify', () => {
    it('a clean rename stays applied (reverted: false)', async () => {
      const p = await rename(idx(), 'greet', 'salute');
      const r = await rt.renameApplyWithVerify({ workspaceId: W, editId: p.editId });
      expect(r.reverted).toBe(false);
      expect(r.addedDiagnostics).toBeUndefined();
      expect(readFileSync(idx(), 'utf8')).toContain('export function salute(');
    });

    it('a rename that introduces a new diagnostic is reverted and reported as a no-op', async () => {
      const before = readFileSync(idx(), 'utf8');
      const p = await rename(idx(), 'greet', 'greeting'); // collides with the existing `greeting` binding
      const r = await rt.renameApplyWithVerify({ workspaceId: W, editId: p.editId });
      expect(r.reverted).toBe(true);
      expect(r.addedDiagnostics?.length).toBeGreaterThan(0);
      expect(r.addedDiagnostics?.some((d) => /duplicate identifier|redeclare/i.test(d.message))).toBe(true);
      expect(readFileSync(idx(), 'utf8')).toBe(before); // reverted back to the pre-rename bytes
      expect(await symbolNames(idx())).toContain('greet'); // the worker was told about the revert too
    });

    it('a diagnosticsDelta that could not be computed is never auto-reverted (edit stays applied, with a warning)', async () => {
      const p = await rename(idx(), 'greet', 'salute');
      const flaky = {
        request: (id: string, req: Record<string, unknown>) =>
          req.kind === 'diagnostics' ? Promise.reject(new Error('worker went away')) : rt.supervisor.request(id, req),
      };
      const store = new EditStore(W);
      stagePreview({ workspaceId: W, supervisor: flaky as never, store, io: createApplyIo(root) }, p);
      const deps: ApplyDeps = { workspaceId: W, supervisor: flaky as never, store, io: createApplyIo(root) };
      const r = await commitEditWithVerify(deps, p.editId);
      expect(r.reverted).toBe(false);
      expect(readFileSync(idx(), 'utf8')).toContain('export function salute(');
      expect(r.warnings.join(' ')).toMatch(/skipping verification/i);
    });
  });
});
