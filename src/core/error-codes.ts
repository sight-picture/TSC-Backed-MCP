// Stable, client-facing identity for a failure, raised in the host or inside a worker. A
// worker's error classes cannot cross the IPC boundary (structured clone drops the prototype),
// so the identity travels as this string union alongside the class name.
//
// Deliberately a central name -> code map rather than a `code` field on each error class:
// the classes live in many modules, and a field on each would spread the change
// across them for no extra signal. `name` is already set by every class constructor.
export type ErrorCode =
  | 'NotRenameable'
  | 'InvalidIdentifier'
  | 'NoOwner'
  | 'OverlappingChange'
  | 'InvalidChange'
  | 'TsResolution'
  | 'TsUnsupportedVersion'
  | 'TsconfigCycle'
  | 'EmptyGraph'
  | 'InvalidArgument'
  | 'UnknownRequest'
  | 'SourceUnreadable'
  | 'FileNotFound'
  | 'InvalidTsconfig'
  | 'SymbolNotOnLine'
  | 'LineOutOfRange'
  | 'NoSymbol'
  | 'NotCallable'
  | 'NoDiagnostic'
  | 'TsInternal'
  | 'NothingToRevert'
  | 'UnknownApplySequence'
  | 'WorkerNotRunning'
  | 'WorkerCrash'
  | 'InvalidWorkerHeapLimit'
  | 'WorkspaceLoad'
  | 'UnknownEditId'
  | 'PreconditionDrift'
  | 'PartialWrite'
  | 'RevertConflict'
  | 'RevertFailed'
  | 'UnsupportedEncoding'
  | 'PathEscape'
  | 'WorkspaceRootResolution'
  | 'Unknown';

/** The coded error classes, keyed by the `name` their constructors set. */
const CODE_BY_ERROR_NAME: Readonly<Record<string, ErrorCode>> = {
  NotRenameableError: 'NotRenameable', // compiler/edits.ts
  InvalidIdentifierError: 'InvalidIdentifier', // compiler/edits.ts
  NoOwnerError: 'NoOwner', // core/ownership.ts
  OverlappingChangeError: 'OverlappingChange', // core/splice.ts
  ConflictingRenameLocationsError: 'OverlappingChange', // compiler/edits.ts
  InvalidChangeError: 'InvalidChange', // core/splice.ts
  TsResolutionError: 'TsResolution', // compiler/resolve-typescript.ts
  TsUnsupportedVersionError: 'TsUnsupportedVersion', // compiler/resolve-typescript.ts
  TsconfigCycleError: 'TsconfigCycle', // core/tsconfig-graph.ts
  EmptyGraphError: 'EmptyGraph', // core/tsconfig-graph.ts
  InvalidArgumentError: 'InvalidArgument', // core/request-errors.ts
  UnknownRequestKindError: 'UnknownRequest', // core/request-errors.ts
  SourceUnreadableError: 'SourceUnreadable', // core/request-errors.ts
  FileNotFoundError: 'FileNotFound', // core/request-errors.ts
  InvalidTsconfigError: 'InvalidTsconfig', // core/request-errors.ts
  SymbolNotOnLineError: 'SymbolNotOnLine', // core/request-errors.ts
  LineOutOfRangeError: 'LineOutOfRange', // core/request-errors.ts
  NoSymbolError: 'NoSymbol', // core/request-errors.ts
  NotCallableError: 'NotCallable', // core/request-errors.ts
  NoDiagnosticError: 'NoDiagnostic', // core/request-errors.ts
  WorkerNotRunningError: 'WorkerNotRunning', // core/request-errors.ts
  WorkerCrashError: 'WorkerCrash', // host/supervisor.ts
  InvalidWorkerHeapLimitError: 'InvalidWorkerHeapLimit', // host/supervisor.ts
  WorkspaceLoadError: 'WorkspaceLoad', // host/runtime.ts
  PathEscapeError: 'PathEscape', // core/paths.ts
  WorkspaceRootResolutionError: 'WorkspaceRootResolution', // core/paths.ts
  RenameOutsideRootError: 'PathEscape', // host/runtime.ts
  UnsupportedEncodingError: 'UnsupportedEncoding', // core/source-text.ts
  UnknownEditIdError: 'UnknownEditId', // host/edit-store.ts
  PreconditionDriftError: 'PreconditionDrift', // host/edit-store.ts
  PartialWriteError: 'PartialWrite', // host/edit-store.ts
  RevertConflictError: 'RevertConflict', // host/edit-store.ts
  RevertFailedError: 'RevertFailed', // host/edit-store.ts
  NothingToRevertError: 'NothingToRevert', // host/edit-store.ts
  UnknownApplySequenceError: 'UnknownApplySequence', // host/edit-store.ts
};

/** Every error `name` with a mapped code — lets a test pin that each one is covered. */
export function codedErrorNames(): string[] {
  return Object.keys(CODE_BY_ERROR_NAME);
}

// TypeScript exports no class for its own internal assertions — `Debug.fail` throws a plain
// Error whose message carries this prefix. Matching on it is the only available signal that a
// failure came from inside the compiler rather than from our code; a heuristic, but a narrow one.
const TS_ASSERTION_PREFIX = 'Debug Failure.';

/** Classify a thrown value: for the worker IPC reply, and for a host-thrown error's `[Code]`. */
export function errorCodeOf(e: unknown): ErrorCode {
  if (!(e instanceof Error)) return 'Unknown';
  // Own-key check: a name like 'toString' or 'constructor' must not resolve to an inherited
  // Object.prototype member and escape as a function where a code is expected.
  if (Object.hasOwn(CODE_BY_ERROR_NAME, e.name)) return CODE_BY_ERROR_NAME[e.name]!;
  if (e.message.startsWith(TS_ASSERTION_PREFIX)) return 'TsInternal';
  return 'Unknown';
}
