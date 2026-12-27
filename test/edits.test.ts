import { describe, expect, it, vi } from 'vitest';
import { previewAndPin } from '../src/worker/handlers/edits.js';
import { initState } from '../src/worker/context.js';
import { hashContent } from '../src/core/hash.js';
import { InvalidChangeError, OverlappingChangeError } from '../src/core/splice.js';
import {
  assertValidIdentifier,
  buildFileTextPreview,
  buildRenamePreview,
  InvalidIdentifierError,
  NotRenameableError,
  type RenameLanguageService,
} from '../src/compiler/edits.js';
import type { TsRenameInfo, TsRenameLocation } from '../src/compiler/ts-types.js';
import { InvalidArgumentError, SourceUnreadableError } from '../src/core/request-errors.js';
import { errorCodeOf } from '../src/core/error-codes.js';

// A stub LanguageService: buildRenamePreview's own logic (grouping, de-dup, prefix/suffix,
// preconditions) is what is under test here, independent of a real compiler.
const SRC = 'let a = 1; a = a + 1;';
const stub = (locations: TsRenameLocation[] | undefined, canRename = true) => ({
  getRenameInfo: (): TsRenameInfo =>
    canRename ? { canRename, triggerSpan: { start: 4, length: 1 } } : { canRename, localizedErrorMessage: 'nope' },
  findRenameLocations: () => locations,
  getSemanticDiagnostics: () => [],
  getSyntacticDiagnostics: () => [],
});
const preview = (ls: RenameLanguageService, name = 'b') => buildRenamePreview(ls, 'ws_1', 'C:/r/a.ts', 4, name, () => SRC, async () => []);
const loc = (start: number, extra: object = {}) => ({ fileName: 'C:\\r\\a.ts', textSpan: { start, length: 1 }, ...extra });

describe('buildRenamePreview', () => {
  it('de-duplicates identical spans (equal spans would trip the splice overlap guard at apply time)', async () => {
    const p = await preview(stub([loc(4), loc(4), loc(11), loc(11), loc(15)]));
    expect(p.fileChanges).toHaveLength(1);
    expect(p.fileChanges[0]!.textChanges.map((c) => c.span.start).sort((x, y) => x - y)).toEqual([4, 11, 15]);
  });

  it('normalizes file names so two spellings of one file are ONE fileChange', async () => {
    const p = await preview(stub([{ ...loc(4), fileName: 'C:\\r\\a.ts' }, { ...loc(11), fileName: 'C:/r/a.ts' }]));
    expect(p.fileChanges).toHaveLength(1);
    expect(p.affectedFiles).toEqual(['C:/r/a.ts']);
  });

  it('wraps the new name in the location prefix/suffix text', async () => {
    const p = await preview(stub([loc(4, { prefixText: 'a: ' }), loc(11, { suffixText: ' as a' })]));
    expect(p.fileChanges[0]!.textChanges.map((c) => c.newText).sort()).toEqual(['a: b', 'b as a']);
  });

  it('guards exactly the affected files with a hash of the text the spans refer to', async () => {
    const p = await preview(stub([loc(4)]));
    expect(Object.keys(p.preconditions)).toEqual(p.affectedFiles);
  });

  it('two different texts for one span are a named OverlappingChange refusal', async () => {
    const err = await preview(stub([loc(4, { prefixText: 'a: ' }), loc(4)])).catch((e: unknown) => e);
    expect(err).toMatchObject({
      name: 'ConflictingRenameLocationsError',
      message: 'Conflicting rename locations for C:/r/a.ts at 4+1: "a: b" vs "b"',
    });
    expect(errorCodeOf(err)).toBe('OverlappingChange');
  });

  it('no rename locations is a clean error, not an empty (silently no-op) edit', async () => {
    await expect(preview(stub([]))).rejects.toThrowError(NotRenameableError);
    await expect(preview(stub(undefined))).rejects.toThrowError(NotRenameableError);
  });

  it('canRename=false surfaces the compiler reason', async () => {
    await expect(preview(stub([loc(4)], false))).rejects.toThrowError(/nope/);
  });
});

