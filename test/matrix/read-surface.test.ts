import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { rawDiagnostics } from '../../src/compiler/diagnostics.js';
import { buildFileTextPreview } from '../../src/compiler/edits.js';
import { beginRequest, endRequest } from '../../src/compiler/project.js';
import { normalizePath, pathKey } from '../../src/core/paths.js';
import { initState, ownerOf } from '../../src/worker/context.js';
import { handle } from '../../src/worker/handlers.js';
import { previewAndPin } from '../../src/worker/handlers/edits.js';
import { resolveTypeScript } from '../../src/compiler/resolve-typescript.js';
import { sourcePositions } from '../../src/compiler/source-positions.js';
import { scanCodeIdentifiers, codeIdentifiers, describeSpan, resolveToken } from '../../src/core/position.js';
import { buildKindNamer } from '../../src/core/syntax-kind-names.js';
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
