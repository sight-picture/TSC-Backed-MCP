import { describe, expect, it } from 'vitest';
import vitestConfig from '../../vitest.config.js';
import { SPINE_TOOLS } from '../../src/tools/catalog.js';
import {
  discoverTools,
  hasNumericSyntaxKind,
  importsFileWriter,
  importsTypescriptStatically,
  reExportsFileWriter,
  srcFiles,
  stripComments,
  usesChildProcessApi,
  usesFsWriteApi,
  usesInjectedWriteHandle,
} from './scan.js';

const files = srcFiles();

describe('scanner sanity: the rules see real violations (a guard never seen to fail is not a guard)', () => {
  it.each([
    "import ts from 'typescript';",
    "import * as ts from \"typescript\";",
    "import type { Program } from 'typescript';",
    "import { a,\n  b } from 'typescript/lib/tsserverlibrary';",
    "import 'typescript';",
    "import ts = require('typescript');",
    "const ts = require('typescript');",
    "const ts = await import('typescript');",
    "export * from 'typescript';",
    "export { createProgram } from 'typescript';",
  ])('flags %j as a static typescript import', (src) => {
    expect(importsTypescriptStatically(stripComments(src))).toBe(true);
  });

  it.each([
    "import { createRequire } from 'node:module';",
    "const p = require.resolve('typescript', { paths: [dir] });",
    "// import ts from 'typescript';",
    "const s = 'typescript is great';",
    "import x from './typescript-adapter.js';",
  ])('does not flag %j', (src) => {
    expect(importsTypescriptStatically(stripComments(src))).toBe(false);
  });

  it.each([
    'if (n.kind === 263) {}',
    'if (263 === node.kind) {}',
    'const k = ts.SyntaxKind[263];',
    'while (x.kind !== 80) {}',
  ])('flags numeric SyntaxKind use: %j', (src) => {
    expect(hasNumericSyntaxKind(src)).toBe(true);
  });

  it.each(["if (n.kind === ts.SyntaxKind.Identifier) {}", "switch (req.kind) { case 'ping': }", 'const kind = 3;'])(
    'does not flag %j',
    (src) => {
      expect(hasNumericSyntaxKind(src)).toBe(false);
    },
  );

  it.each([
    "import { FileWriter } from '../host/file-writer.js';",
    "import { FileWriter } from './file-writer';",
    "const m = await import('./file-writer.js');",
    "import { FileWriter } from '../host/file-writer.ts';", // an explicit .ts extension
    "import { FileWriter } from '../host/file-writer.mts';",
    "const { FileWriter } = require('../host/file-writer');",
    "import fw = require('./file-writer.js');",
  ])('flags a FileWriter import: %j', (src) => {
    expect(importsFileWriter(src)).toBe(true);
  });

  it.each(["import { x } from './file-writer-utils.js';", "import { x } from './my-file-writers';"])(
    'does not flag an unrelated module name: %j',
    (src) => {
      expect(importsFileWriter(src)).toBe(false);
    },
  );

  it.each([
    "import { writeFileSync } from 'node:fs';",
    "import { readFileSync, rmSync } from 'node:fs';",
    "import * as fs from 'node:fs';\nfs.writeFileSync(p, x);",
    "import fs from 'fs';\nfs.appendFile(p, x, cb);",
    "import { promises as fs } from 'node:fs';\nawait fs.writeFile(p, x);",
    "import { writeFile } from 'node:fs/promises';",
    "const fs = require('node:fs');\nfs.unlinkSync(p);",
    // aliased bindings of the fs module (the alias is arbitrary, so it cannot be a name list)
    "import * as nodeFs from 'node:fs';\nnodeFs.writeFileSync(p, x);",
    "import nodeFs from 'fs';\nnodeFs.rmSync(p);",
    "import * as F from 'node:fs';\nF.promises.writeFile(p, x);",
    "import { promises as p } from 'node:fs';\nawait p.unlink(x);",
    "import fsx = require('node:fs');\nfsx.writeFileSync(p, x);",
    "const nfs = require('node:fs');\nnfs.mkdirSync(d);",
    // no binding at all: the call is made on the require()/import() result
    "require('node:fs').writeFileSync(p, x);",
    "(await import('node:fs/promises')).writeFile(p, x);",
    // destructured out of the module or out of a binding
    "const { writeFileSync } = require('node:fs');",
    "const { writeFile } = await import('node:fs/promises');",
    "import { promises } from 'node:fs';\nconst { writeFile } = promises;",
    // open may write depending on flags, so it is treated as a write API
    "import { openSync } from 'node:fs';",
    "import * as fs from 'node:fs';\nfs.openSync(p, 'w');",
    "import { promises as fsp } from 'node:fs';\nawait fsp.open(p, 'w');",
  ])('flags an fs write API: %j', (src) => {
    expect(usesFsWriteApi(src)).toBe(true);
  });

  it.each([
    "import { readFileSync, statSync, existsSync } from 'node:fs';",
    "import * as fs from 'node:fs';\nfs.realpathSync.native(p);",
    "import { writeFileSync } from './my-fake-module.js';",
    'const writeFileSync = 1;',
    "import * as nodeFs from 'node:fs';\nnodeFs.readFileSync(p);",
    "import { readFileSync } from 'node:fs';\nconst other = { writeFileSync() {} };\nother.writeFileSync();",
    "require('node:fs').readFileSync(p);",
    "const { readFileSync } = require('node:fs');",
  ])('does not flag %j', (src) => {
    expect(usesFsWriteApi(src)).toBe(false);
  });

  it.each([
    "export { FileWriter } from '../host/file-writer.js';",
    "export * from './file-writer.js';",
    'export { FileWriter as W } from "../host/file-writer";',
    "export type { FileWriter } from '../host/file-writer.ts';",
    "export import fw = require('./file-writer.js');",
  ])('flags a FileWriter re-export (an allowed importer turned into a barrel): %j', (src) => {
    expect(reExportsFileWriter(src)).toBe(true);
    // a re-export is also an import of the module, so the importer allow-list still sees it
    expect(importsFileWriter(src)).toBe(true);
  });

  it.each([
    "import { FileWriter } from '../host/file-writer.js';",
    "export { createApplyIo } from './apply-io.js';",
    "export * from './file-writer-utils.js';",
  ])('does not flag %j as a FileWriter re-export', (src) => {
    expect(reExportsFileWriter(src)).toBe(false);
  });

  it.each([
    "import { execSync } from 'node:child_process';",
    "import { fork } from 'node:child_process';",
    "import * as cp from 'node:child_process';\ncp.execFileSync('sh', args);",
    "import * as proc from 'child_process';\nproc.spawn('sh', args);",
    "import cp from 'node:child_process';\ncp.exec(cmd, cb);",
    "import cpx = require('node:child_process');\ncpx.execSync(cmd);",
    "const cpm = require('node:child_process');\ncpm.spawnSync('sh', args);",
    "require('node:child_process').execSync(cmd);",
    "(await import('node:child_process')).execFile(bin, args, cb);",
    "const { execSync } = require('child_process');",
    "const { spawn } = await import('node:child_process');",
    "import * as cpn from 'node:child_process';\nconst { execFile } = cpn;",
  ])('flags shelling out: %j', (src) => {
    expect(usesChildProcessApi(stripComments(src))).toBe(true);
  });

  it.each([
    "import { readFileSync } from 'node:fs';",
    "// import { execSync } from 'node:child_process';",
    "const s = 'child_process is not imported here';",
    "import { exec } from './my-task-runner.js';",
    "import * as cp from 'node:child_process';\ncp.ChildProcess;", // the type, not a spawn call
  ])('does not flag %j as shelling out', (src) => {
    expect(usesChildProcessApi(stripComments(src))).toBe(false);
  });

  it.each([
    'async function f(fh: FileHandle) { await fh.write(buf); }',
    'function f(out: WriteStream) { out.write(chunk); }',
    'class C { private fh!: FileHandle; save() { this.fh.writeFile(x); } }',
    'constructor(private readonly sink: WriteStream) {}\nrun() { this.sink.write(x); }',
    'const h: import("node:fs/promises").FileHandle = io.handle;\nawait h.truncate(0);',
    'const h = io.grab() as FileHandle;\nawait h.writev(bufs);',
    'function f(fh?: FileHandle) { fh.write(buf); }',
    // local alias, alias of an alias, multi-line union alias, interface extension
    'type Sink = FileHandle; function f(s: Sink) { s.write(b); }',
    'type A = WriteStream;\ntype B = A;\nfunction f(out: B) { out.write(x); }',
    'type Sink =\n  | FileHandle\n  | Buffer;\nfunction f(s: Sink) { s.write(b); }',
    'interface Sink extends WriteStream {}\nfunction f(s: Sink) { s.write(b); }',
    // a generic argument binds the container; the write is reached through a lookup chain
    'const m: Map<string, FileHandle> = new Map();\nawait m.get(k)!.write(b);',
    'const hs: Array<FileHandle> = [];\nawait hs[0].truncate(0);',
    'function f(a: string, m: Map<string, WriteStream>) { m.get(a)?.write(x); }',
  ])('flags a write through an injected handle, with no fs import in the module: %j', (src) => {
    expect(usesFsWriteApi(stripComments(src))).toBe(false); // the existing rule is blind to it
    expect(usesInjectedWriteHandle(stripComments(src))).toBe(true);
  });

  it.each([
    'async function f(fh: FileHandle) { const b = await fh.read(buf); }',
    'function f(src: ReadStream) { src.pipe(dest); }',
    'const io: EditIo = deps.io;\nio.write(file, text);', // EditIo is the sanctioned seam, not a raw handle
    'function f(fh: FileHandle) { return fh.close(); }',
    'const name = "WriteStream";',
    // an alias to a non-handle type, and a container of a read-only type or read-only use
    'type Sink = EditIo; function f(s: Sink) { s.write(b); }',
    'const m: Map<string, ReadStream> = new Map();\nm.get(k)!.write(b);',
    'const m: Map<string, FileHandle> = new Map();\nawait m.get(k)!.read(buf);\nawait m.get(k)!.close();',
    // a comma outside `<>` still ends the annotation: `m` is not bound by `fh`'s type
    'function f(fh: FileHandle, m: Map<string, EditIo>) { m.get(k)!.write(b); }',
  ])('does not flag %j as an injected-handle write', (src) => {
    expect(usesInjectedWriteHandle(stripComments(src))).toBe(false);
  });

  it('discovers a tool declared outside src/tools (discovery is by shape, not by directory)', () => {
    const src = "export const rogue = { name: 'rogue_apply', readOnly: true };";
    expect(discoverTools('src/host/rogue.ts', src)).toEqual([{ file: 'src/host/rogue.ts', name: 'rogue_apply', readOnly: true }]);
  });

  it('discovers tool declarations and their readOnly flag', () => {
    const src = "export const a = { name: 'foo_apply', readOnly: false, x: 1 };\nexport const b = { name: 'bar', readOnly: true } as const;";
    expect(discoverTools('x.ts', src)).toEqual([
      { file: 'x.ts', name: 'foo_apply', readOnly: false },
      { file: 'x.ts', name: 'bar', readOnly: true },
    ]);
  });
});