describe('buildRenamePreview: diagnosticsBefore', () => {
  it('comes from the injected owner-routed callback for exactly the affected files, not from the request project', async () => {
    const asked: string[][] = [];
    const marker = { file: 'C:/r/a.ts', code: 2304, message: 'from the owner', start: 1 };
    const throwing = { ...stub([loc(4)]), getSemanticDiagnostics: () => { throw new Error('must not ask the request project'); }, getSyntacticDiagnostics: () => { throw new Error('must not ask the request project'); } };
    const p = await buildRenamePreview(throwing, 'ws_1', 'C:/r/a.ts', 4, 'b', () => SRC, async (files) => { asked.push(files); return [marker]; });
    expect(p.diagnosticsBefore).toEqual([marker]);
    expect(asked).toEqual([['C:/r/a.ts']]);
  });
});

describe('buildRenamePreview: unreadable affected file', () => {
  it('rejects with SourceUnreadableError naming the file instead of hashing/splicing empty text', async () => {
    const two = stub([loc(4), { fileName: 'C:/r/b.ts', textSpan: { start: 0, length: 1 } }]);
    const reader = (f: string) => (f === 'C:/r/b.ts' ? undefined : SRC);
    let diagnosticsAsked = false;
    const result = buildRenamePreview(two, 'ws_1', 'C:/r/a.ts', 4, 'b', reader, async () => {
      diagnosticsAsked = true;
      return [];
    });
    await expect(result).rejects.toThrowError(SourceUnreadableError);
    await expect(result).rejects.toThrowError('cannot read C:/r/b.ts: rename touches it but no source text is available');
    expect(diagnosticsAsked).toBe(false);
  });
});

it('keeps the missing trigger distinct from an unreadable affected file', async () => {
  const ls = stub([{ ...loc(4), fileName: 'C:/r/b.ts' }]);
  const result = await buildRenamePreview(ls, 'ws_1', 'C:/r/a.ts', 4, 'b',
    name => name === 'C:/r/a.ts' ? undefined : SRC, async () => []);
  expect(result.affectedFiles).toEqual(['C:/r/b.ts']);
});

describe('buildRenamePreview: same span, different text', () => {
  it('two locations with the same span but DIFFERENT newText are a clear error (never silently pick one)', async () => {
    await expect(preview(stub([loc(4, { prefixText: 'a: ' }), loc(4)]))).rejects.toThrowError(/conflicting rename locations.*4/i);
  });

  it('identical duplicates still de-duplicate, prefix/suffix included', async () => {
    const p = await preview(stub([loc(4, { prefixText: 'a: ' }), loc(4, { prefixText: 'a: ' })]));
    expect(p.fileChanges[0]!.textChanges).toHaveLength(1);
  });
});

