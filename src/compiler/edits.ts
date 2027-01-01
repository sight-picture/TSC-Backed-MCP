import { randomUUID } from 'node:crypto';
import { createTwoFilesPatch } from 'diff';
import { applyChanges, InvalidChangeError, OverlappingChangeError } from '../core/splice.js';
import { LineIndex } from '../core/position.js';
import { hashContent } from '../core/hash.js';
import { assertWithinRoot, normalizePath, pathKey, PathEscapeError } from '../core/paths.js';
import { InvalidArgumentError, SourceUnreadableError } from '../core/request-errors.js';
import type { Diagnostic, EditPreview, FileChange, TextChange } from '../core/types.js';
import { addedImport, type ImportIdentity } from './import-bindings.js';
import type { TsModule, TsRefactorFormat, TsCodeFix, TsProgram, TsRefactorAction, TsTextRange, TsLanguageService, TsRenameLocation, TsSourceFile } from './ts-types.js';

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

// The slice of the workspace's own TypeScript LanguageService this builder calls.
export type RenameLanguageService = Pick<TsLanguageService, 'getRenameInfo' | 'findRenameLocations'>;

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
  const currentName = readFile(file)?.slice(start, start + length);
  // Private identifier spans include their #; the caller supplies the bare name.
  const replacementName = currentName?.startsWith('#') ? `#${newName}` : newName;
  if (currentName === replacementName) {
    throw new InvalidIdentifierError(newName, 'same as the current name');
  }

  // providePrefixAndSuffixTextForRename: without it TS renames a shorthand property
  // `{ x }` to `{ y }`, silently changing the object's key. With it the location carries
  // prefix/suffix text (`x: y`; `import { y as x }`) that preserves the untouched side.
  const locations: readonly TsRenameLocation[] =
    ls.findRenameLocations(file, position, /*findInStrings*/ false, /*findInComments*/ false, {
      providePrefixAndSuffixTextForRename: true,
    }) ?? [];

  const byFile = new Map<string, Map<string, TextChange>>();
  for (const loc of locations) {
    const f = normalizePath(loc.fileName);
    const perFile = byFile.get(f) ?? new Map<string, TextChange>();
    // The same span can be reported twice; identical spans would trip the overlap guard.
    const key = `${loc.textSpan.start}:${loc.textSpan.length}`;
    const newText = `${loc.prefixText ?? ''}${replacementName}${loc.suffixText ?? ''}`;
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

  return buildFileTextPreview(workspaceId, { changes: fileChanges }, (name) => {
    const text = readFile(name);
    if (text === undefined) {
      throw new SourceUnreadableError(`cannot read ${name}: rename touches it but no source text is available`);
    }
    return text;
  }, diagnosticsOf);
}

/** The producer must match each normalized name to the Program snapshot that supplied its spans. */
export async function buildFileTextPreview(
  workspaceId: string,
  action: Pick<TsCodeFix, 'changes' | 'commands'>,
  readFile: (fileName: string) => string | undefined,
  diagnosticsOf: (fileNames: string[]) => Promise<Diagnostic[]>,
): Promise<EditPreview> {
  // Capture every source before owner diagnostics can yield to another request.
  const fileChanges = groupChanges(action);
  const affectedFiles = fileChanges.map(f => f.fileName);
  const preconditions: Record<string, string> = {};
  let changed = false;
  let diff = '';
  for (const fc of fileChanges) {
    const before = readFile(fc.fileName);
    // Never hash or splice fabricated text: an unreadable file would otherwise yield a precondition
    // over '' and a diff against content that does not exist.
    if (before === undefined) {
      throw new SourceUnreadableError(`cannot read ${fc.fileName}: no source text is available`);
    }
    preconditions[fc.fileName] = hashContent(before);
    const after = applyChanges(before, fc.textChanges);
    if (after !== before) changed = true;
    diff += createTwoFilesPatch(fc.fileName, fc.fileName, before, after);
  }
  if (!changed) throw new InvalidArgumentError('The action makes no text changes');

  const diagnosticsBefore = await diagnosticsOf(affectedFiles);

  return {
    editId: randomUUID(),
    workspaceId,
    fileChanges,
    diff,
    affectedFiles,
    preconditions,
    diagnosticsBefore,
  };
}

export type FormatPreferences = Pick<TsRefactorFormat, 'tabSize' | 'indentSize' | 'convertTabsToSpaces' | 'newLineCharacter'>;

