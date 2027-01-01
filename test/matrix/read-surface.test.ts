import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { symlinkSync, unlinkSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { rawDiagnostics } from '../../src/compiler/diagnostics.js';
import { applyChanges } from '../../src/core/splice.js';
import type { EditPreview } from '../../src/core/types.js';
import type { TsFileTextChanges } from '../../src/compiler/ts-types.js';
import { buildImportCleanupPreview, buildFileTextPreview } from '../../src/compiler/edits.js';
import { beginRequest, endRequest } from '../../src/compiler/project.js';
import { normalizePath, pathKey } from '../../src/core/paths.js';
import { initState, ownerOf } from '../../src/worker/context.js';
import { handle } from '../../src/worker/handlers.js';
import { previewAndPin } from '../../src/worker/handlers/edits.js';
import { resolveTypeScript } from '../../src/compiler/resolve-typescript.js';
import { sourcePositions } from '../../src/compiler/source-positions.js';
import { scanCodeIdentifiers, codeIdentifiers, describeSpan, resolveToken } from '../../src/core/position.js';
import { buildKindNamer } from '../../src/core/syntax-kind-names.js';
import { gate } from '../helpers/gate.js';
import { EditStore, MAX_STAGED_PREVIEWS } from '../../src/host/edit-store.js';
import { Runtime } from '../../src/host/runtime.js';
import { Supervisor } from '../../src/host/supervisor.js';
import { createApplyIo } from '../../src/tools/apply-io.js';
import { SPINE_TOOLS } from '../../src/tools/catalog.js';
import { CONTRACTS } from '../tool-contracts.js';
import { VERSIONS, matrixCopy } from '../helpers/matrix.js';

const scratch: string[] = [];
afterAll(() => {
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

// Every registered tool is either a row in CONTRACTS or listed here with the reason it is not
// table-driven. A new tool with neither fails the guard below, so the table cannot silently lag the surface.
const NOT_TABLE_DRIVEN: Readonly<Record<string, string>> = {
  server_info: 'reports the server itself, no compiler involved',
  workspace_load: 'session setup: the per-version runner loads the workspace itself (asserted via loaded.version)',
  workspace_list: 'lists sessions, no compiler answer to pin',
  workspace_close: 'session teardown: the runner disposes the runtime',
  format_document_preview: 'formatting round trips below',
  format_document_apply: 'formatting round trips below',
  format_range_preview: 'formatting round trips below',
  format_range_apply: 'formatting round trips below',
  refactor_apply: 'selected refactor round trips below',
  refactor_preview: 'selected refactor round trips below',
  extract_method_apply: 'selected refactor round trips below',
  extract_method_preview: 'selected refactor round trips below',
  extract_variable_apply: 'selected refactor round trips below',
  extract_variable_preview: 'selected refactor round trips below',
  add_import_preview: 'selected add_import round trips below',
  add_import_apply: 'selected add_import round trips below',
  code_fix_preview: 'selected diagnostic fix round trips below',
  fix_all_preview: 'file-wide spelling fix round trips below',
  fix_all_apply: 'file-wide spelling fix round trips below',
  code_fix_apply: 'selected diagnostic fix round trips below',
  organize_imports_preview: 'stateful compiler-mode round trips in import cleanup on TypeScript below',
  organize_imports_apply: 'stateful compiler-mode round trips in import cleanup on TypeScript below',
  remove_unused_imports_preview: 'stateful compiler-mode round trips in import cleanup on TypeScript below',
  remove_unused_imports_apply: 'stateful compiler-mode round trips in import cleanup on TypeScript below',
  rename_apply: 'writer: staged-edit round trip is covered by test/matrix/versions.test.ts',
  apply_with_verify: 'writer: covered by test/apply-*.test.ts',
  revert_last_apply: 'writer: revert byte-for-byte covered by test/matrix/versions.test.ts',
  revert_apply_by_sequence: 'writer: covered by test/undo-store.test.ts and test/apply-*.test.ts',
};

describe('contract table coverage', () => {
  const contracted = new Set(CONTRACTS.map((c) => c.tool.name));

  it('every registered tool has a contract row or a stated exemption', () => {
    const uncovered = SPINE_TOOLS.map((t) => t.name).filter((n) => !contracted.has(n) && !(n in NOT_TABLE_DRIVEN));
    expect(uncovered, 'add a CONTRACTS row (test/tool-contracts.ts) or a NOT_TABLE_DRIVEN entry with a reason').toEqual([]);
  });

  it('exemptions name real tools that have no row', () => {
    const registered = new Set(SPINE_TOOLS.map((t) => t.name));
    for (const name of Object.keys(NOT_TABLE_DRIVEN)) {
      expect(registered.has(name), `${name} is exempted but not registered`).toBe(true);
      expect(contracted.has(name), `${name} has a row AND an exemption`).toBe(false);
    }
  });
});

describe.each(VERSIONS)('read surface on TypeScript %s', (version) => {
  const tree = resolve('test/matrix', `ts-${version}`);
  let dir: string;
  let rt: Runtime;

  beforeAll(async () => {
    // Not skipIf: a matrix that silently skips proves nothing. globalSetup installs the trees.
    expect(existsSync(join(tree, 'node_modules', 'typescript')), `run "npm run matrix:install" (${tree})`).toBe(true);
    dir = matrixCopy(version, 'oop', scratch, '.rs-');
    rt = new Runtime(createApplyIo);
    const loaded = await rt.load(join(dir, 'tsconfig.json'));
    expect(loaded.version).toBe(version);
  }, 120_000);
  afterAll(() => rt?.dispose());

  // Generous timeout: the first row pays the cold worker start on a compiler tree.
  it.each(CONTRACTS.map((c) => [c.name, c] as const))(
    '%s',
    async (_name, c) => {
      if (c.throws === undefined) {
        c.check(await c.tool.run(rt, c.args(dir)), dir, version);
        return;
      }
      const error: unknown = await Promise.resolve(c.tool.run(rt, c.args(dir))).then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(error, `${c.tool.name} should have been rejected with ${c.throws}`).toBeDefined();
      expect(error).toMatchObject({ code: c.throws });
      c.check(error, dir, version);
    },
    60_000,
  );

  it('SyntaxKind names are canonical on this compiler', () => {
    const kind = (resolveTypeScript(tree).ts as { SyntaxKind: Record<string, number> }).SyntaxKind;
    const name = buildKindNamer(kind);
    // Declaration-order-dependent aliases: a plain reverse lookup names these First*/Last* or a sibling.
    expect(name(kind.EqualsToken!)).toBe('EqualsToken');
    expect(name(kind.BreakKeyword!)).toBe('BreakKeyword');
    expect(name(kind.ImportAttributes!)).toBe('ImportAttributes');
    expect(name(kind.JSDoc!)).toBe('JSDoc');
    expect(name(kind.Identifier!)).toBe('Identifier');
    expect(name(kind.SourceFile!)).toBe('SourceFile');
  });

  it('a spelling error offers the spelling code fix on this compiler', async () => {
    const copy = matrixCopy(version, 'oop', scratch, '.rs-');
    const file = join(copy, 'src/typo.ts');
    const text = 'export const greeting = 1;\r\nexport const y = /* 😀 */ greetin;\r\n';
    const disk = '\uFEFF' + text;
    writeFileSync(file, disk);
    const sup = new Supervisor();
    try {
      await sup.spawn('ws_1', join(copy, 'tsconfig.json'));
      const r = (await sup.request('ws_1', { kind: 'diagnosticDetails', file: join(copy, 'src/typo.ts'), line: 2, code: 2552 })) as {
        fixes: { fixName: string }[];
      };
      expect(r.fixes.map((f) => f.fixName)).toEqual(['spelling']);
    } finally {
      sup.killAll();
    }

    const state = initState(join(copy, 'tsconfig.json'), 'ws_spelling');
    beginRequest();
    try {
      const owner = ownerOf(state, normalizePath(file));
      const source = owner.sourceFile(normalizePath(file));
      const fileName = normalizePath(source.fileName);
      expect(fileName).toBe(normalizePath(file));
      expect(source.text).toBe(text);
      const ls = owner.getLanguageService();
      const diagnostic = rawDiagnostics(ls, source.fileName).find(d => d.code === 2552)!;
      const span = { start: text.lastIndexOf('greetin'), length: 'greetin'.length };
      expect(diagnostic).toMatchObject(span);
      const fixes = ls.getCodeFixesAtPosition(
        source.fileName, diagnostic.start!, diagnostic.start! + diagnostic.length!, [diagnostic.code], {}, {},
      );
      expect(fixes.map(f => f.fixName)).toEqual(['spelling']);
      const action = fixes[0]!;
      expect(action.commands ?? []).toEqual([]);
      expect(action.changes).toHaveLength(1);
      const change = action.changes[0]!;
      expect(change.isNewFile).toBeFalsy();
      expect(normalizePath(change.fileName)).toBe(fileName);
      const textChanges = [{ span, newText: 'greeting' }];
      expect(change.textChanges).toEqual(textChanges);

      const build: Parameters<typeof previewAndPin>[3] = (workspaceId, diagnosticsOf) =>
        buildFileTextPreview(workspaceId, action, name => name === fileName ? source.text : undefined, diagnosticsOf);
      const preview = await previewAndPin(state, [owner], 1, build);
      expect(preview).toEqual({
        editId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        workspaceId: 'ws_spelling',
        fileChanges: [{ fileName, textChanges }],
        affectedFiles: [fileName],
        preconditions: { [fileName]: '1e4e3a853fdae51fdd405d6efa3ad0a8a49b15f96eb74db0627d0bf106aca528' },
        diff: expect.stringContaining('-export const y = /* 😀 */ greetin;\r\n+export const y = /* 😀 */ greeting;\r\n'),
        diagnosticsBefore: [expect.objectContaining({ file: fileName, code: 2552, start: span.start })],
      });
      expect(state.pins).toEqual(new Map([[preview.editId, { previewSequence: 1, projectKeys: new Set([pathKey(owner.node.path)]) }]]));
      const another = await previewAndPin(state, [owner], 2, build);
      expect(another.editId).not.toBe(preview.editId);
      const snapshot = { kind: 'retainEdits', issuedThrough: 2, pendingSequences: [] };
      await handle(state, { ...snapshot, editIds: [preview.editId], syncSequence: 1 });
      expect([...state.pins.keys()]).toEqual([preview.editId]);
      await handle(state, { ...snapshot, editIds: [], syncSequence: 2 });
      expect(state.pins.size).toBe(0);
      expect(readFileSync(file, 'utf8')).toBe(disk);
    } finally {
      endRequest();
      for (const project of state.projects ?? []) project.evict();
    }
  }, 60_000);
});

describe.each(VERSIONS)('JSX positions on TypeScript %s', (version) => {
  let sup: Supervisor;
  let file: string;
  const lines = [
    'export const hidden = 2;',
    'export const view = <><Box title="hidden" value={hidden}>hidden .return /hidden/ <Box>{hidden}</Box> hidden {hidden}</Box></>;',
    'export const multiline = <Box>',
    'export const hidden "hidden" /* hidden */ // hidden',
    '<><Box>{hidden}</Box></> hidden {hidden}',
    '</Box>; export const after = hidden;',
    'export const prose = <Box>later</Box>; export const later = hidden;',
    'export const plain = <Box>hidden .return /hidden/ {hidden}</Box>;',
  ];
  beforeAll(async () => {
    const copy = matrixCopy(version, 'oop', scratch, '.jsx-');
    file = join(copy, 'src/positions.tsx');
    writeFileSync(file, lines.join('\n'));
    writeFileSync(join(copy, 'src/member.tsx'), 'const a = { of: 6, in: 6 }; const b = 2; const c = 3;\nexport const view = <Box value={a.of / b / c}>{a.in / b / c}</Box>;');
    sup = new Supervisor();
    await sup.spawn('ws_jsx', join(copy, 'tsconfig.json'));
  }, 120_000);
  afterAll(() => sup?.killAll());
  type Answer = {
    at: { line: number; character: number };
    occurrences?: number;
    items: { file: string; start: number; line: number; text: string; occ?: number }[];
  };
  it('default queries skip child prose and preserve attributes and nested expressions', async () => {
    for (const [line, needles] of [
      [2, ['value={hidden}', '{hidden}</Box>', '{hidden}</Box></>']],
      [5, ['{hidden}</Box>', '{hidden}']],
      [6, ['= hidden']],
      [8, ['{hidden}']],
    ] as const) {
      for (let i = 0; i < needles.length; i++) {
        const needle = needles[i]!;
        const start = i === needles.length - 1 ? lines[line - 1]!.lastIndexOf(needle) : lines[line - 1]!.indexOf(needle);
        const character = start + needle.indexOf('hidden') + 1;
        const answer = await sup.request('ws_jsx', { kind: 'gotoDefinition', file, line, text: 'hidden', ...(i ? { occurrence: i + 1 } : {}) }) as Answer;
        expect(answer.at).toEqual({ line, character });
        expect(answer.items).toHaveLength(1);
        expect(answer.items[0]).toMatchObject({ line: 1, text: 'hidden' });
      }
    }
    await expect(sup.request('ws_jsx', { kind: 'gotoDefinition', file, line: 4, text: 'hidden' })).rejects.toMatchObject({ code: 'SymbolNotOnLine' });
  });
  it('reference occurrences exclude prose and round-trip every returned hit', async () => {
    const answer = await sup.request('ws_jsx', { kind: 'findReferences', file, line: 1, text: 'hidden' }) as Answer;
    expect(answer.items).toHaveLength(9);
    expect(answer.items.filter(h => h.line === 2).map(h => h.occ ?? 1)).toEqual([1, 2, 3]);
    for (const hit of answer.items) {
      const again = await sup.request('ws_jsx', { kind: 'gotoDefinition', file, line: hit.line, text: hit.text, occurrence: hit.occ ?? 1 }) as Answer;
      expect(again.at.character).toBe(hit.start - lines.slice(0, hit.line - 1).reduce((n, s) => n + s.length + 1, 0) + 1);
      expect(again.items[0]).toMatchObject({ line: 1, text: 'hidden' });
    }
  });
  it('document symbols after same-spelled prose round-trip without counting that prose', async () => {
    const answer = await sup.request('ws_jsx', { kind: 'documentSymbols', file }) as { symbols: { name: string; line: number; text: string; occ?: number }[] };
    const symbol = answer.symbols.find(s => s.name === 'later')!;
    expect(symbol).toMatchObject({ line: 7, text: 'later' });
    expect(symbol.occ ?? 1).toBe(1);
    const again = await sup.request('ws_jsx', { kind: 'gotoDefinition', file, line: symbol.line, text: symbol.text, occurrence: symbol.occ ?? 1 }) as Answer;
    expect(again.at.character).toBe(lines[6]!.lastIndexOf('later') + 1);
  });
  it('resolves division operands inside JSX attributes and expressions', async () => {
    const memberFile = resolve(file, '../member.tsx');
    const line = 'export const view = <Box value={a.of / b / c}>{a.in / b / c}</Box>;';
    for (const text of ['b', 'c']) {
      const needle = '/ ' + text;
      for (const occurrence of [1, 2]) {
        const start = occurrence === 1 ? line.indexOf(needle) : line.lastIndexOf(needle);
        const answer = await sup.request('ws_jsx', { kind: 'gotoDefinition', file: memberFile, line: 2, text, occurrence }) as Answer;
        expect(answer.at.character).toBe(start + 3);
        expect(answer.items).toHaveLength(1);
        expect(answer.items[0]).toMatchObject({ line: 1, text });
      }
    }
  });
  it('line-only enclosing symbol does not step over declaration-like JSX prose', async () => {
    const answer = await sup.request('ws_jsx', { kind: 'enclosingSymbol', file, line: 4 }) as { at: { line: number; character: number }; chain: { name: string }[] };
    expect(answer.at).toEqual({ line: 4, character: 1 });
    expect(answer.chain.map(s => s.name)).toContain('multiline');
  });
});

type PositionTestCompiler = Parameters<typeof sourcePositions>[0] & {
  ScriptTarget: { Latest: number };
  createSourceFile(file: string, text: string, target: number, parents: boolean): Parameters<typeof sourcePositions>[1] & { parseDiagnostics: unknown[] };
};

describe.each(VERSIONS)('source spelling and JSX selection on TypeScript %s', version => {
  const compiler = () => resolveTypeScript(resolve('test/matrix', `ts-${version}`)).ts as PositionTestCompiler;

  it('round-trips worker division references without regex pollution', async () => {
    const copy = matrixCopy(version, 'oop', scratch, '.slash-');
    const file = join(copy, 'src/slashes.ts');
    const lines = ['export const divisor = 2;', 'declare function factory<T>(): number;',
      'export const value = factory<number> / divisor / divisor; if (value) /hidden/.test("x");'];
    writeFileSync(file, lines.join('\n'));
    const sup = new Supervisor();
    type Answer = { at: {line: number; character: number}; items: {line: number; text: string; occ: number; start: number}[] };
    try {
      await sup.spawn('ws_slash', join(copy, 'tsconfig.json'));
      for (const occurrence of [1, 2]) {
        const result = await sup.request('ws_slash', {kind: 'gotoDefinition', file, line: 3, text: 'divisor', occurrence}) as Answer;
        expect(result.at).toEqual({line: 3, character: (occurrence === 1 ? lines[2]!.indexOf('divisor') : lines[2]!.lastIndexOf('divisor')) + 1});
        expect(result.items).toHaveLength(1);
        expect(result.items[0]).toMatchObject({line: 1, text: 'divisor'});
      }
      const refs = await sup.request('ws_slash', {kind: 'findReferences', file, line: 1, text: 'divisor'}) as Answer;
      expect(refs.items).toHaveLength(3);
      for (const hit of refs.items) {
        const resolved = await sup.request('ws_slash', {kind: 'gotoDefinition', file, line: hit.line, text: hit.text, occurrence: hit.occ}) as Answer;
        expect(resolved.items[0]).toMatchObject({line: 1, text: 'divisor'});
      }
      await expect(sup.request('ws_slash', {kind: 'gotoDefinition', file, line: 3, text: 'hidden'})).rejects.toMatchObject({code: 'SymbolNotOnLine'});
    } finally { sup.killAll(); }
  }, 60_000);

  it('preserves raw private/escaped names and excludes JSDoc on the slash path', () => {
    const ts = compiler();
    const text = String.raw`/** @param hidden */ class C { #value = 1; m() { const \u0061bc = this.#value / divisor; return \u0061bc; } }`;
    const source = ts.createSourceFile('sample.ts', text, ts.ScriptTarget.Latest, true);
    expect(source.parseDiagnostics).toHaveLength(0);
    const {index, tokens} = sourcePositions(ts, source);
    expect(tokens.some(t => ['hidden', 'abc'].includes(t.text))).toBe(false);
    for (const name of ['#value', 'u0061bc']) {
      const starts = [text.indexOf(name), text.lastIndexOf(name)];
      expect(tokens.filter(t => t.text === name).map(t => t.start)).toEqual(starts);
      for (let i = 0; i < starts.length; i++)
        expect(resolveToken(index, {line: 1, text: name, occurrence: i + 1}, tokens).offset).toBe(starts[i]);
    }
  });

  it.each([
    '// hidden /', '/* hidden / */', '#! hidden /',
    "'hidden /'", '"hidden /"', '`hidden / `',
    "'hidden\u2028/\u2029'", '"hidden\u2028/\u2029"',
    String.raw`'quote\' /'`, String.raw`"backslash\\ /"`,
    '`escaped\\` /\\${hidden /} `',
    '`outer ${`inner / ${value}`}`',
    ...['\n', '\r\n', '\r', '\u2028', '\u2029'].map(sep => "'continued\\" + sep + "/'"),
  ])('selects scanner for literal slashes and compiler for following code: %s', text => {
    const ts = compiler();
    for (const suffix of ['', '\na / divisor / tail;']) {
      const input = text + suffix;
      const source = ts.createSourceFile('sample.js', input, ts.ScriptTarget.Latest, true);
      expect(source.parseDiagnostics).toHaveLength(0);
      expect(scanCodeIdentifiers(input).hasCodeSlash).toBe(Boolean(suffix));
      const original = source.getChildren.bind(source);
      let visits = 0;
      source.getChildren = (...args) => { visits++; return original(...args); };
      const result = sourcePositions(ts, source);
      expect(visits > 0).toBe(Boolean(suffix));
      if (!suffix) expect(result.tokens).toEqual(codeIdentifiers(input));
      else expect(result.tokens.some(t => t.text === 'divisor')).toBe(true);
    }
  });

  it.each([
    'const t = `outer ${`inner ${a / divisor / tail}`}`;',
    'const t = `outer ${/hidden/.test(value)}`;', 'a /= divisor;',
  ])('selects compiler for substitution and assignment slashes: %s', text => {
    const ts = compiler();
    const source = ts.createSourceFile('sample.ts', text, ts.ScriptTarget.Latest, true);
    expect(source.parseDiagnostics).toHaveLength(0);
    expect(scanCodeIdentifiers(text).hasCodeSlash).toBe(true);
    expect(sourcePositions(ts, source).tokens.some(t => t.text === 'hidden')).toBe(false);
  });


  it.each([
    ['sample.js', 'var await = 4; await / divisor / tail;', 'divisor'],
    ['sample.js', 'var yield = 4; yield / divisor / tail;', 'divisor'],
    ['sample.ts', 'factory<T> / divisor / tail;', 'divisor'],
    ['sample.ts', 'factory<Map<K,V>> /* gap */ / divisor / tail;', 'divisor'],
    ...['if (ok)', 'if (ok) {}', 'if (ok)!', 'if (ok) {} !'].map(prefix =>
      ['sample.ts', prefix + ' /hidden/.test(value); hidden;', 'hidden']),
    ...['\n', '\r\n', '\r', '\u2028', '\u2029'].flatMap(sep =>
      ['// hidden /', '#! hidden /'].map(prefix =>
        ['sample.js', prefix + sep + 'a / divisor / tail; if (ok) /hidden/.test(visible);', 'divisor'])),
    ...[
      'async function f() { await /hidden/.test(value); }',
      'function* f() { yield /hidden/.test(value); }',
      'function f() { return /hidden/.test(value); }',
      'function f() { return\n /hidden/.test(value); }',
      'a > /hidden/g.test(value);',
      String.raw`const re = /hid[den\/]hidden/gi;`,
    ].map(text => ['sample.ts', text, '']),
  ])('classifies valid slash grammar %s: %s', (file, text, query) => {
    const ts = compiler();
    const source = ts.createSourceFile(file!, text!, ts.ScriptTarget.Latest, true);
    expect(source.parseDiagnostics).toHaveLength(0);
    const { index, tokens } = sourcePositions(ts, source);
    const hidden = tokens.filter(t => t.text === 'hidden');
    expect(hidden.map(t => t.start)).toEqual(text!.endsWith('hidden;') ? [text!.lastIndexOf('hidden')] : []);
    if (query) {
      const expected = text!.lastIndexOf(query);
      const pos = index.positionAt(expected);
      expect(resolveToken(index, { line: pos.line, text: query }, tokens)).toEqual({
        offset: expected, ...pos, occurrences: 1,
      });
      const span = describeSpan(index, tokens, expected, query.length);
      expect(resolveToken(index, { line: span.line, text: span.text, occurrence: span.occ }, tokens).offset).toBe(expected);
    }
    if (!hidden.length) expect(() => resolveToken(index, {line: index.lineCount, text: 'hidden'}, tokens)).toThrow();
    if (text!.includes('var yield')) expect(() => resolveToken(index, {line: 1, text: 'yield'}, tokens)).toThrow();
  });
  it.each(['sample.ts', 'sample.js', 'sample.jsx', 'sample.tsx'])('preserves scanner tokens when %s has no JSX', file => {
    const ts = compiler();
    const text = 'const value = a.of; /* comment / */ "string /"; `raw / ${code}`;';
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    expect(sourcePositions(ts, source).tokens).toEqual(codeIdentifiers(text));
  });

  it.each(['sample.js', 'sample.jsx', 'sample.tsx'])('preserves exact code-name segments and offsets in %s with JSX', file => {
    const ts = compiler();
    const text = 'const view = <custom-element data-test="hidden" ns:prop={value}><ns:tag />hidden</custom-element>;';
    const { index, tokens } = sourcePositions(ts, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
    const expected = ['const', 'view', 'custom', 'element', 'data', 'test', 'ns', 'prop', 'value', 'ns', 'tag', 'custom', 'element'];
    expect(tokens.map(t => t.text)).toEqual(expected);
    let cursor = 0;
    for (const name of expected) {
      const start = text.indexOf(name, cursor);
      const token = tokens.find(t => t.start === start)!;
      expect(token).toEqual({ text: name, start, end: start + name.length });
      if (name !== 'const') {
        const span = describeSpan(index, tokens, start, name.length);
        expect(resolveToken(index, { line: span.line, text: span.text, occurrence: span.occ }, tokens).offset).toBe(start);
      }
      cursor = start + name.length;
    }
    expect(() => resolveToken(index, { line: 1, text: 'custom-element' }, tokens)).toThrow();
  });

  it.each([
    ['const view = <Box />; if (ok) /hidden/.test(value);', ['const', 'view', 'Box', 'if', 'ok', 'test', 'value']],
    ['const view = <Box>{hidden}</', ['const', 'view', 'Box', 'hidden']],
  ] as const)('classifies standalone and compiler-recovered JSX: %s', (text, expected) => {
    const ts = compiler();
    const { tokens } = sourcePositions(ts, ts.createSourceFile('sample.tsx', text, ts.ScriptTarget.Latest, true));
    expect(tokens.map(t => t.text)).toEqual(expected);
    expect(tokens.every(t => t.end > t.start)).toBe(true);
  });

  it('keeps private names and the existing escaped-name approximation without decoded aliases', () => {
    const ts = compiler();
    const escaped = String.raw`\u0061bc`;
    const text = `class C { #value = 1; method() { const ${escaped} = 2; return <Box>{this.#value}{${escaped}}</Box>; } }`;
    const { index, tokens } = sourcePositions(ts, ts.createSourceFile('sample.tsx', text, ts.ScriptTarget.Latest, true));
    for (const name of ['#value', 'u0061bc']) {
      const starts = [text.indexOf(name), text.lastIndexOf(name)];
      expect(tokens.filter(t => t.text === name)).toEqual(starts.map(start => ({ text: name, start, end: start + name.length })));
      for (let i = 0; i < starts.length; i++) {
        expect(resolveToken(index, { line: 1, text: name, occurrence: i + 1 }, tokens).offset).toBe(starts[i]);
      }
    }
    expect(tokens.some(t => t.text === 'abc')).toBe(false);
  });

  it('skips JSDoc, prose, regex and template raw text but traverses nested JSX and substitutions', () => {
    const ts = compiler();
    const text = '/** @param hidden prose */ function f(hidden) { return <Box value={`hidden ${hidden}`}>hidden {`hidden ${<Box>{hidden}</Box>}`}{/hidden/.test(hidden)}</Box>; }';
    const { tokens } = sourcePositions(ts, ts.createSourceFile('sample.tsx', text, ts.ScriptTarget.Latest, true));
    const starts = ['f(hidden)', '${hidden}', '{hidden}</Box>', '.test(hidden)'].map(needle => text.indexOf(needle) + needle.indexOf('hidden'));
    expect(tokens.filter(t => t.text === 'hidden').map(t => t.start)).toEqual(starts);
  });
});


describe.each(VERSIONS)('refactor on TypeScript %s', version => {
  it('selects exact refactor actions and preserves paired apply, surrounding bytes and undo', async () => {
    const preview = SPINE_TOOLS.find(t => t.name === 'refactor_preview');
    expect(preview).toBeDefined();
    const dir = matrixCopy(version, 'oop', scratch, '.rs-refactor-');
    const file = join(dir, 'src/use.ts');
    const before = '\uFEFFexport function tscMcpProbe() {\r\n    return 1 + 2;\r\n}\r\n// 😀 end\r\n';
    writeFileSync(file, before);
    const runtime = new Runtime(createApplyIo);
    const stage = vi.spyOn(EditStore.prototype, 'stage');
    try {
      const { workspaceId } = await runtime.load(join(dir, 'tsconfig.json'));
      const start = { line: 2, character: 12 };
      const end = { line: 2, character: 17 };
      const token = { file: 'src/use.ts', line: 1, text: 'tscMcpProbe' };
      const extraction = { file: token.file, range: { start, end } };
      for (const invalid of [{ file }, { ...token, range: extraction.range }, ...[
        { end, start: { line: 2, character: 19 } }, { start, end: { line: 4, character: 5 } },
        { start, end: { line: 6, character: 1 } }, { start: end, end: start },
      ].map(range => ({ file, range }))]) {
        await expect(preview!.run(runtime, invalid)).rejects.toThrow();
      }
      await expect(runtime.refactorPreview('extract_method', { file, range: { start, end: start } })).rejects.toThrow(/nonempty/);
      const cursor = { line: 1, character: 17 };
      expect(await preview!.run(runtime, { file, range: { start: cursor, end: cursor } })).toEqual(await preview!.run(runtime, token));
      for (const [operation, at, kind, after] of [
        ['refactor', token, 'refactor.rewrite.function.returnType', before.replace('() {', '(): number {')],
        ['extract_method', extraction, 'refactor.extract.function', before.replace('1 + 2;\r\n}',
          'newFunction();\r\n}\r\n\r\nfunction newFunction() {\r\n    return 1 + 2;\r\n}')],
        ['extract_variable', extraction, 'refactor.extract.constant', before.replace('export', 'const newLocal = 1 + 2;\r\nexport').replace('return 1 + 2;', 'return newLocal;')],
      ] as const) {
        stage.mockClear();
        const discover = SPINE_TOOLS.find(t => t.name === operation + '_preview')!;
        const apply = SPINE_TOOLS.find(t => t.name === operation + '_apply')!;
        const result = await discover.run(runtime, at) as { actions: { kind: string; actionId: string; unsupportedReason?: string }[] };
        const choices = result.actions.filter(a => a.kind === kind);
        if (operation === 'refactor') {
          expect(result.actions.some(a => a.unsupportedReason)).toBe(true);
          expect(choices).toHaveLength(1);
        } else {
          expect(result.actions).toEqual(choices);
          expect(choices).toHaveLength(2);
          expect(await discover.run(runtime, { ...at, cap: 1 })).toEqual({ actions: [choices[0]], total: 2, omitted: 1, truncated: true });
          await expect(preview!.run(runtime, { ...at, actionId: choices[0]!.actionId })).rejects.toThrow(/stale/);
        }
        const selected = { ...at, actionId: choices.at(-1)!.actionId, cap: 1 };
        writeFileSync(file, before + '// changed');
        await expect(discover.run(runtime, selected)).rejects.toThrow(/stale/);
        expect(stage).not.toHaveBeenCalled();
        writeFileSync(file, before);
        const summary = await discover.run(runtime, selected) as { editId: string };
        if (operation !== 'refactor') expect(summary).toMatchObject({
          renameLocation: { file: token.file, line: operation === 'extract_method' ? 2 : 3, character: 12 },
        });
        const args = { workspaceId, editId: summary.editId };
        await expect(runtime.refactorApply(operation === 'refactor' ? 'extract_method' : 'refactor', args)).rejects.toThrow(operation + '_apply');
        expect(await apply.run(runtime, args)).toMatchObject({ files: [token.file], diagnosticsDelta: { added: [], removed: [] }, warnings: [] });
        expect(readFileSync(file)).toEqual(Buffer.from(after));
        await runtime.revertLast({ workspaceId });
        expect(readFileSync(file)).toEqual(Buffer.from(before));
        const next = await discover.run(runtime, selected) as { editId: string };
        expect(await runtime.renameApplyWithVerify({ workspaceId, editId: next.editId })).toMatchObject({ reverted: false });
        expect(readFileSync(file)).toEqual(Buffer.from(after));
        await runtime.revertLast({ workspaceId });
        expect(readFileSync(file)).toEqual(Buffer.from(before));
      }
    } finally { stage.mockRestore(); runtime.dispose(); }
  }, 60_000);

  it('refactor refuses partial and ambiguous actions, recomputes only the selected edits and pins every complete preview', async () => {
    const dir = matrixCopy(version, 'oop', scratch, '.rs-pairs-');
    const file = normalizePath(join(dir, 'src/use.ts'));
    const other = normalizePath(join(dir, 'src/model.ts'));
    for (const target of [file, other]) writeFileSync(target, 'export const example = 1;\n');
    const state = initState(join(dir, 'tsconfig.json'), 'ws_pairs');
    beginRequest();
    try {
      const ls = ownerOf(state, file).getLanguageService();
      const at = { kind: 'refactorPreview', file, previewSequence: 1, line: 1, text: 'example' };
      const actions = ['interactive', 'unavailable', 'duplicate', 'duplicate', 'commands', 'create', 'missing', 'empty', 'valid']
        .map(name => ({ name, description: name, isInteractive: name === 'interactive',
          notApplicableReason: name === 'unavailable' ? 'Cannot extract here' : undefined }));
      vi.spyOn(ls, 'getApplicableRefactors').mockReturnValue([{ name: 'Group', actions }]);
      let replacement = '// test\n';
      const compute = vi.spyOn(ls, 'getEditsForRefactor').mockImplementation((_f, _format, _at, _group, action) => {
        const change = { fileName: file, textChanges: [{ span: { start: 0, length: 0 }, newText: '// intro\n' }] };
        if (action === 'commands') return { edits: [change], commands: [{}] };
        if (action === 'create') return { edits: [change, { ...change, fileName: other, isNewFile: true }] };
        if (action === 'missing') return undefined;
        if (action === 'empty') return { edits: [] };
        return { edits: [change, { fileName: other, textChanges: [{ span: { start: 0, length: 0 }, newText: replacement }] }],
          renameFilename: other, renameLocation: 0 };
      });
      const discovery = await handle(state, at) as { actions: { actionId: string; unsupportedReason?: string }[] };
      expect(discovery).toMatchObject({ total: 8, omitted: 0, truncated: false });
      expect(compute.mock.calls.map(c => c[4])).toEqual(['commands', 'create', 'missing', 'empty', 'valid']);
      for (const candidate of discovery.actions.slice(0, -1)) {
        expect(candidate.unsupportedReason).toBeTruthy();
        await expect(handle(state, { ...at, actionId: candidate.actionId })).rejects.toThrow(candidate.unsupportedReason);
      }
      const selected = { ...at, actionId: discovery.actions.at(-1)!.actionId };
      compute.mockClear();
      replacement = '// changed\n';
      await expect(handle(state, selected)).rejects.toThrow(/stale/);
      expect(compute.mock.calls.map(c => c[4])).toEqual(['valid']);
      expect(state.pins.size).toBe(0);
      replacement = '// test\n';
      const result = await handle(state, selected) as EditPreview;
      expect(result).toMatchObject({ affectedFiles: [file, other], renameLocation: { file: other, line: 1, character: 1 } });
      expect(result.fileChanges.map(fc => fc.textChanges[0]!.newText)).toEqual(['// intro\n', replacement]);
      expect(state.pins.has(result.editId)).toBe(true);
    } finally { endRequest(); for (const p of state.projects ?? []) p.evict(); }
  }, 60_000);
});

type Fix = { fixName: string; actionId: string; unsupportedReason?: string };
describe.each(VERSIONS)('selected diagnostic fixes on TypeScript %s', version => {
  it('add_import selects a module beyond the cap, revalidates the action and preserves paired apply and undo', async () => {
    const dir = matrixCopy(version, 'oop', scratch, '.rs-add-');
    const file = join(dir, 'src/use.ts');
    writeFileSync(join(dir, 'src/a.ts'), 'export const Hello = 1, Alpha = 2;\n');
    writeFileSync(join(dir, 'src/b.ts'), 'export default function Hello() {}\n');
    const before = '\uFEFFimport { Alpha } from "./a";\r\nexport const result = Hello;\r\n';
    writeFileSync(file, before);
    const runtime = new Runtime(createApplyIo);
    const stage = vi.spyOn(EditStore.prototype, 'stage');
    try {
      const { workspaceId } = await runtime.load(join(dir, 'tsconfig.json'));
      const preview = SPINE_TOOLS.find(t => t.name === 'add_import_preview');
      const apply = SPINE_TOOLS.find(t => t.name === 'add_import_apply');
      expect(preview).toBeDefined();
      const at = { file: 'src/use.ts', line: 2, character: 23, text: 'Hello', code: 2304 };
      const discovery = await preview!.run(runtime, at) as { fixes: (Fix & { moduleSpecifier: string })[] };
      expect(discovery).toMatchObject({ total: 2, omitted: 0, truncated: false });
      expect(discovery.fixes).toEqual(expect.arrayContaining([
        expect.objectContaining({ moduleSpecifier: './a', importedName: 'Hello', importForm: 'named', localName: 'Hello', typeOnly: false }),
        expect.objectContaining({ moduleSpecifier: './b', importedName: 'default', importForm: 'default', localName: 'Hello', typeOnly: false }),
      ]));
      expect(await preview!.run(runtime, { ...at, cap: 1 })).toMatchObject({ fixes: [discovery.fixes[0]], total: 2, omitted: 1, truncated: true });
      const { actionId, moduleSpecifier } = discovery.fixes[1]!;
      expect(actionId).toEqual(expect.any(String));
      const selected = { ...at, actionId, cap: 1 };
      writeFileSync(file, before + '// changed');
      await expect(preview!.run(runtime, selected)).rejects.toThrow(/stale/);
      expect(stage).not.toHaveBeenCalled();
      writeFileSync(file, before);
      const { editId } = await preview!.run(runtime, selected) as { editId: string };
      await expect(runtime.codeFixApply({ workspaceId, editId })).rejects.toThrow(/add_import_apply/);
      const result = await apply!.run(runtime, { workspaceId, editId }) as { sequence: number };
      expect(result).toMatchObject({ files: [at.file], diagnosticsDelta: { added: [], removed: [{ code: 2304 }] }, warnings: [] });
      const after = moduleSpecifier === './a' ? before.replace('Alpha', 'Alpha, Hello') :
        before.replace(';\r\n', ';\r\nimport Hello from "./b";\n');
      expect(readFileSync(file)).toEqual(Buffer.from(after));
      await runtime.revertBySequence({ workspaceId, sequence: result.sequence });
      expect(readFileSync(file)).toEqual(Buffer.from(before));
      const next = await preview!.run(runtime, { ...at, actionId: discovery.fixes[0]!.actionId }) as { editId: string };
      expect(await runtime.renameApplyWithVerify({ workspaceId, editId: next.editId })).toMatchObject({ reverted: false });
      await runtime.revertLast({ workspaceId });
      expect(readFileSync(file)).toEqual(Buffer.from(before));
    } finally { stage.mockRestore(); runtime.dispose(); }
  }, 60_000);

  it.each(['code_fix', 'fix_all'] as const)('%s selects the second diagnostic by UTF-16 character and preserves scope, authority, bytes and undo', async operation => {
    const all = operation === 'fix_all';
    const dir = matrixCopy(version, 'solution', scratch, '.rs-fix-');
    writeFileSync(join(dir, 'tsconfig.node.json'), JSON.stringify({ compilerOptions: { target: 'ES2022' }, include: ['src'] }));
    const file = join(dir, 'src/typo.ts');
    const line = 'export const result = [greetin, /* 😀 */ greting];';
    const before = '\uFEFFexport const greeting = 1;\r\n' + line + '\r\n';
    const sibling = join(dir, 'src/sibling.ts');
    writeFileSync(sibling, before);
    writeFileSync(file, before);
    const runtime = new Runtime(createApplyIo);
    try {
      const { workspaceId } = await runtime.load(join(dir, 'tsconfig.json'));
      const details = SPINE_TOOLS.find(t => t.name === 'diagnostic_details')!;
      const discovery = SPINE_TOOLS.find(t => t.name === 'code_fix_preview')!;
      const preview = SPINE_TOOLS.find(t => t.name === operation + '_preview')!;
      const apply = SPINE_TOOLS.find(t => t.name === operation + '_apply')!;
      expect(preview).toBeDefined();
      expect(apply).toBeDefined();
      const req = { file: 'src/typo.ts', line: 2, code: 2552, text: 'greting' };
      const { fixes, diagnostic } = await details.run(runtime, req) as { fixes: Fix[]; diagnostic: { character: number } };
      expect(diagnostic.character).toBe(line.indexOf('greting') + 1);
      const { fixName, actionId } = fixes[0]!;
      expect(fixName).toBe('spelling');
      expect(actionId).toEqual(expect.any(String));
      const at = { ...req, character: diagnostic.character };
      const stage = vi.spyOn(EditStore.prototype, 'stage');
      try {
        const discovered = await discovery.run(runtime, at);
        expect(discovered).toMatchObject({ fixes, total: 1, truncated: false, omitted: 0 });
        expect(discovered).not.toHaveProperty('editId');
        for (const selector of [{ actionId }, { fixName }, { actionId, fixName: 'other' }, { actionId, fixName, text: 'other' }]) {
          await expect(preview.run(runtime, { ...at, ...selector })).rejects.toThrow();
        }
        for (const character of [line.indexOf('😀') + 2, line.length + 2]) {
          await expect(preview.run(runtime, { ...at, character, ...(all && { fixName, actionId }) })).rejects.toThrow(/UTF-16 boundary/);
        }
        const selected = { ...at, actionId, fixName };
        writeFileSync(file, before + '// changed\r\n');
        await expect(preview.run(runtime, selected)).rejects.toThrow(/stale/);
        expect(stage).not.toHaveBeenCalled();
        writeFileSync(file, before);
        const summary = await preview.run(runtime, { ...selected, diffLimit: 0 }) as { editId: string };
        expect(summary).toMatchObject({ files: [{ fileName: req.file, changes: all ? 2 : 1 }] });
        const { editId } = summary;
        expect(readFileSync(file)).toEqual(Buffer.from(before));
        if (all) await expect(runtime.codeFixApply({ workspaceId, editId })).rejects.toThrow(/fix_all_apply/);
        else await expect(runtime.renameApply({ workspaceId, editId })).rejects.toThrow(/code_fix_apply/);
        const previous = process.env.TS_MCP_READONLY;
        try {
          process.env.TS_MCP_READONLY = '1';
          await expect(apply.run(runtime, { workspaceId, editId })).rejects.toThrow(/TS_MCP_READONLY/);
          expect(readFileSync(file)).toEqual(Buffer.from(before));
        } finally {
          if (previous === undefined) delete process.env.TS_MCP_READONLY;
          else process.env.TS_MCP_READONLY = previous;
        }
        const applied = await apply.run(runtime, { workspaceId, editId }) as { sequence: number };
        expect(applied).toMatchObject({ files: [req.file], diagnosticsDelta: { added: [], removed: all ? [{ code: 2552 }, { code: 2552 }] : [{ code: 2552 }] }, warnings: [] });
        const one = before.replace('greting', 'greeting');
        const expected = all ? one.replace('greetin,', 'greeting,') : one;
        expect(readFileSync(file)).toEqual(Buffer.from(expected));
        expect(readFileSync(sibling)).toEqual(Buffer.from(before));
        await runtime.revertBySequence({ workspaceId, sequence: applied.sequence });
        expect(readFileSync(file)).toEqual(Buffer.from(before));
        if (all) {
          const staged = await runtime.fixAllPreview(selected);
          const verified = await runtime.renameApplyWithVerify({ workspaceId, editId: staged.editId });
          expect(verified.reverted).toBe(false);
          expect(readFileSync(file)).toEqual(Buffer.from(expected));
          await runtime.revertLast({ workspaceId });
        }
        const next = await preview.run(runtime, selected) as { editId: string };
        writeFileSync(file, before + '// peer');
        await expect(apply.run(runtime, { workspaceId, editId: next.editId })).rejects.toThrow(/changed or unreadable/);
        expect(readFileSync(file, 'utf8')).toBe(before + '// peer');
        writeFileSync(file, before);
        writeFileSync(join(dir, 'tsconfig.app.json'), '{ broken owner');
        await expect(preview.run(runtime, selected)).rejects.toThrow(/tsconfig.app.json/);
      } finally { stage.mockRestore(); }
    } finally { runtime.dispose(); }
  }, 60_000);

  it('invalidates an action when only its imported class target changes and verifies the refreshed fix', async () => {
    const dir = matrixCopy(version, 'oop', scratch, '.rs-fix-');
    const file = join(dir, 'src/use.ts');
    const target = join(dir, 'src/model.ts');
    const call = 'export const value = new Model().missing;';
    const source = 'import { Model } from "./model";\n' + call + '\n';
    writeFileSync(file, source);
    const model = 'export class Model {}\n';
    writeFileSync(target, model);
    const runtime = new Runtime(createApplyIo);
    try {
      const { workspaceId } = await runtime.load(join(dir, 'tsconfig.json'));
      const at = { file, line: 2, character: call.indexOf('missing') + 1, code: 2339 };
      const select = async () => {
        const result = await runtime.codeFixPreview(at);
        if (!('fixes' in result)) throw new Error('expected discovery');
        const fix = result.fixes.find(f => f.description.includes('property'))!;
        return { ...at, actionId: fix.actionId, fixName: fix.fixName };
      };
      const stale = await select();
      const changed = model + '// unchanged insertion point\n';
      writeFileSync(target, changed);
      await expect(runtime.codeFixPreview(stale)).rejects.toThrow(/stale/);
      const preview = await runtime.codeFixPreview(await select());
      if (!('editId' in preview)) throw new Error('expected a selected preview');
      expect(preview.affectedFiles).toEqual([normalizePath(target)]);
      const result = await runtime.renameApplyWithVerify({ workspaceId, editId: preview.editId });
      expect(result.reverted).toBe(false);
      expect(readFileSync(file, 'utf8')).toBe(source);
      expect(readFileSync(target, 'utf8')).toContain('missing');
      await runtime.revertLast({ workspaceId });
      expect(readFileSync(target, 'utf8')).toBe(changed);
    } finally { runtime.dispose(); }
  }, 60_000);
});

describe.each(VERSIONS)('formatting on TypeScript %s', version => {
  it.each(['format_document', 'format_range'] as const)('%s replays compiler splices with exact preferences and restores BOM/CRLF', async operation => {
    const dir = matrixCopy(version, 'oop', scratch, '.rs-format-');
    const file = normalizePath(join(dir, 'src/format.ts'));
    const prefix = 'export const x=1;\r\nexport function f() {\r\n';
    const suffix = '}\r\nexport const y=2;\r\n';
    const body = 'return x+1;\r\n';
    const original = '\uFEFF' + prefix + body + suffix;
    writeFileSync(file, original);
    const selection = operation === 'format_range';
    const range = { start: { line: 3, character: 1 }, end: { line: 4, character: 1 } };
    const preferences = selection ? { newLineCharacter: '\n', tabSize: 2, indentSize: 5, convertTabsToSpaces: false }
      : { newLineCharacter: '\r\n', tabSize: 4, indentSize: 4, convertTabsToSpaces: true };
    const args = selection ? { file, range, ...preferences } : { file };
    const expected = selection ? prefix + '\t\t return x + 1;\r\n' + suffix
      : prefix.replace('x=1', 'x = 1') + '    return x + 1;\r\n' + suffix.replace('y=2', 'y = 2');
    const config = join(dir, 'tsconfig.json');
    const state = initState(config, 'ws_format');
    const rt = new Runtime(createApplyIo);
    beginRequest();
    try {
      const ls = ownerOf(state, file).getLanguageService();
      const options = { ...state.ts.getDefaultFormatCodeSettings(), ...preferences };
      const oracle = selection ? ls.getFormattingEditsForRange(file, prefix.length, prefix.length + body.length, options)
        : ls.getFormattingEditsForDocument(file, options);
      expect(applyChanges(original.slice(1), oracle)).toBe(expected);
      const method = selection ? 'getFormattingEditsForRange' : 'getFormattingEditsForDocument';
      const spy = vi.spyOn(ls, method);
      await handle(state, { ...args, kind: selection ? 'formatRangePreview' : 'formatDocumentPreview', previewSequence: 1 });
      expect(spy.mock.calls[0]!.at(-1)).toMatchObject(preferences);
      const { workspaceId } = await rt.load(config);
      const preview = await rt.formatPreview(operation, args);
      expect(preview.fileChanges).toEqual([{ fileName: file, textChanges: oracle }]);
      const apply = { workspaceId, editId: preview.editId };
      await expect(rt.formatApply(selection ? 'format_document' : 'format_range', apply)).rejects.toThrow(operation + '_apply');
      const result = await rt.formatApply(operation, apply);
      expect(result).toMatchObject({ warnings: [], diagnosticsDelta: { added: [], removed: [] } });
      expect(readFileSync(file, 'utf8')).toBe('\uFEFF' + expected);
      await rt.revertBySequence({ workspaceId, sequence: result.sequence });
      expect(readFileSync(file, 'utf8')).toBe(original);
      const second = await rt.formatPreview(operation, args);
      expect((await rt.renameApplyWithVerify({ workspaceId, editId: second.editId })).reverted).toBe(false);
      expect(readFileSync(file, 'utf8')).toBe('\uFEFF' + expected);
      await rt.revertLast({ workspaceId });
      expect(readFileSync(file, 'utf8')).toBe(original);
    } finally { endRequest(); for (const p of state.projects ?? []) p.evict(); rt.dispose(); }
  }, 60_000);

  it('rejects invalid endpoints, ineffective edits and whole batches crossing either selection boundary before pinning', async () => {
    const dir = matrixCopy(version, 'oop', scratch, '.rs-format-bounds-');
    const file = normalizePath(join(dir, 'src/format.ts'));
    writeFileSync(file, '//😀\r\nexport const x = 1;\r\n');
    const state = initState(join(dir, 'tsconfig.json'), 'ws_bounds');
    beginRequest();
    try {
      const ls = ownerOf(state, file).getLanguageService();
      const compiler = vi.spyOn(ls, 'getFormattingEditsForRange');
      const request = { kind: 'formatRangePreview', file, previewSequence: 1 };
      const start = { line: 2, character: 1 };
      const end = { line: 2, character: 7 };
      for (const range of [undefined, { start, end: start }, { start: end, end: start },
        { start: { line: 1, character: 4 }, end }, { start: { line: 1, character: 6 }, end }]) {
        await expect(handle(state, { ...request, range })).rejects.toThrow();
      }
      expect(compiler).not.toHaveBeenCalled();
      const valid = { ...request, range: { start, end } };
      await expect(handle(state, valid)).rejects.toThrow(/no text changes/);
      for (const span of [{ start: 5, length: 0 }, { start: 12, length: 0 }, { start: 11, length: 2 }]) {
        compiler.mockReturnValueOnce([{ span: { start: 6, length: 0 }, newText: ' ' }, { span, newText: ' ' }]);
        await expect(handle(state, valid)).rejects.toThrow(/outside the requested range/);
      }
      expect(state.pins.size).toBe(0);
    } finally { endRequest(); for (const p of state.projects ?? []) p.evict(); }
  });
});

const CLEANUP_CASES = [
  ['organize_imports', 'All', 'organizeImportsPreview'],
  ['remove_unused_imports', 'RemoveUnused', 'removeUnusedImportsPreview'],
] as const;
const IMPORT_BODY = 'export const answer  = zed + alpha + beta;\r\n';
const IMPORT_SEED = 'import { unused, zed, alpha } from "./z";\r\nimport { beta } from "./a";\r\n\r\n' + IMPORT_BODY;
const IMPORT_EXPECTED = {
  All: 'import { beta } from "./a";\r\nimport { alpha, zed } from "./z";\r\n\r\n' + IMPORT_BODY,
  RemoveUnused: 'import { zed, alpha } from "./z";\r\nimport { beta } from "./a";\r\n\r\n' + IMPORT_BODY,
};
function seedImports(dir: string): string {
  writeFileSync(join(dir, 'src/z.ts'), 'export const zed = 1; export const alpha = 2; export const unused = 3;\n');
  writeFileSync(join(dir, 'src/a.ts'), 'export const beta = 4;\n');
  const file = join(dir, 'src/imports.ts'); writeFileSync(file, '\uFEFF' + IMPORT_SEED); return file;
}

describe.each(VERSIONS)('import cleanup on TypeScript %s', version => {
  it.each(CLEANUP_CASES)('%s uses its compiler mode and reverts exact BOM/CRLF bytes', async (name, mode, kind) => {
    const tool = SPINE_TOOLS.find(t => t.name === name + '_preview');
    const applyTool = SPINE_TOOLS.find(t => t.name === name + '_apply');
    expect(tool, name + '_preview is registered').toBeDefined();
    expect(applyTool, name + '_apply is registered').toBeDefined();
    const dir = matrixCopy(version, 'oop', scratch, '.rs-import-');
    const file = seedImports(dir); const original = readFileSync(file);
    const other = readFileSync(join(dir, 'src/z.ts'));
    const state = initState(join(dir, 'tsconfig.json'), 'ws_oracle');
    let oracle: readonly TsFileTextChanges[];
    beginRequest();
    try {
      const owner = ownerOf(state, normalizePath(file));
      const source = owner.sourceFile(normalizePath(file));
      const ls = owner.getLanguageService() as { organizeImports(args: { type: 'file'; fileName: string; mode: string }, format: object, preferences: object): readonly TsFileTextChanges[] };
      oracle = ls.organizeImports({ type: 'file', fileName: source.fileName, mode }, { newLineCharacter: '\r\n', insertSpaceAfterOpeningAndBeforeClosingNonemptyBraces: true, insertSpaceAfterCommaDelimiter: true }, {});
      expect(oracle).toHaveLength(1);
      expect(applyChanges(source.text, oracle[0]!.textChanges)).toBe(IMPORT_EXPECTED[mode]);
    } finally { endRequest(); for (const p of state.projects ?? []) p.evict(); }
    const rt = new Runtime(createApplyIo);
    try {
      const loaded = await rt.load(join(dir, 'tsconfig.json')); expect(loaded.version).toBe(version);
      const preview = await rt.supervisor.request<EditPreview>(loaded.workspaceId, { kind, file, previewSequence: 1 });
      expect(preview.fileChanges).toEqual(oracle!.map(group => ({ fileName: normalizePath(group.fileName), textChanges: group.textChanges })));
      expect(preview.affectedFiles).toEqual([normalizePath(file)]);
      const summary = await tool!.run(rt, { workspaceId: loaded.workspaceId, file: 'src/imports.ts' }) as { editId: string; totalFiles: number };
      expect(summary.totalFiles).toBe(1); expect(readFileSync(file)).toEqual(original);
      const applied = await applyTool!.run(rt, { workspaceId: loaded.workspaceId, editId: summary.editId }) as { sequence: number; files: string[]; diagnosticsDelta: { added: unknown[] }; warnings: unknown[] };
      expect(applied.files).toEqual(['src/imports.ts']); expect(applied.warnings).toEqual([]); expect(applied.diagnosticsDelta.added).toEqual([]);
      expect(readFileSync(file, 'utf8')).toBe('\uFEFF' + IMPORT_EXPECTED[mode]); expect(readFileSync(join(dir, 'src/z.ts'))).toEqual(other);
      await rt.revertBySequence({ workspaceId: loaded.workspaceId, sequence: applied.sequence }); expect(readFileSync(file)).toEqual(original);
    } finally { rt.dispose(); }
  }, 60_000);
});


type ImportOperation = 'rename' | 'organize_imports' | 'remove_unused_imports';
const IMPORT_OPERATIONS: readonly ImportOperation[] = ['rename', 'organize_imports', 'remove_unused_imports'];
function importPreview(rt: Runtime, workspaceId: string | undefined, file: string, operation: ImportOperation): Promise<EditPreview> {
  if (operation === 'rename') return rt.renamePreview({ workspaceId, file, line: 4, text: 'answer', newName: 'renamedAnswer' });
  if (operation === 'organize_imports') return rt.organizeImportsPreview({ workspaceId, file });
  return rt.removeUnusedImportsPreview({ workspaceId, file });
}
function importApply(rt: Runtime, workspaceId: string | undefined, editId: string, operation: ImportOperation) {
  if (operation === 'rename') return rt.renameApply({ workspaceId, editId });
  if (operation === 'organize_imports') return rt.organizeImportsApply({ workspaceId, editId });
  return rt.removeUnusedImportsApply({ workspaceId, editId });
}
async function withImportWorkspace(version: string, factory: ConstructorParameters<typeof Runtime>[0], run: (rt: Runtime, workspaceId: string, file: string, dir: string) => Promise<void>): Promise<void> {
  const dir = matrixCopy(version, 'oop', scratch, '.rs-import-state-'); const file = seedImports(dir);
  const rt = new Runtime(factory);
  try { const loaded = await rt.load(join(dir, 'tsconfig.json')); expect(loaded.version).toBe(version); await run(rt, loaded.workspaceId, file, dir); }
  finally { rt.dispose(); }
}

describe.each(VERSIONS)('import cleanup on TypeScript %s lifecycle', version => {
  // All six directed edges are independently reachable paired-apply authorization boundaries.
  it.each(IMPORT_OPERATIONS.flatMap(producer => IMPORT_OPERATIONS.filter(consumer => consumer !== producer).map(consumer => [producer, consumer] as const)))
  ('%s edit refuses %s_apply before reads/consumption, then its matching apply succeeds', async (producer, consumer) => {
    const reads: string[] = [];
    await withImportWorkspace(version, root => { const io = createApplyIo(root); return { ...io, read: file => { reads.push(file); return io.read(file); } }; }, async (rt, workspaceId, file) => {
      const original = readFileSync(file); const request = vi.spyOn(rt.supervisor, 'request');
      const preview = await importPreview(rt, workspaceId, file, producer);
      await expect(importApply(rt, workspaceId, preview.editId, consumer)).rejects.toThrow(producer + '_apply');
      expect(reads).toEqual([]);
      expect(readFileSync(file)).toEqual(original);
      expect(request.mock.calls.filter(([, req]) => req.kind === 'retainEdits').at(-1)?.[1].editIds).toEqual([preview.editId]);
      const result = await importApply(rt, workspaceId, preview.editId, producer);
      expect(readFileSync(file)).not.toEqual(original);
      await expect(importApply(rt, workspaceId, preview.editId, producer)).rejects.toThrow(/consumed/);
      await rt.revertBySequence({ workspaceId, sequence: result.sequence }); expect(readFileSync(file)).toEqual(original);
      request.mockRestore();
    });
  }, 60_000);

  it.each(IMPORT_OPERATIONS)('generic apply_with_verify applies and undoes %s', async operation => {
    await withImportWorkspace(version, createApplyIo, async (rt, workspaceId, file) => {
      const before = readFileSync(file); const preview = await importPreview(rt, workspaceId, file, operation);
      const verify = SPINE_TOOLS.find(t => t.name === 'apply_with_verify')!;
      const result = await verify.run(rt, { workspaceId, editId: preview.editId }) as { sequence: number; reverted: boolean; diagnosticsDelta: { added: unknown[] }; warnings: unknown[] };
      expect(result.reverted).toBe(false); expect(result.diagnosticsDelta.added).toEqual([]); expect(result.warnings).toEqual([]);
      expect(readFileSync(file)).not.toEqual(before); await rt.revertLast({ workspaceId }); expect(readFileSync(file)).toEqual(before);
    });
  }, 60_000);

  it.each(CLEANUP_CASES)('%s retains read-only IDs and rejects same-length stale/deleted/unreadable bytes without writes', async (name) => {
    await withImportWorkspace(version, createApplyIo, async (rt, workspaceId, file) => {
      const original = readFileSync(file); const saved = process.env.TS_MCP_READONLY;
      try {
        const preview = await importPreview(rt, workspaceId, file, name);
        process.env.TS_MCP_READONLY = '1';
        await expect(importApply(rt, workspaceId, preview.editId, name)).rejects.toThrow(/TS_MCP_READONLY/); expect(readFileSync(file)).toEqual(original);
        if (saved === undefined) delete process.env.TS_MCP_READONLY; else process.env.TS_MCP_READONLY = saved;
        const applied = await importApply(rt, workspaceId, preview.editId, name); await rt.revertBySequence({ workspaceId, sequence: applied.sequence });
      } finally { if (saved === undefined) delete process.env.TS_MCP_READONLY; else process.env.TS_MCP_READONLY = saved; }
    });
    for (const failure of ['stale', 'deleted', 'unreadable'] as const) {
      let unreadable = false;
      await withImportWorkspace(version, root => { const io = createApplyIo(root); return { ...io, read: file => { if (unreadable) throw new Error('injected unreadable source'); return io.read(file); } }; }, async (rt, workspaceId, file) => {
        const original = readFileSync(file); const next = await importPreview(rt, workspaceId, file, name);
        if (failure === 'stale') writeFileSync(file, original.toString('utf8').replace('answer', 'answex')); else if (failure === 'deleted') unlinkSync(file); else unreadable = true;
        await expect(importApply(rt, workspaceId, next.editId, name)).rejects.toThrow(/changed or unreadable since preview/);
        expect(existsSync(file)).toBe(failure !== 'deleted'); if (failure === 'stale') expect(readFileSync(file, 'utf8')).toContain('answex'); if (failure === 'unreadable') expect(readFileSync(file)).toEqual(original);
        await expect(importApply(rt, workspaceId, next.editId, name)).rejects.toThrow(/consumed/);
      });
    }
  }, 60_000);

  it.each(CLEANUP_CASES)('%s enforces explicit writer and exact producing workspace while implicit previews require one workspace', async name => {
    await withImportWorkspace(version, createApplyIo, async (rt, workspaceId, file) => {
      const preview = await importPreview(rt, undefined, file, name);
      await expect(importApply(rt, undefined, preview.editId, name)).rejects.toThrow(/workspaceId/);
      const sibling = matrixCopy(version, 'oop', scratch, '.rs-import-sibling-'); seedImports(sibling);
      const other = await rt.load(join(sibling, 'tsconfig.json'));
      await expect(importPreview(rt, undefined, file, name)).rejects.toThrow(/workspaceId/);
      await expect(importApply(rt, other.workspaceId, preview.editId, name)).rejects.toThrow(/unknown editId:/);
      const applied = await importApply(rt, workspaceId, preview.editId, name); await rt.revertBySequence({ workspaceId, sequence: applied.sequence });
    });
  }, 60_000);

  it.each(CLEANUP_CASES)('%s restores a failed write and consumes the preview', async name => {
    let fail = false;
    await withImportWorkspace(version, root => { const io = createApplyIo(root); return { ...io, write: (file, text) => { io.write(file, text); if (fail) { fail = false; throw new Error('injected cleanup write failure'); } } }; }, async (rt, workspaceId, file) => {
      const before = readFileSync(file); const preview = await importPreview(rt, workspaceId, file, name); fail = true;
      await expect(importApply(rt, workspaceId, preview.editId, name)).rejects.toThrow(/injected cleanup write failure/); expect(readFileSync(file)).toEqual(before);
      await expect(importApply(rt, workspaceId, preview.editId, name)).rejects.toThrow(/consumed/);
    });
  }, 60_000);

  it.each(CLEANUP_CASES)('%s rejects missing/directory/unowned/outside-root inputs without staging', async (name, _mode, kind) => {
    await withImportWorkspace(version, createApplyIo, async (rt, workspaceId, file, dir) => {
      const unowned = join(dir, 'unowned.ts'); writeFileSync(unowned, 'export {};'); writeFileSync(join(dir, 'src/import-only.ts'), 'import "../unowned";');
      const stage = vi.spyOn(EditStore.prototype, 'stage');
      try {
        for (const [input, error] of [[join(dir, 'src/missing.ts'), /not found|does not exist|cannot read/i], [join(dir, 'src'), /directory|regular file/i], [unowned, /No registered project owns/i], [join(dir, '../external.ts'), /outside|escape/i]] as const) {
          await expect(importPreview(rt, workspaceId, input, name)).rejects.toThrow(error);
        }
        expect(stage).not.toHaveBeenCalled();
        for (const previewSequence of [undefined, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) await expect(rt.supervisor.request(workspaceId, { kind, file, previewSequence })).rejects.toThrow(/previewSequence/);
      } finally { stage.mockRestore(); }
    });
  }, 60_000);

  it.each(CLEANUP_CASES)('%s refuses no-effect actions and distinguishes sort-only changes', async (name, mode) => {
    await withImportWorkspace(version, createApplyIo, async (rt, workspaceId, file) => {
      const text = IMPORT_SEED.replace('unused, ', ''); writeFileSync(file, text);
      await rt.supervisor.request(workspaceId, { kind: 'invalidate', fileNames: [file] });
      const stage = vi.spyOn(EditStore.prototype, 'stage');
      try {
        if (mode === 'All') { const p = await importPreview(rt, workspaceId, file, name); const r = await importApply(rt, workspaceId, p.editId, name); expect(readFileSync(file, 'utf8')).toBe(IMPORT_EXPECTED.All); await rt.revertBySequence({ workspaceId, sequence: r.sequence }); }
        else { await expect(importPreview(rt, workspaceId, file, name)).rejects.toThrow(/no text changes/); expect(stage).not.toHaveBeenCalled(); }
        writeFileSync(file, IMPORT_EXPECTED.All); await rt.supervisor.request(workspaceId, { kind: 'invalidate', fileNames: [file] }); stage.mockClear();
        await expect(importPreview(rt, workspaceId, file, name)).rejects.toThrow(/no text changes/); expect(stage).not.toHaveBeenCalled();
      } finally { stage.mockRestore(); }
    });
  }, 60_000);

  it('refuses foreign/new-file/invalid compiler output before diagnostics or pinning and accepts same-key spelling', async () => {
    const dir = matrixCopy(version, 'oop', scratch, '.rs-import-refusal-'); const file = seedImports(dir);
    const state = initState(join(dir, 'tsconfig.json'), 'ws_refusal'); beginRequest();
    try {
      const owner = ownerOf(state, normalizePath(file)); const source = owner.sourceFile(normalizePath(file));
      const diagnostics = vi.fn(async () => []);
      for (const change of [
        { fileName: join(dir, 'src/a.ts'), textChanges: [{ span: { start: 0, length: 0 }, newText: 'x' }] },
        { fileName: source.fileName, isNewFile: true, textChanges: [] },
        { fileName: source.fileName, textChanges: [{ span: { start: source.text.length + 1, length: 1 }, newText: '' }] },
      ]) {
        const build = () => buildImportCleanupPreview({ organizeImports: () => [change] }, state.workspaceId, source, 'All', diagnostics);
        await expect(previewAndPin(state, [owner], 1, build)).rejects.toThrow(); expect(diagnostics).not.toHaveBeenCalled(); expect(state.pins.size).toBe(0);
      }
      const spelling = process.platform === 'win32' ? source.fileName.toUpperCase().replaceAll('/', '\\') : source.fileName;
      const good = await buildImportCleanupPreview({ organizeImports: () => [{ fileName: spelling, textChanges: [{ span: { start: 0, length: 0 }, newText: '// owned\n' }] }] }, state.workspaceId, source, 'All', diagnostics);
      expect(good.affectedFiles).toEqual([normalizePath(spelling)]); expect(diagnostics).toHaveBeenCalledOnce();
      const sameKey = process.platform === 'win32' ? file.toUpperCase().replaceAll('/', '\\') : file;
      const sameSource = await handle(state, { kind: 'removeUnusedImportsPreview', file: sameKey, previewSequence: 2 }) as EditPreview;
      expect(sameSource.affectedFiles.map(pathKey)).toEqual([pathKey(file)]);
      const pinnedBeforeRefusal = new Map(state.pins);
      const spy = vi.spyOn(owner, 'sourceFile').mockReturnValue({ ...source, fileName: join(dir, 'src/a.ts') });
      try { await expect(handle(state, { kind: 'organizeImportsPreview', file, previewSequence: 3 })).rejects.toThrow(/configured owned Program filename/); expect(state.pins).toEqual(pinnedBeforeRefusal); } finally { spy.mockRestore(); }
    } finally { endRequest(); for (const p of state.projects ?? []) p.evict(); }
  }, 60_000);

  it('generic verification auto-reverts real compiler removal that creates a global diagnostic', async () => {
    await withImportWorkspace(version, createApplyIo, async (rt, workspaceId, file, dir) => {
      const seed = 'import { unused } from "./z";\nconst collision = 1;\n';
      writeFileSync(file, seed); writeFileSync(join(dir, 'src/global.ts'), 'const collision = 2;\n');
      await rt.supervisor.request(workspaceId, { kind: 'invalidate', fileNames: [file] });
      const preview = await rt.removeUnusedImportsPreview({ workspaceId, file });
      const result = await rt.renameApplyWithVerify({ workspaceId, editId: preview.editId });
      expect(result.reverted).toBe(true); expect(result.addedDiagnostics?.some(d => d.code === 2451)).toBe(true); expect(readFileSync(file, 'utf8')).toBe(seed);
    });
  }, 60_000);
});


describe.each(VERSIONS)('import cleanup on TypeScript %s overlapping lifecycle', version => {
  it.each(CLEANUP_CASES)('%s keeps pending and staged pins scoped across mixed-operation replies', async (name, _mode, kind) => {
    await withImportWorkspace(version, createApplyIo, async (rt, workspaceId, file, dir) => {
      const otherFile = join(dir, 'src/other.ts'); writeFileSync(otherFile, '\uFEFF' + IMPORT_SEED);
      const renameFile = join(dir, 'src/rename.ts'); writeFileSync(renameFile, 'export const marker = 1;\n');
      const ready = gate(); const release = gate(); const dispatch = rt.supervisor.request.bind(rt.supervisor);
      const snapshots: { editIds: string[]; pendingSequences: number[]; issuedThrough: number; syncSequence: number; pinned: number }[] = [];
      const request = vi.spyOn(rt.supervisor, 'request').mockImplementation(async (id, req) => {
        if (req.kind === kind && req.file === normalizePath(file)) {
          const preview = await dispatch<EditPreview>(id, req); ready.open(); await release.wait;
          return { ...preview, operation: 'rename' }; // Worker metadata cannot change host operation authority.
        }
        const result = await dispatch(id, req);
        if (req.kind === 'retainEdits') snapshots.push({ ...req, pinned: (result as { pinned: number }).pinned } as typeof snapshots[number]);
        return result;
      });
      const pending = importPreview(rt, workspaceId, file, name);
      try {
        await ready.reached(pending);
        const rename = await rt.renamePreview({ workspaceId, file: renameFile, line: 1, text: 'marker', newName: 'renamedMarker' });
        expect(snapshots.at(-1)).toMatchObject({ editIds: [rename.editId], pendingSequences: [1], issuedThrough: 2, pinned: 2 });
        const otherOperation = name === 'organize_imports' ? 'remove_unused_imports' : 'organize_imports';
        const other = await importPreview(rt, workspaceId, otherFile, otherOperation);
        expect(snapshots.at(-1)).toMatchObject({ editIds: [rename.editId, other.editId], pendingSequences: [1], issuedThrough: 3, pinned: 3 });
        release.open(); const preview = await pending;
        expect(snapshots.at(-1)).toMatchObject({ editIds: [rename.editId, other.editId, preview.editId], pendingSequences: [], pinned: 3 });
        await expect(rt.renameApply({ workspaceId, editId: preview.editId })).rejects.toThrow(name + '_apply'); expect(snapshots.at(-1)?.pinned).toBe(3);
        await importApply(rt, workspaceId, preview.editId, name); expect(snapshots.at(-1)?.pinned).toBe(2);
        await rt.renameApply({ workspaceId, editId: rename.editId }); expect(snapshots.at(-1)?.pinned).toBe(1);
        await importApply(rt, workspaceId, other.editId, otherOperation); expect(snapshots.at(-1)?.pinned).toBe(0);
        expect(snapshots.map(snapshot => snapshot.syncSequence)).toEqual(snapshots.map((_, i) => i + 1));
        expect(request.mock.calls.find(([, req]) => req.kind === kind)?.[1]).toMatchObject({ kind, previewSequence: 1 });
      } finally { release.open(); await Promise.allSettled([pending]); request.mockRestore(); }
    });
  }, 60_000);

  it.each(CLEANUP_CASES.flatMap(operation => (['sibling', 'closed', 'replaced'] as const).map(scenario => [operation[0], scenario] as const)))
  ('%s summary retains its producer after awaited pin sync (%s)', async (name, scenario) => {
    await withImportWorkspace(version, createApplyIo, async (rt, workspaceId, file, dir) => {
      const ready = gate(); const release = gate(); const dispatch = rt.supervisor.request.bind(rt.supervisor);
      let held = false;
      const request = vi.spyOn(rt.supervisor, 'request').mockImplementation(async (id, req) => {
        const result = await dispatch(id, req);
        if (id === workspaceId && req.kind === 'retainEdits' && !held) { held = true; ready.open(); await release.wait; }
        return result;
      });
      const tool = SPINE_TOOLS.find(t => t.name === name + '_preview')!;
      const pending = Promise.resolve(tool.run(rt, { file, cap: 1 }));
      try {
        await ready.reached(pending);
        const sibling = matrixCopy(version, 'oop', scratch, '.rs-import-summary-'); seedImports(sibling); await rt.load(join(sibling, 'tsconfig.json'));
        if (scenario !== 'sibling') { rt.close(workspaceId); if (scenario === 'replaced') await rt.load(join(dir, 'tsconfig.json')); }
        release.open();
        if (scenario === 'sibling') {
          const summary = await pending as { workspaceId: string; files: { fileName: string }[]; diff: string };
          expect(summary.workspaceId).toBe(workspaceId); expect(summary.files[0]!.fileName).toBe('src/imports.ts'); expect(summary.diff).toContain('Index: src/imports.ts'); expect(summary.diff).not.toContain(normalizePath(dir));
        } else await expect(pending).rejects.toMatchObject({ code: 'UnknownWorkspace', workspaceId });
      } finally { release.open(); await Promise.allSettled([pending]); request.mockRestore(); }
    });
  }, 60_000);

  it.each(CLEANUP_CASES)('%s uses the first configured healthy owner and refuses a broken owner despite a healthy sibling', async (_name, _mode, kind) => {
    const dir = matrixCopy(version, 'solution', scratch, '.rs-import-owners-'); const file = seedImports(dir);
    const nodeConfig = join(dir, 'tsconfig.node.json');
    writeFileSync(nodeConfig, JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler' }, include: ['src', 'vite.config.ts'] }));
    const state = initState(join(dir, 'tsconfig.json'), 'ws_owner'); beginRequest();
    try {
      const owner = ownerOf(state, normalizePath(file)); expect(owner.node.path).toBe(normalizePath(join(dir, 'tsconfig.app.json')));
      const sibling = state.projects!.find(project => project.node.path === normalizePath(nodeConfig))!;
      const siblingLs = vi.spyOn(sibling, 'getLanguageService').mockImplementation(() => { throw new Error('cleanup must not query sibling'); });
      try {
        const first = await handle(state, { kind, file, previewSequence: 1 }) as EditPreview;
        expect(state.pins.get(first.editId)?.projectKeys).toEqual(new Set([pathKey(owner.node.path)])); expect(siblingLs).not.toHaveBeenCalled();
        writeFileSync(nodeConfig, '{ broken sibling');
        const healthy = await handle(state, { kind, file, previewSequence: 2 }) as EditPreview; expect(healthy.affectedFiles).toEqual([normalizePath(file)]);
        writeFileSync(nodeConfig, JSON.stringify({ compilerOptions: { target: 'ES2022' }, include: ['src', 'vite.config.ts'] }));
        writeFileSync(join(dir, 'tsconfig.app.json'), '{ broken owner');
        await expect(handle(state, { kind, file, previewSequence: 3 })).rejects.toThrow(/tsconfig.app.json/);
        expect(state.pins.size).toBe(2);
      } finally { siblingLs.mockRestore(); }
    } finally { endRequest(); for (const project of state.projects ?? []) project.evict(); }
  }, 60_000);

  it('matches compiler re-export organization and preserves ambient body bytes', async () => {
    await withImportWorkspace(version, createApplyIo, async (rt, workspaceId, file, dir) => {
      const body = 'declare global { interface CleanupAmbient { field: string } }\n';
      const seed = 'export { zed, alpha } from "./z";\nexport { beta } from "./a";\n' + body; writeFileSync(file, seed); await rt.supervisor.request(workspaceId, { kind: 'invalidate', fileNames: [file] });
      const p = await rt.organizeImportsPreview({ workspaceId, file });
      expect(applyChanges(seed, p.fileChanges[0]!.textChanges)).toBe('export { beta } from "./a";\nexport { alpha, zed } from "./z";\n' + body);
      const r = await rt.organizeImportsApply({ workspaceId, editId: p.editId }); expect(r.diagnosticsDelta?.added).toEqual([]); expect(readFileSync(file, 'utf8').endsWith(body)).toBe(true);
      await rt.revertBySequence({ workspaceId, sequence: r.sequence }); expect(readFileSync(file, 'utf8')).toBe(seed);
    });
  }, 60_000);
});

describe('import cleanup on TypeScript 5.9.3 shared staged authority', () => {
  it('mixed 26-preview FIFO eviction retains authority and tombstones in the existing store', async () => {
    await withImportWorkspace('5.9.3', createApplyIo, async (rt, workspaceId, file) => {
      const dispatch = rt.supervisor.request.bind(rt.supervisor); const pins: number[] = [];
      const request = vi.spyOn(rt.supervisor, 'request').mockImplementation(async (id, req) => { const result = await dispatch(id, req); if (req.kind === 'retainEdits') pins.push((result as { pinned: number }).pinned); return result; });
      try {
        const previews: { id: string; operation: ImportOperation }[] = [];
        for (let index = 0; index <= MAX_STAGED_PREVIEWS; index++) { const operation = IMPORT_OPERATIONS[index % 3]!; previews.push({ id: (await importPreview(rt, workspaceId, file, operation)).editId, operation }); }
        expect(pins.at(-1)).toBe(25);
        await expect(importApply(rt, workspaceId, previews[0]!.id, previews[0]!.operation)).rejects.toThrow(/evicted/);
        const next = previews[1]!; await expect(rt.renameApply({ workspaceId, editId: next.id })).rejects.toThrow(next.operation + '_apply');
        const applied = await importApply(rt, workspaceId, next.id, next.operation); expect(pins.at(-1)).toBe(24); await rt.revertBySequence({ workspaceId, sequence: applied.sequence });
        const raw = new EditStore(workspaceId);
        const preview = await importPreview(rt, workspaceId, file, 'organize_imports'); expect(preview).not.toHaveProperty('operation'); raw.stage(preview);
        expect(() => raw.requireOperation(preview.editId, 'organize_imports')).toThrow(/no trusted producing operation/); expect(raw.liveEditIds()).toEqual([preview.editId]);
      } finally { request.mockRestore(); }
    });
  }, 60_000);
});


describe.each(VERSIONS)('import cleanup on TypeScript %s owned alias selection', version => {
  it.each(CLEANUP_CASES)('%s refuses unowned physical aliases and canonical names that lose configured ownership', async (_name, _mode, kind) => {
    const dir = matrixCopy(version, 'oop', scratch, '.rs-import-alias-'); const file = seedImports(dir);
    const alias = join(dir, 'alias'); symlinkSync(join(dir, 'src'), alias, 'junction');
    const aliasFile = join(alias, 'imports.ts');
    const state = initState(join(dir, 'tsconfig.json'), 'ws_alias'); beginRequest();
    try {
      await expect(handle(state, { kind, file: aliasFile, previewSequence: 1 })).rejects.toThrow(/No registered project owns/); expect(state.pins.size).toBe(0);
    } finally { endRequest(); for (const project of state.projects ?? []) project.evict(); }
    writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler' }, files: ['alias/imports.ts'] }));
    const aliasState = initState(join(dir, 'tsconfig.json'), 'ws_canonical'); beginRequest();
    try {
      await expect(handle(aliasState, { kind, file, previewSequence: 1 })).rejects.toThrow(/No registered project owns/); expect(aliasState.pins.size).toBe(0);
    } finally { endRequest(); for (const project of aliasState.projects ?? []) project.evict(); }
  }, 60_000);
});
