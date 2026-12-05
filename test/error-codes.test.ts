import { describe, expect, it } from 'vitest';
import { errorCodeOf, workerErrorNames, type WorkerErrorCode } from '../src/core/error-codes.js';
import { InvalidIdentifierError, NotRenameableError } from '../src/compiler/edits.js';
import { TsResolutionError } from '../src/compiler/resolve-typescript.js';
import { NoOwnerError } from '../src/core/ownership.js';
import { OverlappingChangeError } from '../src/core/splice.js';
import { TsconfigCycleError } from '../src/core/tsconfig-graph.js';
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
} from '../src/core/request-errors.js';
import {
  LspMethodNotFoundError,
  LspProtocolError,
  LspResponseError,
  LspTimeoutError,
  LspTransportClosedError,
  UnsupportedOnBackendError,
} from '../src/lsp/client.js';

const change = (start: number, length: number) => ({ span: { start, length }, newText: '' });

// One row per worker-reachable class, built from its real module: renaming a class `name`
// (or dropping its map entry) fails here instead of silently degrading to 'Unknown'.
const TABLE: ReadonlyArray<readonly [Error, WorkerErrorCode]> = [
  [new NotRenameableError('r'), 'NotRenameable'],
  [new InvalidIdentifierError('n', 'r'), 'InvalidIdentifier'],
  [new NoOwnerError('/a.ts', []), 'NoOwner'],
  [new OverlappingChangeError(change(0, 2), change(1, 2)), 'OverlappingChange'],
  [new TsResolutionError('m', []), 'TsResolution'],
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
  [new LspMethodNotFoundError('documentSymbol', 'Method not found'), 'LspMethodNotFound'],
  [new LspTimeoutError('documentSymbol'), 'LspTimeout'],
  [new LspTransportClosedError('pipe closed'), 'LspTransportClosed'],
  [new LspResponseError('documentSymbol', -32602, 'Invalid params'), 'LspResponse'],
  [new LspProtocolError('missing Content-Length'), 'LspProtocol'],
  [new UnsupportedOnBackendError('find_references', '7.0.2', 'ts7-read-tools'), 'UnsupportedOnBackend'],
];

describe('errorCodeOf', () => {
  it.each(TABLE.map(([err, code]) => [err.name, err, code] as const))('%s maps to its code', (_name, err, code) => {
    expect(errorCodeOf(err)).toBe(code);
  });

  it('the table covers exactly the mapped error names', () => {
    expect(TABLE.map(([err]) => err.name).sort()).toEqual([...workerErrorNames()].sort());
  });

  it('attributes an unsupported tool to its workspace version and backlog row', () => {
    const error = new UnsupportedOnBackendError('find_references', '7.0.2', 'ts7-read-tools');
    expect(error.message).toMatch(/find_references.*7\.0\.2.*ts7-read-tools/);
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
