import { describe, expect, it } from 'vitest';
import { codedErrorNames, errorCodeOf, type ErrorCode } from '../src/core/error-codes.js';
import { ConflictingRenameLocationsError, InvalidIdentifierError, NotRenameableError } from '../src/compiler/edits.js';
import { TsResolutionError, TsUnsupportedVersionError } from '../src/compiler/resolve-typescript.js';
import { NoOwnerError } from '../src/core/ownership.js';
import { InvalidChangeError, OverlappingChangeError } from '../src/core/splice.js';
import { PathEscapeError, WorkspaceRootResolutionError } from '../src/core/paths.js';
import { UnsupportedEncodingError } from '../src/core/source-text.js';
import {
  NothingToRevertError,
  PartialWriteError,
  PreconditionDriftError,
  RevertConflictError,
  RevertFailedError,
  UnknownApplySequenceError,
  UnknownEditIdError,
} from '../src/host/edit-store.js';
import { RenameOutsideRootError, WorkspaceLoadError } from '../src/host/runtime.js';
import { InvalidWorkerHeapLimitError, WorkerCrashError } from '../src/host/supervisor.js';
import { EmptyGraphError, TsconfigCycleError } from '../src/core/tsconfig-graph.js';
import {
  FileNotFoundError,
  InvalidArgumentError,
  InvalidTsconfigError,
  LineOutOfRangeError,
  NoDiagnosticError,
  NoSymbolError,
  NotCallableError,
  SourceUnreadableError,
  SymbolNotOnLineError,
  UnknownRequestKindError,
  WorkerNotRunningError,
} from '../src/core/request-errors.js';

const change = (start: number, length: number) => ({ span: { start, length }, newText: '' });

// One row per mapped class (worker- and host-thrown), built from its real module: renaming a class `name`
// (or dropping its map entry) fails here instead of silently degrading to 'Unknown'.
const TABLE: ReadonlyArray<readonly [Error, ErrorCode]> = [
  [new NotRenameableError('r'), 'NotRenameable'],
  [new InvalidIdentifierError('n', 'r'), 'InvalidIdentifier'],
  [new NoOwnerError('/a.ts', []), 'NoOwner'],
  [new OverlappingChangeError(change(0, 2), change(1, 2)), 'OverlappingChange'],
  [new TsResolutionError('m', []), 'TsResolution'],
  [new TsUnsupportedVersionError('m', []), 'TsUnsupportedVersion'],
  [new TsconfigCycleError(['/a/tsconfig.json', '/a/tsconfig.json']), 'TsconfigCycle'],
  [new InvalidArgumentError('m'), 'InvalidArgument'],
  [new UnknownRequestKindError('k'), 'UnknownRequest'],
  [new SourceUnreadableError('m'), 'SourceUnreadable'],
  [new FileNotFoundError('/a.ts'), 'FileNotFound'],
  [new InvalidTsconfigError('/a/tsconfig.json', 'd'), 'InvalidTsconfig'],
  [new SymbolNotOnLineError(1, 'x', [], 0, 1), 'SymbolNotOnLine'],
  [new LineOutOfRangeError(9, 1), 'LineOutOfRange'],
  [new NoSymbolError('/a.ts', 1, 'x'), 'NoSymbol'],
  [new NotCallableError('/a.ts', 1, 'x'), 'NotCallable'],
  [new NoDiagnosticError('/a.ts', 1, 2304, []), 'NoDiagnostic'],
  [new ConflictingRenameLocationsError('/a.ts', { start: 0, length: 1 }, 'b', 'c'), 'OverlappingChange'],
  [new InvalidChangeError('m'), 'InvalidChange'],
  [new NothingToRevertError(), 'NothingToRevert'],
  [new UnknownApplySequenceError(9), 'UnknownApplySequence'],
  [new WorkerNotRunningError('m'), 'WorkerNotRunning'],
  [new WorkerCrashError('ws_1', 1), 'WorkerCrash'],
  [new InvalidWorkerHeapLimitError('invalid'), 'InvalidWorkerHeapLimit'],
  [new WorkspaceLoadError('m'), 'WorkspaceLoad'],
  [new UnknownEditIdError('id', 'unknown'), 'UnknownEditId'],
  [new PreconditionDriftError(['/a.ts']), 'PreconditionDrift'],
  [new PartialWriteError([], '/a.ts', new Error('write')), 'PartialWrite'],
  [new RevertConflictError(['/a.ts']), 'RevertConflict'],
  [new RevertFailedError('/a.ts', ['/a.ts'], [], { '/a.ts': new Error('write') }), 'RevertFailed'],
  [new UnsupportedEncodingError('/a.ts', 'UTF-16LE'), 'UnsupportedEncoding'],
  [new PathEscapeError('/a.ts', '/root'), 'PathEscape'],
  [new WorkspaceRootResolutionError('/root', 'ENOENT'), 'WorkspaceRootResolution'],
  [new RenameOutsideRootError(['/a.ts'], '/root'), 'PathEscape'],
  [new EmptyGraphError('/a/tsconfig.json'), 'EmptyGraph'],
];

describe('errorCodeOf', () => {
  it.each(TABLE.map(([err, code]) => [err.name, err, code] as const))('%s maps to its code', (_name, err, code) => {
    expect(errorCodeOf(err)).toBe(code);
  });

  it('the table covers exactly the mapped error names', () => {
    expect(TABLE.map(([err]) => err.name).sort()).toEqual([...codedErrorNames()].sort());
  });

  it.each(['toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__'])(
    "an Error named '%s' (an Object.prototype key) is Unknown",
    (name) => {
      const e = new Error('m');
      e.name = name;
      expect(errorCodeOf(e)).toBe('Unknown');
    },
  );

  it('keeps the TypeScript-assertion and non-Error fallbacks', () => {
    expect(errorCodeOf(new Error('Debug Failure. False expression.'))).toBe('TsInternal');
    expect(errorCodeOf(new Error('anything'))).toBe('Unknown');
    expect(errorCodeOf('not an error')).toBe('Unknown');
  });
});
