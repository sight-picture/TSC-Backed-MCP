import { afterEach, describe, expect, it, vi } from 'vitest';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { diagnosticDetailsTool } from '../src/tools/diagnostic-details.js';

import { handle } from '../src/worker/handlers.js';
import { DIAGNOSTICS_HANDLERS } from '../src/worker/handlers/diagnostics.js';
import { initState, projectsOf, ownerOf } from '../src/worker/context.js';
import type { TsDiagnostic } from '../src/compiler/ts-types.js';
import { normalizePath } from '../src/core/paths.js';

let sup: Supervisor;
let rt: Runtime | undefined;
const scratch: string[] = [];
afterEach(() => {
  sup?.killAll();
  rt?.dispose();
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

// A scratch copy of the oop fixture plus a file with a spelling mistake (which HAS a code fix),
// a line with two same-code diagnostics, and a missing property (which carries related information).
function workspace(): string {
  const dir = mkdtempSync(join(resolve('test/fixtures'), '.tmp-details-'));
  scratch.push(dir);
  cpSync(resolve('test/fixtures/oop'), dir, { recursive: true, filter: (s) => !s.includes('node_modules') });
  writeFileSync(join(dir, 'src/typo.ts'), 'export const greeting = 1;\nexport const y = greetin;\nexport const w = [nope1, nope2];\n');
  writeFileSync(join(dir, 'src/missing.ts'), 'type P = { x: number };\nexport const p: P = {};\n');
  return dir;
}

type Details = {
  diagnostic: { line: number; character: number; code: number; severity: string; message: string };
  fixes: { fixName: string; fixId?: string; description: string }[];
  related?: { file?: string; line?: number; message: string }[];
  relatedOmitted?: number;
  matches?: number;
};

async function fail(p: Promise<unknown>): Promise<WorkerRemoteError> {
  return (await p.catch((e: unknown) => e)) as WorkerRemoteError;
}

// Paths are compared by pathKey, never by raw string (core/paths.ts): on a case-insensitive file
// system a case-variant spelling of the file must find the diagnostic project_diagnostics reported.
describe.skipIf(process.platform !== 'win32')('diagnosticDetails with a case-variant path (win32)', () => {
  it('finds the diagnostic, not a NoDiagnostic denial', async () => {
    const dir = workspace();
    sup = new Supervisor();
    await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
    const variant = join(dir, 'src/typo.ts').toUpperCase().replace(/\.TS$/, '.ts');
    const r = (await sup.request('ws_1', { kind: 'diagnosticDetails', file: variant, line: 2, code: 2552 })) as Details;
    expect(r.diagnostic).toMatchObject({ line: 2, code: 2552 });
  });
});

describe('diagnosticDetails', () => {
  it('lists the available code fixes for a diagnostic found by file, line and code', async () => {
    const dir = workspace();
    sup = new Supervisor();
    await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
    const r = (await sup.request('ws_1', { kind: 'diagnosticDetails', file: join(dir, 'src/typo.ts'), line: 2, code: 2552 })) as Details;
    expect(r.diagnostic).toMatchObject({ line: 2, code: 2552, severity: 'error' });
    expect(r.diagnostic.message).toMatch(/greetin/);
    expect(r.fixes.map((f) => f.fixName)).toEqual(['spelling']);
    expect(r.fixes[0]).toMatchObject({ actionId: expect.any(String) });
    expect(r.fixes[0]!.description).toBe("Change spelling to 'greeting'");
    expect(r.matches).toBeUndefined();
  });

  it('a diagnostic with no available fix answers an empty list, not an error', async () => {
    const dir = workspace();
    sup = new Supervisor();
    await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
    const r = (await sup.request('ws_1', { kind: 'diagnosticDetails', file: join(dir, 'src/bad.ts'), line: 1, code: 2322 })) as Details;
    expect(r.diagnostic.code).toBe(2322);
    expect(r.fixes).toEqual([]);
  });

  it('no such diagnostic on that line is NoDiagnostic, listing the codes that ARE on the line', async () => {
    const dir = workspace();
    sup = new Supervisor();
    await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
    const err = await fail(sup.request('ws_1', { kind: 'diagnosticDetails', file: join(dir, 'src/bad.ts'), line: 1, code: 9999 }));
    expect(err.code).toBe('NoDiagnostic');
    expect(err.message).toMatch(/2322/);
  });

  it('a line outside the file is LineOutOfRange, not NoDiagnostic', async () => {
    const dir = workspace();
    sup = new Supervisor();
    await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
    const err = await fail(sup.request('ws_1', { kind: 'diagnosticDetails', file: join(dir, 'src/typo.ts'), line: 99, code: 2552 }));
    expect(err.code).toBe('LineOutOfRange');
  });

  it('non-integer line or code is InvalidArgument', async () => {
    const dir = workspace();
    sup = new Supervisor();
    await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
    const err = await fail(sup.request('ws_1', { kind: 'diagnosticDetails', file: join(dir, 'src/typo.ts'), line: 2, code: 'x' }));
    expect(err.code).toBe('InvalidArgument');
  });

  it('several same-code diagnostics on a line: leftmost by default with a count, `text` picks one, an unmatched `text` is an error', async () => {
    const dir = workspace();
    sup = new Supervisor();
    await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
    const file = join(dir, 'src/typo.ts');
    const first = (await sup.request('ws_1', { kind: 'diagnosticDetails', file, line: 3, code: 2304 })) as Details;
    expect(first.matches).toBe(2);
    expect(first.diagnostic.message).toMatch(/nope1/);
    const second = (await sup.request('ws_1', { kind: 'diagnosticDetails', file, line: 3, code: 2304, text: 'nope2' })) as Details;
    expect(second.matches).toBe(2);
    expect(second.diagnostic.message).toMatch(/nope2/);
    const err = await fail(sup.request('ws_1', { kind: 'diagnosticDetails', file, line: 3, code: 2304, text: 'nope3' }));
    expect(err.code).toBe('NoDiagnostic');
    expect(err.message).toMatch(/nope3/);
  });

  it('keeps unsupported and ambiguous actions unstaged while selecting an exact same-name action beyond the cap', async () => {
    const dir = workspace();
    const state = initState(join(dir, 'tsconfig.json'), 'ws_candidates');
    const file = normalizePath(join(dir, 'src/typo.ts'));
    const request = { kind: 'codeFixPreview', file, line: 2, character: 18, code: 2552, previewSequence: 1 };
    const ls = ownerOf(state, file).getLanguageService();
    const source = ownerOf(state, file).sourceFile(file);
    const start = source.text.indexOf('greetin;');
    const change = { fileName: file, textChanges: [{ span: { start, length: 7 }, newText: 'greeting' }] };
    const action = { fixName: 'same', description: 'same', changes: [change] };
    const second = { ...action, changes: [{ ...change, textChanges: [{ span: { start, length: 7 }, newText: '0' }] }] };
    const sibling = { fileName: normalizePath(join(dir, 'src/missing.ts')), textChanges: [{ span: { start: 0, length: 0 }, newText: '// fixed\n' }] };
    const multi = { ...action, changes: [change, sibling] };
    const actions = [
      { ...action, commands: [{}] }, { ...action, changes: [change, { ...change, isNewFile: true }] },
      { ...action, changes: [] }, action, action, second, multi,
    ];
    const spy = vi.spyOn(ls, 'getCodeFixesAtPosition').mockReturnValue(actions);
    try {
      const result = await handle(state, request) as { fixes: { actionId: string; unsupportedReason?: string }[] };
      expect(result.fixes.slice(0, 3).map(f => f.unsupportedReason)).toEqual([
        expect.stringMatching(/command/), expect.stringMatching(/creat/), expect.stringMatching(/no text changes/),
      ]);
      for (const { actionId } of result.fixes.slice(0, 4)) {
        await expect(handle(state, { ...request, actionId, fixName: 'same' })).rejects.toThrow();
      }
      expect(state.pins.size).toBe(0);
      expect(await handle(state, { ...request, cap: 1 })).toMatchObject({ total: 7, omitted: 6, truncated: true, fixes: [result.fixes[0]] });
      const all = { ...request, kind: 'fixAllPreview', fixName: 'same' };
      const combined = vi.spyOn(ls, 'getCombinedCodeFix');
      try {
        await expect(handle(state, { ...request, kind: all.kind })).rejects.toThrow(/fixName/);
        await expect(handle(state, { ...all, actionId: result.fixes[5]!.actionId })).rejects.toThrow(/fixId/);
        const fixId = 'all';
        const supported = { ...action, fixId };
        const select = async () => {
          const found = await handle(state, request) as typeof result;
          return { ...all, actionId: found.fixes[0]!.actionId };
        };
        spy.mockReturnValue([supported, { ...second, fixId }]);
        await expect(handle(state, await select())).rejects.toThrow(/ambiguous/i);
        spy.mockReturnValue([{ ...multi, fixId }]);
        await expect(handle(state, await select())).rejects.toThrow(/file/i);
        spy.mockReturnValue([{ ...supported, commands: [{}] }]);
        await expect(handle(state, await select())).rejects.toThrow(/command/);
        expect(combined).not.toHaveBeenCalled();
        spy.mockReturnValue([supported]);
        const selectedAll = await select();
        for (const output of [
          multi, { ...action, commands: [{}] }, { changes: [{ ...change, isNewFile: true }] },
          { changes: [] }, { changes: [change, change] },
        ]) {
          combined.mockReturnValueOnce(output);
          await expect(handle(state, selectedAll)).rejects.toThrow();
        }
        expect(combined).toHaveBeenCalledWith({ type: 'file', fileName: source.fileName }, fixId, {}, {});
        expect(state.pins.size).toBe(0);
      } finally { combined.mockRestore(); }
      spy.mockReturnValue(actions);
      const selected = await handle(state, { ...request, cap: 1, actionId: result.fixes[5]!.actionId, fixName: 'same' });
      expect(selected).toMatchObject({ fileChanges: second.changes });
      expect(state.pins.size).toBe(1);
      const both = await handle(state, { ...request, previewSequence: 2, actionId: result.fixes[6]!.actionId, fixName: 'same' });
      expect(both).toMatchObject({ fileChanges: multi.changes, affectedFiles: [file, sibling.fileName] });
    } finally {
      spy.mockRestore();
      for (const project of state.projects ?? []) project.evict();
    }
  });

  it('add_import omits unrelated fixes and refuses duplicate, unsupported and ambiguous actions before pinning', async () => {
    const dir = workspace();
    const state = initState(join(dir, 'tsconfig.json'), 'ws_imports');
    const file = normalizePath(join(dir, 'src/typo.ts'));
    const request = { kind: 'addImportPreview', file, line: 2, character: 18, code: 2552, previewSequence: 1 };
    const ls = ownerOf(state, file).getLanguageService();
    const insert = (newText: string) => ({
      fixName: 'import', description: 'unrelated display text',
      changes: [{ fileName: file, textChanges: [{ span: { start: 0, length: 0 }, newText }] }],
    });
    const action = insert('import { greetin } from "./a";\n');
    const spy = vi.spyOn(ls, 'getCodeFixesAtPosition').mockReturnValue([{ ...action, fixName: 'spelling' }]);
    try {
      expect(await handle(state, request)).toEqual({ fixes: [], total: 0, omitted: 0, truncated: false });
      spy.mockReturnValue([action, action, { ...action, commands: [{}] }, insert('import { greetin, more } from "./a";\n'),
        insert('import { unrelated } from "./a";\n')]);
      const result = await handle(state, request) as { fixes: { actionId: string; unsupportedReason?: string }[] };
      expect(result.fixes.map(f => f.unsupportedReason)).toEqual([
        expect.stringMatching(/duplicate/), expect.stringMatching(/commands/),
        expect.stringMatching(/one new import/), expect.stringMatching(/one new import/),
      ]);
      for (const { actionId } of result.fixes) await expect(handle(state, { ...request, actionId })).rejects.toThrow();
      expect(state.pins.size).toBe(0);
    } finally {
      spy.mockRestore();
      for (const project of state.projects ?? []) project.evict();
    }
  });

  it.each([
    ['ts', 'import { type Source as Missing } from "./lib";', '', 'named', 'Source', 'Missing', true],
    ['js', 'const { Source: Missing } = require("./lib");', '', 'require', 'Source', 'Missing', false],
    ['ts', 'import * as ns from "./lib";', 'ns.', 'namespace', '*', 'ns', false],
  ] as const)('add_import identifies %s binding in %s and keeps every edit', async (ext, declaration, prefix, importForm, importedName, localName, typeOnly) => {
    const dir = workspace();
    const file = normalizePath(join(dir, 'src/binding.' + ext));
    writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { checkJs: true, allowJs: true }, include: ['src'] }));
    const start = typeOnly ? 'export type T = ' : 'export const x = ';
    writeFileSync(file, start + 'Missing;\n');
    const state = initState(join(dir, 'tsconfig.json'), 'ws_binding');
    const request = { kind: 'addImportPreview', file, line: 1, character: start.length + 1, code: 2304, previewSequence: 1 };
    const ls = ownerOf(state, file).getLanguageService();
    const textChanges = [{ span: { start: 0, length: 0 }, newText: declaration + '\n' }];
    if (prefix) textChanges.push({ span: { start: start.length, length: 0 }, newText: prefix });
    const changes = [{ fileName: file, textChanges }];
    const spy = vi.spyOn(ls, 'getCodeFixesAtPosition').mockReturnValue([{ fixName: 'import', description: 'localized', changes }]);
    try {
      const result = await handle(state, request) as { fixes: { actionId: string }[] };
      expect(result.fixes).toMatchObject([{ importForm, importedName, localName, typeOnly, moduleSpecifier: './lib' }]);
      expect(await handle(state, { ...request, actionId: result.fixes[0]!.actionId })).toMatchObject({ fileChanges: changes });
    } finally {
      spy.mockRestore();
      for (const project of state.projects ?? []) project.evict();
    }
  });

  it.each([5, 6])('keeps the first five of %i related entries and counts only the omitted tail', async (count) => {
    const dir = workspace();
    const state = initState(join(dir, 'tsconfig.json'), 'ws_related_cap');
    let semanticSpy: { mockRestore(): void } | undefined;
    let fixesSpy: { mockRestore(): void } | undefined;
    try {
      projectsOf(state);
      const file = normalizePath(join(dir, 'src/bad.ts'));
      const owner = ownerOf(state, file);
      const source = owner.sourceFile(file);
      const ls = owner.getLanguageService();
      const original = ls.getSemanticDiagnostics(file).find((d) =>
        d.code === 2322 && d.file !== undefined && d.start !== undefined && d.length !== undefined);
      expect(original).toBeDefined();
      const diagnostic: TsDiagnostic = {
        ...original!,
        relatedInformation: Array.from({ length: count }, (_, i) => ({
          file: source,
          start: original!.start,
          length: original!.length,
          category: original!.category,
          code: original!.code,
          messageText: `related ${i + 1}`,
        })),
      };
      semanticSpy = vi.spyOn(ls, 'getSemanticDiagnostics').mockReturnValue([diagnostic]);
      fixesSpy = vi.spyOn(ls, 'getCodeFixesAtPosition').mockReturnValue([]);
      const result = await DIAGNOSTICS_HANDLERS.get('diagnosticDetails')!(state, {
        kind: 'diagnosticDetails', file, line: 1, code: 2322,
      }) as Details;
      expect(result.diagnostic.code).toBe(2322);
      expect(result.related).toEqual([1, 2, 3, 4, 5].map((i) => ({
        file: normalizePath(source.fileName), line: 1, message: `related ${i}`,
      })));
      expect(Object.hasOwn(result, 'relatedOmitted')).toBe(count === 6);
      if (count === 6) expect(result.relatedOmitted).toBe(1);
    } finally {
      try {
        semanticSpy?.mockRestore();
      } finally {
        try {
          fixesSpy?.mockRestore();
        } finally {
          for (const project of state.projects ?? []) project.evict();
        }
      }
    }
  });

  it('reports related information with its file and line', async () => {
    const dir = workspace();
    sup = new Supervisor();
    await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
    const r = (await sup.request('ws_1', { kind: 'diagnosticDetails', file: join(dir, 'src/missing.ts'), line: 2, code: 2741 })) as Details;
    expect(r.related?.length).toBeGreaterThan(0);
    expect(r.related![0]).toMatchObject({ line: 1 });
    expect(r.related![0]!.file).toMatch(/missing\.ts$/);
    expect(r.relatedOmitted).toBeUndefined();
  });
});

describe('diagnostic_details (agent-facing)', () => {
  it('takes fields straight from a project_diagnostics hit and answers with a workspace-relative path', async () => {
    const dir = workspace();
    rt = new Runtime(createApplyIo);
    await rt.load(join(dir, 'tsconfig.json'));
    const r = (await diagnosticDetailsTool.run(rt, { file: 'src/typo.ts', line: 2, code: 2552 })) as Details & { file: string };
    expect(r.file).toBe('src/typo.ts');
    expect(r.fixes[0]).toMatchObject({ fixName: 'spelling' });
  });

  it('relativizes related-information files', async () => {
    const dir = workspace();
    rt = new Runtime(createApplyIo);
    await rt.load(join(dir, 'tsconfig.json'));
    const r = (await diagnosticDetailsTool.run(rt, { file: 'src/missing.ts', line: 2, code: 2741 })) as Details;
    expect(r.related![0]!.file).toBe('src/missing.ts');
  });
});