describe('structural: the compiler is only loaded dynamically from the workspace', () => {
  it('no source file statically imports, requires or dynamically imports the literal "typescript" module', () => {
    const offenders = files.filter((f) => importsTypescriptStatically(f.code)).map((f) => f.file);
    expect(offenders).toEqual([]);
  });

  it('no source compares a node kind to a numeric literal (kinds drift between TypeScript versions)', () => {
    expect(files.filter((f) => hasNumericSyntaxKind(f.code)).map((f) => f.file)).toEqual([]);
  });

  it('the scan is not vacuous: it covers the modules this guard exists for', () => {
    const names = files.map((f) => f.file);
    for (const must of ['src/compiler/resolve-typescript.ts', 'src/compiler/project.ts', 'src/worker/handlers.ts']) {
      expect(names).toContain(must);
    }
  });
});

describe('structural: FileWriter is the only write chokepoint', () => {
  // The only modules allowed to import FileWriter. tools/apply-io.ts is the single seam through
  // which the tool layer obtains an EditIo; host/apply.ts and edit-store.ts receive it injected.
  const ALLOWED_IMPORTERS = ['src/host/file-writer.ts', 'src/tools/apply-io.ts'];

  it('only permitted modules import FileWriter', () => {
    const importers = files.filter((f) => importsFileWriter(f.code)).map((f) => f.file);
    expect(importers.filter((f) => !ALLOWED_IMPORTERS.includes(f))).toEqual([]);
    // ... and the allow-list is not stale: each allowed importer really imports it.
    expect(importers).toContain('src/tools/apply-io.ts');
  });

  // file-writer.ts and undo-store.ts are the two documented exemptions, for disjoint targets:
  // file-writer.ts is the sole writer to a WORKSPACE tree (its diskHasBom also opens read-only;
  // `open`/`openSync` count as write APIs because the flags are not decidable from text).
  // undo-store.ts persists undo state to the session scratchpad (TS_MCP_STATE_DIR, default
  // os.tmpdir()/tsc-mcp-undo[-<uid>] on POSIX) — a target outside every workspace root, never derived from one, so
  // the invariant this guard actually protects (nothing writes into a loaded workspace except
  // FileWriter) still holds by construction.
  // core/read-handle.ts is the third, read-only exemption: it trips the scanner only because
  // `openSync` is undecidable from text, so the next test pins that it opens with the literal 'r'.
  it('no module other than file-writer.ts, undo-store.ts or core/read-handle.ts uses a node:fs write API', () => {
    const offenders = files.filter((f) => usesFsWriteApi(f.code)).map((f) => f.file);
    expect(offenders.sort()).toEqual(['src/core/read-handle.ts', 'src/host/file-writer.ts', 'src/host/undo-store.ts']);
  });

  it("core/read-handle.ts opens only with the literal 'r' flag and never writes", () => {
    const code = files.find((f) => f.file === 'src/core/read-handle.ts')!.code;
    const opens = [...code.matchAll(/\bopenSync\(([^)]*)\)/g)].map((m) => m[1]!.trim());
    expect(opens).toEqual(["path, 'r'"]);
    expect(code).not.toMatch(/\b(?:writeFile|appendFile|write|writeSync|truncate|ftruncate|unlink|rename|rm)\w*\s*\(/);
  });

  // An allow-listed importer that re-exports FileWriter stops being a chokepoint and becomes a
  // barrel: every module could then reach the writer through `./apply-io.js`, a specifier no rule
  // here keys on. The allow-list is only meaningful while the import graph fans IN to it.
  it('no module re-exports FileWriter (an allowed importer must stay a chokepoint, not a barrel)', () => {
    expect(files.filter((f) => reExportsFileWriter(f.code)).map((f) => f.file)).toEqual([]);
  });

  // The fs rules all short-circuit unless the module names an `fs` specifier, so a handle or
  // stream received by injection would slip past every one of them.
  it('no module writes through an injected FileHandle or WriteStream', () => {
    expect(files.filter((f) => usesInjectedWriteHandle(f.code)).map((f) => f.file)).toEqual([]);
  });
});