export function buildFormatPreview(
  ts: TsModule, ls: TsLanguageService, workspaceId: string, source: TsSourceFile,
  preferences: FormatPreferences, range: TsTextRange | undefined,
  diagnosticsOf: (fileNames: string[]) => Promise<Diagnostic[]>,
): Promise<EditPreview> {
  const { fileName, text } = source;
  const newline = preferences.newLineCharacter ?? (text.includes('\r\n') ? '\r\n' : '\n');
  const options = {
    ...ts.getDefaultFormatCodeSettings(newline),
    tabSize: preferences.tabSize ?? 4,
    indentSize: preferences.indentSize ?? 4,
    convertTabsToSpaces: preferences.convertTabsToSpaces ?? true,
  };
  const textChanges = range
    ? ls.getFormattingEditsForRange(fileName, range.pos, range.end, options)
    : ls.getFormattingEditsForDocument(fileName, options);
  // The compiler can expand the selection to a line boundary. Never stage a partial format.
  if (range && textChanges.some(({ span: { start, length } }) =>
    start < range.pos || start >= range.end || start + length > range.end)) {
    throw new InvalidArgumentError('Compiler formatting would edit outside the requested range');
  }
  return buildFileTextPreview(workspaceId, { changes: [{ fileName, textChanges }] }, () => text, diagnosticsOf);
}

/** One owned Program snapshot and its owner's LanguageService, with a fixed host-selected mode. */
export function buildImportCleanupPreview(
  ls: Pick<TsLanguageService, 'organizeImports'>,
  workspaceId: string,
  source: { fileName: string; text: string },
  mode: 'All' | 'RemoveUnused',
  diagnosticsOf: (fileNames: string[]) => Promise<Diagnostic[]>,
): Promise<EditPreview> {
  const changes = ls.organizeImports(
    { type: 'file', fileName: source.fileName, mode },
    { newLineCharacter: source.text.includes('\r\n') ? '\r\n' : '\n', insertSpaceAfterOpeningAndBeforeClosingNonemptyBraces: true, insertSpaceAfterCommaDelimiter: true },
    {},
  );
  for (const change of changes) {
    if (pathKey(change.fileName) !== pathKey(source.fileName)) {
      throw new InvalidArgumentError('Import cleanup may only change the selected owned file: ' + change.fileName);
    }
  }
  return buildFileTextPreview(workspaceId, { changes }, name => pathKey(name) === pathKey(source.fileName) ? source.text : undefined, diagnosticsOf);
}

function groupChanges(action: Pick<TsCodeFix, 'changes' | 'commands'>): FileChange[] {
  if (action.commands?.length) throw new InvalidArgumentError('Cannot preview an action that requires commands');

  // Repeated groups can contain distinct insertions at the same offset. Preserve compiler order.
  const byFile = new Map<string, FileChange>();
  for (const change of action.changes) {
    if (change.isNewFile) throw new InvalidArgumentError('Cannot preview an action that creates a file');
    const fileName = normalizePath(change.fileName);
    const file = byFile.get(fileName) ?? { fileName, textChanges: [] };
    for (const { span, newText } of change.textChanges) {
      file.textChanges.push({ span: { start: span.start, length: span.length }, newText });
    }
    byFile.set(fileName, file);
  }
  return [...byFile.values()];
}

/** Only these fields cross IPC during discovery. */
export type FixCandidate = {
  actionId: string;
  fixName: string;
  description: string;
  fixId?: string;
  unsupportedReason?: string;
};

function checkAction(
  action: Pick<TsCodeFix, 'changes' | 'commands'>,
  program: TsProgram,
  root: string,
  hashes: Map<TsSourceFile, string>,
) {
  const snapshots = new Map<string, string>();
  const destinations = new Set<string>();
  const targets: unknown[] = [];
  let unsupportedReason: string | undefined;
  try {
    const files = groupChanges(action);
    let changed = false;
    for (const { fileName, textChanges } of files) {
      const physical = pathKey(assertWithinRoot(fileName, root));
      if (destinations.has(physical)) throw new InvalidArgumentError('Multiple action paths name the same file');
      destinations.add(physical);
      const target = program.getSourceFile(fileName);
      if (!target || pathKey(target.fileName) !== pathKey(fileName)) {
        throw new InvalidArgumentError('Action target has no matching Program snapshot');
      }
      if (!hashes.has(target)) hashes.set(target, hashContent(target.text));
      snapshots.set(fileName, target.text);
      targets.push([pathKey(fileName), physical, hashes.get(target), textChanges]);
      if (applyChanges(target.text, textChanges) !== target.text) changed = true;
    }
    if (!changed) throw new InvalidArgumentError('The action makes no text changes');
  } catch (error) {
    if (error instanceof PathEscapeError) unsupportedReason = 'Action target outside the workspace root';
    else if (error instanceof InvalidArgumentError || error instanceof InvalidChangeError || error instanceof OverlappingChangeError) {
      unsupportedReason = error.message;
    } else throw error;
  }
  return { snapshots, targets, unsupportedReason };
}

