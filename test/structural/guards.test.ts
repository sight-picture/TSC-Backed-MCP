import { describe, expect, it } from 'vitest';
import {
  discoverTools,
  hasNumericSyntaxKind,
  importsFileWriter,
  importsTypescriptStatically,
  srcFiles,
  stripComments,
  usesFsWriteApi,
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
  // os.tmpdir()/tsc-mcp-undo) — a target outside every workspace root, never derived from one, so
  // the invariant this guard actually protects (nothing writes into a loaded workspace except
  // FileWriter) still holds by construction.
  it('no module other than file-writer.ts or undo-store.ts uses a node:fs write API', () => {
    const offenders = files.filter((f) => usesFsWriteApi(f.code)).map((f) => f.file);
    expect(offenders.sort()).toEqual(['src/host/file-writer.ts', 'src/host/undo-store.ts']);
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
