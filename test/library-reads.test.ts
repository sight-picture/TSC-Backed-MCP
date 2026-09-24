import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { callersCalleesTool } from '../src/tools/callers-callees.js';
import { diagnosticDetailsTool } from '../src/tools/diagnostic-details.js';
import { documentSymbolsTool } from '../src/tools/document-symbols.js';
import { enclosingSymbolTool } from '../src/tools/enclosing-symbol.js';
import { findReferencesTool } from '../src/tools/find-references.js';
import { getSyntaxTreeTool } from '../src/tools/get-syntax-tree.js';
import { gotoDefinitionTool } from '../src/tools/goto-definition.js';
import { gotoTypeDefinitionTool } from '../src/tools/goto-type-definition.js';
import { renamePreviewTool } from '../src/tools/rename.js';
import { symbolInfoTool } from '../src/tools/symbol-info.js';
import { typeHierarchyTool } from '../src/tools/type-hierarchy.js';

// Every hit a read tool emits is valid input to the next read call, including hits in files no
// tsconfig lists: the compiler's lib `.d.ts` files. Those are answered by the program that contains
// them (flagged `queriedFileExternal`); rename and diagnostic_details stay owner-only.
const libsTsconfig = resolve('test/fixtures/libs/tsconfig.json');
const INDEX = 'src/index.ts';

type Hit = { line: number; text: string };
type Grouped = { results: Record<string, Hit[]> };
type Addr = { file: string; line: number; text: string };

let rt: Runtime;
beforeEach(async () => {
  rt = new Runtime(createApplyIo);
  await rt.load(libsTsconfig);
});
afterEach(() => rt.dispose());

/** The one hit a grouped answer holds in a lib `.d.ts`, as the next call's address. */
function libHit(r: Grouped, text: string): Addr {
  const found = Object.entries(r.results).flatMap(([file, hits]) => hits.map((h) => ({ file, line: h.line, text: h.text })));
  const lib = found.filter((h) => /\/lib\.[^/]*\.d\.ts$/.test(h.file) && h.text === text);
  expect(lib.length, JSON.stringify(found)).toBeGreaterThan(0);
  return lib[0]!;
}

/** Re-address a lib hit through the owner-less read tools: each answers, flagged external. */
async function readsAnswer(hit: Addr): Promise<void> {
  const info = (await symbolInfoTool.run(rt, hit)) as { name: string; queriedFileExternal?: true };
  expect(info.name).toBe(hit.text);
  expect(info.queriedFileExternal).toBe(true);

  const refs = (await findReferencesTool.run(rt, hit)) as { total: number; queriedFileExternal?: true };
  expect(refs.total).toBeGreaterThan(0);
  expect(refs.queriedFileExternal).toBe(true);

  const syms = (await documentSymbolsTool.run(rt, { file: hit.file })) as { total: number; queriedFileExternal?: true };
  expect(syms.total).toBeGreaterThan(0);
  expect(syms.queriedFileExternal).toBe(true);
}

describe('read tools answer library files their own hits point into', () => {
  it('goto_definition -> lib.*.d.ts -> symbol_info / find_references / document_symbols', async () => {
    const def = (await gotoDefinitionTool.run(rt, { file: INDEX, line: 1, text: 'trim' })) as Grouped;
    await readsAnswer(libHit(def, 'trim'));
  });

  it('goto_type_definition -> lib.*.d.ts is re-addressable', async () => {
    const def = (await gotoTypeDefinitionTool.run(rt, { file: INDEX, line: 6, text: 'failure' })) as Grouped;
    await readsAnswer(libHit(def, 'RangeError'));
  });

  it('type_hierarchy supers -> lib.*.d.ts is re-addressable, and type_hierarchy answers there too', async () => {
    const h = (await typeHierarchyTool.run(rt, { file: INDEX, line: 2, text: 'AppError' })) as {
      supers: { name: string; file: string; line: number; external?: true }[];
    };
    const sup = h.supers.find((s) => s.name === 'Error');
    expect(sup, JSON.stringify(h.supers)).toBeDefined();
    expect(sup!.external).toBe(true);
    const hit = { file: sup!.file, line: sup!.line, text: 'Error' };
    await readsAnswer(hit);
    const there = (await typeHierarchyTool.run(rt, hit)) as { queriedFileExternal?: true };
    expect(there.queriedFileExternal).toBe(true);
  });

  it('callers_callees callees -> lib.*.d.ts is re-addressable; enclosing_symbol and get_syntax_tree answer there', async () => {
    const c = (await callersCalleesTool.run(rt, { file: INDEX, line: 3, text: 'shout', direction: 'callees' })) as {
      callees: Grouped;
    };
    const hit = libHit(c.callees, 'toUpperCase');
    await readsAnswer(hit);
    const enc = (await enclosingSymbolTool.run(rt, hit)) as { queriedFileExternal?: true };
    expect(enc.queriedFileExternal).toBe(true);
    const tree = (await getSyntaxTreeTool.run(rt, { file: hit.file, line: hit.line })) as { queriedFileExternal?: true };
    expect(tree.queriedFileExternal).toBe(true);
  });

  it('rename_preview and diagnostic_details on a lib file stay owner-only (NoOwner)', async () => {
    const def = (await gotoDefinitionTool.run(rt, { file: INDEX, line: 1, text: 'trim' })) as Grouped;
    const hit = libHit(def, 'trim');
    await expect(renamePreviewTool.run(rt, { ...hit, newName: 'strip' })).rejects.toThrowError(/No registered project owns/);
    await expect(diagnosticDetailsTool.run(rt, { file: hit.file, line: hit.line, code: 2304 })).rejects.toThrowError(
      /No registered project owns/,
    );
  });

  it('a file no program contains still reports NoOwner', async () => {
    await expect(documentSymbolsTool.run(rt, { file: resolve('package.json') })).rejects.toThrowError(/No registered project owns/);
  });
});