export function diagnosticFixes(
  ls: TsLanguageService,
  workspaceId: string,
  root: string,
  project: string,
  source: TsSourceFile,
  diagnostic: { start: number; length: number; code: number; category: number; message: string },
) {
  const { start, length, code, category, message } = diagnostic;
  const fixes = ls.getCodeFixesAtPosition(source.fileName, start, start + length, [code], {}, {}) ?? [];
  const program = ls.getProgram()!;
  const hashes = new Map([[source, hashContent(source.text)]]);
  const identity = ['code_fix:v1', workspaceId, pathKey(project), pathKey(source.fileName), hashes.get(source),
    start, length, code, category, message];
  return fixes.map(action => {
    const { fixName, description, fixId } = action;
    const { snapshots, targets, unsupportedReason } = checkAction(action, program, root, hashes);
    const metadata = { fixName, description, ...(typeof fixId === 'string' ? { fixId } : {}) };
    const actionId = hashContent(JSON.stringify([identity, metadata, targets, unsupportedReason]));
    const candidate: FixCandidate = { ...metadata, actionId, ...(unsupportedReason ? { unsupportedReason } : {}) };
    return { candidate, action, snapshots, source, start, length };
  });
}

function onlySource(snapshots: Map<string, string>, source: TsSourceFile): boolean {
  const file = snapshots.keys().next().value;
  return snapshots.size === 1 && file !== undefined && pathKey(file) === pathKey(source.fileName) && snapshots.get(file) === source.text;
}

export function combinedFix(
  ls: TsLanguageService, root: string, selected: ReturnType<typeof diagnosticFixes>[number], fixes: ReturnType<typeof diagnosticFixes>,
) {
  const { source, candidate: { fixId } } = selected;
  if (!fixId) throw new InvalidArgumentError('The selected fix has no compiler fixId');
  if (fixes.some(f => f !== selected && f.candidate.fixId === fixId)) {
    throw new InvalidArgumentError('The compiler fixId is ambiguous at this diagnostic');
  }
  const requireSource = (snapshots: Map<string, string>) => {
    if (!onlySource(snapshots, source)) {
      throw new InvalidArgumentError('Fix all requires edits confined to the selected file');
    }
  };
  requireSource(selected.snapshots);
  const action = ls.getCombinedCodeFix({ type: 'file', fileName: source.fileName }, fixId, {}, {});
  const { snapshots, unsupportedReason } = checkAction(action, ls.getProgram()!, root, new Map());
  if (unsupportedReason) throw new InvalidArgumentError(unsupportedReason);
  requireSource(snapshots);
  return { action, snapshots };
}

export type ImportCandidate = FixCandidate & Partial<ImportIdentity>;

export function importFixes(ts: TsModule, fixes: ReturnType<typeof diagnosticFixes>) {
  const unique = new Map<string, typeof fixes[number] & { candidate: ImportCandidate }>();
  for (const fix of fixes) {
    const { candidate, source, action, snapshots } = fix;
    if (candidate.fixName !== 'import') continue;
    let { unsupportedReason } = candidate;
    let binding: ImportIdentity | undefined;
    if (!unsupportedReason) {
      const [file] = groupChanges(action);
      if (!file || !onlySource(snapshots, source)) {
        unsupportedReason = 'Import must edit only the selected source snapshot';
      } else {
        try {
          binding = addedImport(ts, source, fix, file.textChanges, applyChanges(source.text, file.textChanges));
        } catch (error) {
          if (!(error instanceof SourceUnreadableError)) throw error;
          unsupportedReason = error.message;
        }
        if (!binding) unsupportedReason ??= 'Cannot identify one new import for this diagnostic';
      }
    }
    const actionId = hashContent(JSON.stringify(['add_import:v1', candidate.actionId, binding]));
    if (unique.has(actionId)) unsupportedReason = 'Ambiguous duplicate import action';
    const identified = { ...candidate, ...binding, actionId, ...(unsupportedReason ? { unsupportedReason } : {}) };
    unique.set(actionId, { ...fix, candidate: identified });
  }
  return [...unique.values()];
}

