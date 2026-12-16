import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { join, resolve } from 'node:path';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import fs from 'node:fs';
import { buildProjects, physicalProgramSources, programSource } from '../src/compiler/project.js';
import { readFileSync } from 'node:fs';
import { hashContent } from '../src/core/hash.js';
import { resolveTypeScript } from '../src/compiler/resolve-typescript.js';
import { findImplementationsTool } from '../src/tools/find-implementations.js';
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


describe('library and declaration addresses across physical aliases', () => {
  let scratch: string;
  let real: string;
  let link: string;
  beforeAll(() => {
    scratch = mkdtempSync(resolve('test/fixtures/.tmp-junction-read-'));
    real = join(scratch, 'real');
    link = join(scratch, 'link');
    mkdirSync(join(real, 'node_modules'), { recursive: true });
    cpSync(resolve('test/fixtures/node_modules/typescript'), join(real, 'node_modules/typescript'), { recursive: true });
    cpSync(resolve('test/fixtures/libs/src'), join(real, 'src'), { recursive: true });
    cpSync(libsTsconfig, join(real, 'tsconfig.json'));
    symlinkSync(real, link, 'junction');
  });
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  it.each(['link', 'real'] as const)('readdresses exact returned lib paths when loaded through %s', async (root) => {
    rt.dispose();
    rt = new Runtime(createApplyIo);
    await rt.load(join(root === 'link' ? link : real, 'tsconfig.json'));
    const def = await gotoDefinitionTool.run(rt, { file: INDEX, line: 1, text: 'trim' }) as Grouped;
    const hit = libHit(def, 'trim');
    expect(hit.file).toBe('node_modules/typescript/lib/lib.es5.d.ts');
    // The link load consumes the exact returned relative address; the real load also exercises
    // an absolute alternate spelling while the program stores its physical target.
    const address = root === 'link' ? hit : { ...hit, file: join(link, hit.file) };
    const info = await symbolInfoTool.run(rt, address) as { name: string; queriedFileExternal?: true };
    expect(info.name).toBe('trim');
    expect(info.queriedFileExternal).toBeUndefined();
    const refs = await findReferencesTool.run(rt, address) as { total: number };
    expect(refs.total).toBeGreaterThan(0);
    const syms = await documentSymbolsTool.run(rt, { file: address.file }) as { total: number };
    expect(syms.total).toBeGreaterThan(0);
    const enc = await enclosingSymbolTool.run(rt, address) as { chain: unknown[] };
    expect(enc.chain.length).toBeGreaterThan(0);
    const tree = await getSyntaxTreeTool.run(rt, { file: address.file, line: address.line }) as { nodes: number };
    expect(tree.nodes).toBeGreaterThan(0);
    const again = await gotoDefinitionTool.run(rt, address) as Grouped;
    expect(libHit(again, 'trim').file).toBe(hit.file);
    await expect(renamePreviewTool.run(rt, { ...address, newName: 'strip' })).rejects.toThrow(/No registered project owns/);
    await expect(diagnosticDetailsTool.run(rt, { file: address.file, line: address.line, code: 2304 })).rejects.toThrow(/No registered project owns/);
  });

  it('keeps source lookup filesystem misses distinct from permission and cycle errors', () => {
    const [p] = buildProjects(resolveTypeScript(real).ts, join(real, 'tsconfig.json'));
    try {
      const program = p!.getProgram();
      const file = join(real, 'src/index.ts');
      const original = fs.realpathSync.native;
      const native = vi.spyOn(fs.realpathSync, 'native');
      try {
        native.mockImplementation(() => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); });
        expect(programSource(program, file)).toBe(program.getSourceFile(file));
        expect(native).not.toHaveBeenCalled();
        expect(() => programSource(program, join(link, 'src/index.ts'))).toThrow('denied');
        for (const code of ['ENOENT', 'ENOTDIR']) {
          native.mockImplementation(() => { throw Object.assign(new Error(code), { code }); });
          expect(programSource(program, join(link, 'missing.ts'))).toBeUndefined();
          expect(physicalProgramSources(program, join(link, 'missing.ts'))).toEqual([]);
          expect(() => p!.sourceFile(join(link, 'missing.ts'))).toThrow(/no source text/);
        }
        const unlisted = join(real, 'unlisted.ts');
        writeFileSync(unlisted, 'export const outside = 1;');
        const vanished = program.getSourceFiles()[0]!.fileName;
        native.mockImplementation((path) => {
          if (String(path) === vanished) throw Object.assign(new Error('gone'), { code: 'ENOENT' });
          return original(path);
        });
        expect(programSource(program, unlisted)).toBeUndefined();
        expect(physicalProgramSources(program, unlisted)).toEqual([]);
        native.mockImplementation((path) => {
          if (String(path) === vanished) throw Object.assign(new Error('member denied'), { code: 'EACCES' });
          return original(path);
        });
        expect(() => programSource(program, unlisted)).toThrow('member denied');
        native.mockImplementation(() => { throw Object.assign(new Error('cycle'), { code: 'ELOOP' }); });
        expect(() => programSource(program, join(link, 'src/index.ts'))).toThrow('cycle');
      } finally { native.mockRestore(); }
    } finally { p!.evict(); }
  });

  it('excludes the queried type from subtypes across program spellings at a usage site', async () => {
    const base = join(real, 'shared');
    mkdirSync(base);
    writeFileSync(join(base, 'base.ts'), 'export class Base {}\nexport const sample: Base = new Base();\nexport function leaf() { return 1; }\nexport function middle() { return leaf(); }\nexport function outer() { return middle(); }\nexport const Shared = class extends Base {};\n');
    symlinkSync(base, join(real, 'alias'), 'junction');
    writeFileSync(join(real, 'a.ts'), "import { Base } from './shared/base'; export const a = new Base();");
    writeFileSync(join(real, 'b.ts'), "import { Base } from './alias/base'; export class Derived extends Base {}\nexport const K = class extends Base {};\nexport class Deep extends K {}");
    for (const name of ['a', 'b']) writeFileSync(join(real, name + '.json'), JSON.stringify({ compilerOptions: { strict: true, target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler' }, files: [name + '.ts'] }));
    writeFileSync(join(real, 'solution.json'), JSON.stringify({ files: [], references: [{ path: './a.json' }, { path: './b.json' }] }));
    const ts = resolveTypeScript(real).ts;
    const projects = buildProjects(ts, join(real, 'solution.json'));
    try {
      const paths = projects.map(p => p.getProgram().getSourceFiles().find(sf => /[\/]base\.ts$/.test(sf.fileName))!.fileName);
      expect(paths[0]).not.toBe(paths[1]);
      expect(realpathSync(paths[0]!)).toBe(realpathSync(paths[1]!));
    } finally { for (const p of projects) p.evict(); }
    rt.dispose();
    rt = new Runtime(createApplyIo);
    await rt.load(join(real, 'solution.json'));
    const addr = { file: 'shared/base.ts', line: 2, text: 'Base', occurrence: 1 };
    const result = await typeHierarchyTool.run(rt, addr) as { subs: { name: string }[]; projects: string[] };
    expect(result.projects).toHaveLength(2);
    expect(result.subs.map(s => s.name)).toContain('Derived');
    expect(result.subs.map(s => s.name)).not.toContain('Base');
    expect(result.subs.map(s => s.name).sort()).toEqual(['Deep', 'Derived', 'K', 'Shared']);
    const capped = await typeHierarchyTool.run(rt, { ...addr, cap: 1 }) as { subs: unknown[]; subsTotal: number; subsOmitted: number; truncated: boolean };
    expect(capped.subs).toHaveLength(1);
    expect(capped).toMatchObject({ subsTotal: 4, subsOmitted: 3, truncated: true });

    const impl = await findImplementationsTool.run(rt, addr) as Grouped;
    expect(Object.values(impl.results).flat().some(h => h.text === 'Derived')).toBe(true);
    const call = await callersCalleesTool.run(rt, { file: 'alias/base.ts', line: 4, text: 'middle', direction: 'both' }) as { callers: Grouped; callees: Grouped };
    expect(Object.values(call.callers.results).flat().some(h => h.text === 'outer')).toBe(true);
    expect(Object.values(call.callees.results).flat().some(h => h.text === 'leaf')).toBe(true);
    const def = await gotoDefinitionTool.run(rt, addr) as Grouped;
    expect(Object.values(def.results).flat().some(h => h.text === 'Base')).toBe(true);
    // A first Program with BOTH names must still produce one physical edit group.
    writeFileSync(join(real, 'a.ts'), "import { Base as R } from './shared/base'; import { Base as L } from './alias/base'; export const a = [new R(), new L()];");
    // The same membership fan-out also serves rename for config-owned roots.
    writeFileSync(join(real, 'a.json'), JSON.stringify({ compilerOptions: { preserveSymlinks: true, strict: true, target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler' }, files: ['a.ts', 'shared/base.ts'] }));
    const duplicatePrograms = buildProjects(ts, join(real, 'solution.json'));
    const baseText = readFileSync(join(base, 'base.ts'), 'utf8');
    try {
      const members = duplicatePrograms[0]!.getProgram().getSourceFiles().filter(sf => sf.fileName.endsWith('/base.ts'));
      expect(members).toHaveLength(2);
      expect(members[0]!.fileName).not.toBe(members[1]!.fileName);
      expect(realpathSync(members[0]!.fileName)).toBe(realpathSync(members[1]!.fileName));
      expect(physicalProgramSources(duplicatePrograms[0]!.getProgram(), members[0]!.fileName)).toEqual(members);
      expect(physicalProgramSources(duplicatePrograms[0]!.getProgram(), members[1]!.fileName)).toEqual(members);
      const sibling = duplicatePrograms[1]!;
      const locations = sibling.getLanguageService().findRenameLocations(join(real, 'alias/base.ts'), baseText.indexOf('Base'), false, false, { providePrefixAndSuffixTextForRename: true });
      expect(locations!.some(loc => loc.fileName.endsWith('/alias/base.ts'))).toBe(true);
      expect(locations!.some(loc => loc.fileName.endsWith('/b.ts'))).toBe(true);
    } finally { for (const p of duplicatePrograms) p.evict(); }
    rt.dispose();
    rt = new Runtime(createApplyIo);
    const loaded = await rt.load(join(real, 'solution.json'));
    const originals = new Map(['shared/base.ts', 'a.ts', 'b.ts'].map(f => [realpathSync(join(real, f)), readFileSync(join(real, f), 'utf8')]));
    const preview = await rt.renamePreview({ workspaceId: loaded.workspaceId, file: join(real, 'shared/base.ts'), position: baseText.indexOf('Base'), newName: 'Renamed' });
    expect(preview.fileChanges).toHaveLength(3);
    expect(new Set(preview.fileChanges.map(fc => realpathSync(fc.fileName))).size).toBe(3);
    expect(Object.keys(preview.preconditions)).toHaveLength(3);
    expect(new Set(Object.keys(preview.preconditions).map(f => realpathSync(f))).size).toBe(3);
    for (const fc of preview.fileChanges) expect(preview.preconditions[fc.fileName]).toBe(hashContent(originals.get(realpathSync(fc.fileName))!));
    await rt.renameApply({ workspaceId: loaded.workspaceId, editId: preview.editId });
    for (const [file, before] of originals) expect(readFileSync(file, 'utf8')).toBe(before.replaceAll('Base', 'Renamed'));
  });
});
