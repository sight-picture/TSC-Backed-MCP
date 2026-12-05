// Stable, client-facing identity for a failure raised inside a worker. The worker's
// error classes cannot cross the IPC boundary (structured clone drops the prototype), so
// the identity travels as this string union alongside the class name.
//
// Deliberately a central name -> code map rather than a `code` field on each error class:
// the classes live in several modules, and a field on each would spread the change
// across them for no extra signal. `name` is already set by every class constructor.
export type WorkerErrorCode =
  | 'NotRenameable'
  | 'InvalidIdentifier'
  | 'NoOwner'
  | 'OverlappingChange'
  | 'TsResolution'
  | 'TsconfigCycle'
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
  | 'LspMethodNotFound'
  | 'LspTimeout'
  | 'LspTransportClosed'
  | 'LspResponse'
  | 'LspProtocol'
  | 'UnsupportedOnBackend'
  | 'TsInternal'
  | 'Unknown';

/** The worker-reachable error classes, keyed by the `name` their constructors set. */
const CODE_BY_ERROR_NAME: Readonly<Record<string, WorkerErrorCode>> = {
  NotRenameableError: 'NotRenameable', // compiler/edits.ts
  InvalidIdentifierError: 'InvalidIdentifier', // compiler/edits.ts
  NoOwnerError: 'NoOwner', // core/ownership.ts
  OverlappingChangeError: 'OverlappingChange', // core/splice.ts
  TsResolutionError: 'TsResolution', // compiler/resolve-typescript.ts
  TsconfigCycleError: 'TsconfigCycle', // core/tsconfig-graph.ts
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
  LspMethodNotFoundError: 'LspMethodNotFound', // lsp/client.ts
  LspTimeoutError: 'LspTimeout', // lsp/client.ts
  LspTransportClosedError: 'LspTransportClosed', // lsp/client.ts
  LspResponseError: 'LspResponse', // lsp/client.ts
  LspProtocolError: 'LspProtocol', // lsp/client.ts
  UnsupportedOnBackendError: 'UnsupportedOnBackend', // lsp/client.ts
};

/** Every error `name` with a mapped code — lets a test pin that each one is covered. */
export function workerErrorNames(): string[] {
  return Object.keys(CODE_BY_ERROR_NAME);
}

// TypeScript exports no class for its own internal assertions — `Debug.fail` throws a plain
// Error whose message carries this prefix. Matching on it is the only available signal that a
// failure came from inside the compiler rather than from our code; a heuristic, but a narrow one.
const TS_ASSERTION_PREFIX = 'Debug Failure.';

/** Classify a thrown value for transport across the worker IPC boundary. */
export function errorCodeOf(e: unknown): WorkerErrorCode {
  if (!(e instanceof Error)) return 'Unknown';
  // Own-key check: a name like 'toString' or 'constructor' must not resolve to an inherited
  // Object.prototype member and escape as a function where a code is expected.
  if (Object.hasOwn(CODE_BY_ERROR_NAME, e.name)) return CODE_BY_ERROR_NAME[e.name]!;
  if (e.message.startsWith(TS_ASSERTION_PREFIX)) return 'TsInternal';
  return 'Unknown';
}