export type RefactorCandidate = {
  refactorName: string;
  actionName: string;
  description: string;
  kind?: string;
  actionId: string;
  unsupportedReason?: string;
};
export type RenameSuggestion = { file: string; line: number; character: number };

export function refactorActions(
  ls: TsLanguageService,
  workspaceId: string,
  root: string,
  project: string,
  source: TsSourceFile,
  at: number | TsTextRange,
  operation: string,
  requiredKind: string | undefined,
  selected: string | undefined,
) {
  const preferences = { provideRefactorNotApplicableReason: true };
  const groups = ls.getApplicableRefactors(source.fileName, at, preferences, 'invoked', undefined, true);
  const pairs = new Map<string, { refactorName: string; action: TsRefactorAction; duplicate: boolean }>();
  for (const { name: refactorName, actions } of groups) {
    for (const action of actions) {
      // Compiler dispatch uses both names only. A second kind cannot disambiguate that call.
      const key = JSON.stringify([refactorName, action.name]);
      const existing = pairs.get(key);
      if (existing) existing.duplicate = true;
      if (!existing || (requiredKind && action.kind === requiredKind)) {
        pairs.set(key, { refactorName, action, duplicate: !!existing });
      }
    }
  }

  const program = ls.getProgram()!;
  const hashes = new Map([[source, hashContent(source.text)]]);
  const identity = ['refactor:v1', operation, workspaceId, pathKey(project), pathKey(source.fileName), hashes.get(source), at];
  const format = {
    newLineCharacter: source.text.includes('\r\n') ? '\r\n' : '\n',
    indentSize: 4, tabSize: 4, convertTabsToSpaces: true, insertSpaceBeforeAndAfterBinaryOperators: true,
  };
  const candidates: RefactorCandidate[] = [];
  for (const { refactorName, action, duplicate } of pairs.values()) {
    const { name: actionName, description, kind } = action;
    if (requiredKind && kind !== requiredKind) continue;
    const metadata = { refactorName, actionName, description, kind };
    const pairId = hashContent(JSON.stringify([identity, metadata]));
    // Discovery checks every eligible action. Revalidation asks for edits only for the chosen pair.
    if (selected !== undefined && !selected.startsWith(pairId + '.')) continue;
    let reason = duplicate ? 'Ambiguous duplicate refactor action' : action.notApplicableReason ||
      (action.isInteractive ? 'Interactive refactors require additional input' : undefined);
    const result = reason ? undefined : ls.getEditsForRefactor(source.fileName, format, at, refactorName, actionName, preferences);
    if (!result) reason ??= 'Compiler returned no refactor edits';
    else reason = result.notApplicableReason;
    const edit = result && !reason ? { changes: result.edits, commands: result.commands } : undefined;
    const checked = edit && checkAction(edit, program, root, hashes);
    reason ??= checked?.unsupportedReason;
    let renameLocation: RenameSuggestion | undefined;
    if (!reason && result?.renameLocation !== undefined && edit && checked) {
      const offset = result.renameLocation;
      const key = pathKey(result.renameFilename ?? source.fileName);
      const file = groupChanges(edit).find(change => pathKey(change.fileName) === key);
      const after = file && applyChanges(checked.snapshots.get(file.fileName)!, file.textChanges);
      if (!file || after === undefined || !Number.isSafeInteger(offset) || offset < 0 || offset > after.length) {
        reason = 'Invalid refactor rename location';
      } else {
        renameLocation = { file: file.fileName, ...new LineIndex(after).positionAt(offset) };
      }
    }
    const actionId = pairId + '.' + hashContent(JSON.stringify([pairId, checked?.targets, reason, renameLocation]));
    if (selected === undefined) {
      candidates.push({ ...metadata, actionId, ...(reason ? { unsupportedReason: reason } : {}) });
    } else if (selected === actionId) {
      if (reason || !edit || !checked) throw new InvalidArgumentError(reason ?? 'Unavailable refactor');
      return { edit, snapshots: checked.snapshots, renameLocation };
    }
  }
  if (selected !== undefined) throw new InvalidArgumentError('Unknown or stale refactor. Discover actions again.');
  return { candidates };
}
