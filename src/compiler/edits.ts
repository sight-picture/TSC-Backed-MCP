import { randomUUID } from 'node:crypto';
import { createTwoFilesPatch } from 'diff';
import { applyChanges } from '../core/splice.js';
import { hashContent } from '../core/hash.js';
import { normalizePath } from '../core/paths.js';
import { SourceUnreadableError } from '../core/request-errors.js';
import type { Diagnostic, EditPreview, FileChange, TextChange } from '../core/types.js';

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
    // strict-mode reserved words (every ES module is strict) + `await` (reserved in modules)
    'implements interface let package private protected public static yield await ' +
    // legal identifier syntax, but a SyntaxError as a binding name in strict code
    'eval arguments'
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

export type RenameLocation = {
  fileName: string;
  textSpan: { start: number; length: number };
  prefixText?: string;
  suffixText?: string;
};

// The slice of the workspace's own TypeScript LanguageService this builder calls. Declared
// structurally because the compiler is loaded from the target workspace at runtime, never
// imported statically (a structural guard forbids importing `typescript`).
export type RenameLanguageService = {
  getRenameInfo(
    fileName: string,
    position: number,
    preferences: { allowRenameOfImportPath?: boolean },
  ): { canRename: boolean; localizedErrorMessage?: string; triggerSpan: { start: number; length: number } } | undefined;
  findRenameLocations(
    fileName: string,
    position: number,
    findInStrings: boolean,
    findInComments: boolean,
    preferences: { providePrefixAndSuffixTextForRename?: boolean },
  ): readonly RenameLocation[] | undefined;
};

/** The compiler reported one span twice with different replacement text. */
export class ConflictingRenameLocationsError extends Error {
  constructor(file: string, span: TextChange['span'], first: string, second: string) {
    super(
      `Conflicting rename locations for ${file} at ${span.start}+${span.length}: ` +
        `${JSON.stringify(first)} vs ${JSON.stringify(second)}`,
    );
    this.name = 'ConflictingRenameLocationsError';
  }
}

export async function buildRenamePreview(
  ls: RenameLanguageService,
  ts: any,
  workspaceId: string,
  file: string,
  position: number,
  newName: string,
  // Must return the program snapshot text the rename spans index (a program's
  // `getSourceFile(f).text`, fed by ts.sys.readFile: BOM-stripped, amendment A1) — spans are
  // offsets into it and the precondition hash is taken over it. `undefined` means no source text
  // is available; the preview then fails with SourceUnreadableError rather than guessing.
  readFile: (f: string) => string | undefined,
  // Diagnostics of the given files, each answered by the project that OWNS it (the after-side of
  // diagnosticsDelta is computed that way on apply; asking only the request project would compare
  // different compiler options and report errors the rename never touched).
  // Async so the caller (worker/handlers/edits.ts) can yield to the event loop between files, keeping a
  // large preview's diagnostics pass from starving other queued requests to the same worker.
  diagnosticsOf: (fileNames: string[]) => Promise<Diagnostic[]>,
): Promise<EditPreview> {
  assertValidIdentifier(newName);

  // getRenameInfo FIRST: "not renameable" must be a clean answer, not an empty
  // edit set. (`prepareRename` is LSP vocabulary and does not exist here.)
  const info = ls.getRenameInfo(file, position, { allowRenameOfImportPath: false });
  if (!info?.canRename) throw new NotRenameableError(info?.localizedErrorMessage ?? 'unknown reason');
  // A rename to the current name is a no-op for the caller but not for the splice (a shorthand
  // property `{ x }` would become `{ x: x }`): refuse it rather than stage it.
  const { start, length } = info.triggerSpan;
  if (readFile(file)?.slice(start, start + length) === newName) {
    throw new InvalidIdentifierError(newName, 'same as the current name');
  }

  // providePrefixAndSuffixTextForRename: without it TS renames a shorthand property
  // `{ x }` to `{ y }`, silently changing the object's key. With it the location carries
  // prefix/suffix text (`x: y`; `import { y as x }`) that preserves the untouched side.
  const locations: readonly RenameLocation[] =
    ls.findRenameLocations(file, position, /*findInStrings*/ false, /*findInComments*/ false, {
      providePrefixAndSuffixTextForRename: true,
    }) ?? [];

  const byFile = new Map<string, Map<string, TextChange>>();
  for (const loc of locations) {
    const f = normalizePath(loc.fileName);
    const perFile = byFile.get(f) ?? new Map<string, TextChange>();
    // The same span can be reported twice; identical spans would trip the overlap guard.
    const key = `${loc.textSpan.start}:${loc.textSpan.length}`;
    const newText = `${loc.prefixText ?? ''}${newName}${loc.suffixText ?? ''}`;
    // ... but the same span with DIFFERENT text is a disagreement we must not resolve by picking one.
    const prior = perFile.get(key);
    if (prior && prior.newText !== newText) {
      throw new ConflictingRenameLocationsError(f, loc.textSpan, prior.newText, newText);
    }
    perFile.set(key, { span: { start: loc.textSpan.start, length: loc.textSpan.length }, newText });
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
    // Never hash or splice fabricated text: an unreadable file would otherwise yield a precondition
    // over '' and a diff against content that does not exist.
    if (before === undefined) {
      throw new SourceUnreadableError(`cannot read ${fc.fileName}: rename touches it but no source text is available`);
    }
    preconditions[fc.fileName] = hashContent(before);
    diff += createTwoFilesPatch(fc.fileName, fc.fileName, before, applyChanges(before, fc.textChanges));
  }

  const diagnosticsBefore = await diagnosticsOf(fileChanges.map((fc) => fc.fileName));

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
