import { randomUUID } from 'node:crypto';
import { createTwoFilesPatch } from 'diff';
import { applyChanges } from '../core/splice.js';
import { hashContent } from '../core/hash.js';
import { normalizePath } from '../core/paths.js';
import type { EditPreview, FileChange, TextChange } from '../core/types.js';

type Ls = any;

export class NotRenameableError extends Error {
  constructor(reason: string) {
    super(`Position is not renameable: ${reason}`);
    this.name = 'NotRenameableError';
  }
}

export class InvalidIdentifierError extends Error {
  constructor(name: string, reason: string) {
    super(`"${name}" is not a valid new name: ${reason}`);
    this.name = 'InvalidIdentifierError';
  }
}

const RESERVED = new Set(
  (
    'break case catch class const continue debugger default delete do else enum export extends false finally for ' +
    'function if import in instanceof new null return super switch this throw true try typeof var void while with ' +
    'implements interface let package private protected public static yield await'
  ).split(' '),
);
const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$‌‍]*$/u;

// A rename whose new name is not an identifier would splice arbitrary text into
// every reference; reject it before any compiler work.
export function assertValidIdentifier(name: unknown): asserts name is string {
  if (typeof name !== 'string' || name.length === 0) throw new InvalidIdentifierError(String(name), 'empty');
  if (!IDENTIFIER.test(name)) throw new InvalidIdentifierError(name, 'not an identifier');
  if (RESERVED.has(name)) throw new InvalidIdentifierError(name, 'reserved word');
}

type RenameLocation = {
  fileName: string;
  textSpan: { start: number; length: number };
  prefixText?: string;
  suffixText?: string;
};

export function buildRenamePreview(
  ls: Ls,
  ts: any,
  workspaceId: string,
  file: string,
  position: number,
  newName: string,
  // Must return the SAME text the LanguageService snapshot holds (ts.sys.readFile: BOM-stripped,
  // amendment A1) — spans are offsets into it and the precondition hash is taken over it.
  readFile: (f: string) => string,
): EditPreview {
  assertValidIdentifier(newName);

  // getRenameInfo FIRST: "not renameable" must be a clean answer, not an empty
  // edit set. (`prepareRename` is LSP vocabulary and does not exist here.)
  const info = ls.getRenameInfo(file, position, { allowRenameOfImportPath: false });
  if (!info?.canRename) throw new NotRenameableError(info?.localizedErrorMessage ?? 'unknown reason');

  // providePrefixAndSuffixTextForRename: without it TS renames a shorthand property
  // `{ x }` to `{ y }`, silently changing the object's key. With it the location carries
  // prefix/suffix text (`x: y`; `import { y as x }`) that preserves the untouched side.
  const locations: RenameLocation[] =
    ls.findRenameLocations(file, position, /*findInStrings*/ false, /*findInComments*/ false, {
      providePrefixAndSuffixTextForRename: true,
    }) ?? [];

  const byFile = new Map<string, Map<string, TextChange>>();
  for (const loc of locations) {
    const f = normalizePath(loc.fileName);
    const perFile = byFile.get(f) ?? new Map<string, TextChange>();
    // The same span can be reported twice; identical spans would trip the overlap guard.
    perFile.set(`${loc.textSpan.start}:${loc.textSpan.length}`, {
      span: { start: loc.textSpan.start, length: loc.textSpan.length },
      newText: `${loc.prefixText ?? ''}${newName}${loc.suffixText ?? ''}`,
    });
    byFile.set(f, perFile);
  }

  const fileChanges: FileChange[] = [...byFile.entries()].map(([fileName, m]) => ({
    fileName,
    textChanges: [...m.values()],
  }));
  if (fileChanges.length === 0) throw new NotRenameableError('no rename locations found');

  const preconditions: Record<string, string> = {};
  let diff = '';
  for (const fc of fileChanges) {
    const before = readFile(fc.fileName);
    preconditions[fc.fileName] = hashContent(before);
    diff += createTwoFilesPatch(fc.fileName, fc.fileName, before, applyChanges(before, fc.textChanges));
  }

  const diagnosticsBefore = fileChanges.flatMap((fc) =>
    (ls.getSemanticDiagnostics(fc.fileName) ?? []).map((d: any) => ({
      file: normalizePath(d.file?.fileName ?? fc.fileName),
      code: d.code,
      message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
      start: d.start,
    })),
  );

  return {
    editId: randomUUID(),
    workspaceId,
    fileChanges,
    diff,
    affectedFiles: fileChanges.map((f) => f.fileName),
    preconditions,
    diagnosticsBefore,
  };
}