describe('buildFileTextPreview', () => {
  const a = 'C:/r/a.ts';
  const b = 'C:/r/b.ts';
  const insert = { span: { start: 0, length: 0 }, newText: 'x' };
  const first = { fileName: a, textChanges: [insert] };
  const second = { fileName: b, textChanges: [insert] };
  const replace = { span: { start: 0, length: 1 }, newText: 'z' };

  it('captures every snapshot before diagnostics and preserves repeated insertions in compiler order', async () => {
    const sources = new Map([[a, 'a\n'], [b, 'b\n']]);
    const diagnosticsOf = vi.fn(async (_files: string[]) => {
      sources.clear();
      await Promise.resolve();
      return [];
    });
    const last = { ...insert, newText: 'y' };
    const preview = await buildFileTextPreview('ws_1', {
      changes: [first, second, { fileName: 'C:\\r\\a.ts', textChanges: [insert, last] }],
    }, name => sources.get(name), diagnosticsOf);
    expect(preview.fileChanges).toEqual([{ fileName: a, textChanges: [insert, insert, last] }, second]);
    expect(preview.affectedFiles).toEqual([a, b]);
    expect(preview.preconditions).toEqual({ [a]: hashContent('a\n'), [b]: hashContent('b\n') });
    expect(preview.diff).toContain('-a\n+xxya\n');
    expect(preview.diff).toContain('-b\n+xb\n');
    expect(diagnosticsOf.mock.calls).toEqual([[[a, b]]]);
  });

  const unchanged = { fileName: a, textChanges: [{ ...replace, newText: 'a' }] };
  it('retains unchanged members of a changed batch', async () => {
    const preview = await buildFileTextPreview('ws_1', { changes: [unchanged, second] },
      () => 'a', async () => []);
    expect(preview.fileChanges).toEqual([unchanged, second]);
    expect(preview.affectedFiles).toEqual([a, b]);
  });

  it.each([
    ['missing second source', { changes: [first, second] }, SourceUnreadableError],
    ['overlapping replacements', { changes: [first, { fileName: a, textChanges: [replace, replace] }] }, OverlappingChangeError],
    ['out-of-range span', { changes: [first, { fileName: a, textChanges: [{ ...replace, span: { start: 5, length: 1 } }] }] }, InvalidChangeError],
    ['new file in mixed batch', { changes: [first, { ...second, isNewFile: true }] }, InvalidArgumentError],
    ['compiler commands', { changes: [first], commands: [{}] }, InvalidArgumentError],
    ['empty batch', { changes: [] }, InvalidArgumentError],
    ['unchanged batch', { changes: [unchanged] }, InvalidArgumentError],
  ] as const)('refuses %s before diagnostics or pinning', async (_, action, error) => {
    const state = initState('test/fixtures/oop/tsconfig.json', 'ws_1');
    const diagnosticsOf = vi.fn(async () => []);
    const result = previewAndPin(state, [], 1, workspaceId =>
      buildFileTextPreview(workspaceId, action, name => name === b ? undefined : 'a', diagnosticsOf),
    );
    await expect(result).rejects.toThrowError(error);
    expect(diagnosticsOf).not.toHaveBeenCalled();
    expect(state.pins.size).toBe(0);
  });

  it('does not pin when diagnostics reject', async () => {
    const state = initState('test/fixtures/oop/tsconfig.json', 'ws_1');
    const failure = new Error('diagnostics failed');
    const result = previewAndPin(state, [], 1, workspaceId =>
      buildFileTextPreview(workspaceId, { changes: [first] }, () => 'a', async () => { throw failure; }),
    );
    await expect(result).rejects.toBe(failure);
    expect(state.pins.size).toBe(0);
  });
});

describe('assertValidIdentifier', () => {
  it.each([
    'eval', 'arguments', // illegal binding names in strict code / every ES module
    'let', 'static', 'implements', 'interface', 'package', 'private', 'protected', 'public', 'yield', 'await', // strict-mode reserved words
    'class', 'enum', 'null', 'true', 'false', 'this', 'new', 'delete',
  ])('rejects %j as a reserved word', (name) => {
    expect(() => assertValidIdentifier(name)).toThrowError(new InvalidIdentifierError(name, 'reserved word'));
  });

  it.each(['café', 'π', '_', '$', 'a1', '$_x', 'ünï', 'ab‌c', 'async', 'of', 'type', 'evaluate', 'argumentsList'])(
    'accepts the legitimate identifier %j',
    (name) => {
      expect(() => assertValidIdentifier(name)).not.toThrow();
    },
  );

  it.each([['', 'empty'], ['1abc', 'not an identifier'], ['a-b', 'not an identifier'], ['x;y', 'not an identifier'], ['a b', 'not an identifier'], [String.raw`a\b`, 'not an identifier']])(
    'rejects %j with the reason %j',
    (name, reason) => {
      expect(() => assertValidIdentifier(name)).toThrowError(new InvalidIdentifierError(name, reason));
    },
  );
});
