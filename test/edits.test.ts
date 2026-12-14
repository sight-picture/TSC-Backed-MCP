import { describe, expect, it } from 'vitest';
import {
  assertValidIdentifier,
  buildRenamePreview,
  InvalidIdentifierError,
  NotRenameableError,
  type RenameLanguageService,
} from '../src/compiler/edits.js';
import type { TsRenameInfo, TsRenameLocation } from '../src/compiler/ts-types.js';
import { SourceUnreadableError } from '../src/core/request-errors.js';
import { errorCodeOf } from '../src/core/error-codes.js';

// A stub LanguageService: buildRenamePreview's own logic (grouping, de-dup, prefix/suffix,
// preconditions) is what is under test here, independent of a real compiler.
const SRC = 'let a = 1; a = a + 1;';
const ts = { flattenDiagnosticMessageText: (m: unknown) => String(m) };
const stub = (locations: TsRenameLocation[] | undefined, canRename = true) => ({
  getRenameInfo: (): TsRenameInfo =>
    canRename ? { canRename, triggerSpan: { start: 4, length: 1 } } : { canRename, localizedErrorMessage: 'nope' },
  findRenameLocations: () => locations,
  getSemanticDiagnostics: () => [],
  getSyntacticDiagnostics: () => [],
});
const preview = (ls: RenameLanguageService, name = 'b') => buildRenamePreview(ls, ts, 'ws_1', 'C:/r/a.ts', 4, name, () => SRC, async () => []);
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
    const p = await buildRenamePreview(throwing, ts, 'ws_1', 'C:/r/a.ts', 4, 'b', () => SRC, async (files) => { asked.push(files); return [marker]; });
    expect(p.diagnosticsBefore).toEqual([marker]);
    expect(asked).toEqual([['C:/r/a.ts']]);
  });
});

describe('buildRenamePreview: unreadable affected file', () => {
  it('rejects with SourceUnreadableError naming the file instead of hashing/splicing empty text', async () => {
    const two = stub([loc(4), { fileName: 'C:/r/b.ts', textSpan: { start: 0, length: 1 } }]);
    const reader = (f: string) => (f === 'C:/r/b.ts' ? undefined : SRC);
    let diagnosticsAsked = false;
    const result = buildRenamePreview(two, ts, 'ws_1', 'C:/r/a.ts', 4, 'b', reader, async () => {
      diagnosticsAsked = true;
      return [];
    });
    await expect(result).rejects.toThrowError(SourceUnreadableError);
    await expect(result).rejects.toThrowError(/C:\/r\/b\.ts/);
    expect(diagnosticsAsked).toBe(false);
  });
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