describe('structural: nothing shells out', () => {
  // A spawned process can write anywhere, and the fs rules cannot see it do so. supervisor.ts is
  // the one documented exemption: it forks the WORKER (src/host/supervisor.ts:36 explains why
  // child_process.fork and not worker_threads — the worker must be killable and heap-isolated).
  // It passes no command and no shell; the forked module is this package's own worker entry.
  const ALLOWED_SPAWNERS = ['src/host/supervisor.ts'];

  it('no module other than the worker supervisor touches node:child_process', () => {
    const spawners = files.filter((f) => usesChildProcessApi(f.code)).map((f) => f.file);
    expect(spawners.filter((f) => !ALLOWED_SPAWNERS.includes(f))).toEqual([]);
    // ... and the exemption is not stale: the supervisor really does fork.
    expect(spawners).toContain('src/host/supervisor.ts');
  });
});

describe('structural: read-only annotations', () => {
  // ALL of src, not just src/tools: a tool declared anywhere must still be seen by these rules.
  const tools = files.flatMap((f) => discoverTools(f.file, f.code));

  it('discovers the shipped tools (the guard is not vacuous)', () => {
    const names = tools.map((t) => t.name);
    for (const n of ['server_info', 'document_symbols', 'find_references', 'goto_definition', 'rename_preview', 'rename_apply']) {
      expect(names).toContain(n);
    }
  });

  // Every other test in this block reads the SAME literal `name: '...'` shape it validates, on
  // both sides of the comparison — so a descriptor built by a helper (`makeTool('foo_apply')`)
  // is absent from both and every assertion here passes vacuously about it. Reconciling the text
  // scan against the live catalog is what makes that impossible: a tool that ships must be a tool
  // these rules can see.
  it('every registered tool is visible to the text scan, with the same readOnly value', () => {
    const scanned = new Map(tools.map((t) => [t.name, t.readOnly]));
    expect(SPINE_TOOLS.map((t) => t.name).filter((n) => !scanned.has(n))).toEqual([]);
    expect(SPINE_TOOLS.filter((t) => scanned.get(t.name) !== t.readOnly).map((t) => t.name)).toEqual([]);
  });

  it('every file in src that declares tools declares readOnly explicitly on each', () => {
    for (const f of files) {
      const declared = [...f.code.matchAll(/\bname:\s*['"]([a-z0-9_]+)['"]/g)].map((m) => m[1]);
      const withFlag = discoverTools(f.file, f.code).map((t) => t.name);
      expect(withFlag.sort(), f.file).toEqual(declared.sort());
    }
  });

  // A writer name ends in `_apply` (rename_apply), starts with `apply_` (apply_with_verify — an
  // apply that also verifies, not a plain rename), or starts with `revert_`.
  const isWriterName = (n: string) => n.endsWith('_apply') || n.startsWith('apply_') || n.startsWith('revert_');

  it('only *_apply, apply_* and revert_* tools are non-read-only', () => {
    const writers = tools.filter((t) => !t.readOnly).map((t) => t.name);
    expect(writers.filter((n) => !isWriterName(n))).toEqual([]);
    expect(writers).toContain('rename_apply');
  });

  it('every *_apply / apply_* / revert_* tool is non-read-only (an apply tool marked read-only would be offered in read-only mode)', () => {
    const mislabelled = tools.filter((t) => isWriterName(t.name) && t.readOnly);
    expect(mislabelled).toEqual([]);
  });

  it('*_preview tools are read-only', () => {
    expect(tools.filter((t) => t.name.endsWith('_preview') && !t.readOnly)).toEqual([]);
  });
});

describe('suite concurrency contract', () => {
  // The shared Windows host admits 4 validation jobs at once; uncapped, each run forked about one worker
  // per thread and three concurrent runs pushed tests past their time limits.
  it('vitest.config.ts caps one run at 6 fork workers', () => {
    expect(vitestConfig.test?.maxWorkers).toBeGreaterThanOrEqual(1);
    expect(vitestConfig.test?.maxWorkers).toBeLessThanOrEqual(6);
  });
});
