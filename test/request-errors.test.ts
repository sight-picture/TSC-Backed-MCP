import { afterEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { errorCodeOf } from '../src/core/error-codes.js';
import {
  echo,
  FileNotFoundError,
  InvalidArgumentError,
  NoDiagnosticError,
  NoSymbolError,
  NotCallableError,
  SourceUnreadableError,
  SymbolNotOnLineError,
  UnknownRequestKindError,
} from '../src/core/request-errors.js';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';
import { capList } from '../src/core/caps.js';
import { LineIndex, resolveToken } from '../src/core/position.js';

const flat = resolve('test/fixtures/flat/tsconfig.json');
let sup: Supervisor;
afterEach(() => sup?.killAll());

describe('request error classes', () => {
  it('map to their stable codes', () => {
    expect(errorCodeOf(new InvalidArgumentError('x'))).toBe('InvalidArgument');
    expect(errorCodeOf(new UnknownRequestKindError('nope'))).toBe('UnknownRequest');
    expect(errorCodeOf(new SourceUnreadableError('x'))).toBe('SourceUnreadable');
    expect(errorCodeOf(new Error('anything unclassified'))).toBe('Unknown');
  });

  it('a bad cap is an InvalidArgument, with the message callers already match', () => {
    expect(() => capList([1], 0)).toThrowError(InvalidArgumentError);
    expect(() => capList([1], 0)).toThrowError(/cap must be a positive integer/);
  });
});

describe('errors bound the agent input they echo', () => {
  const huge = 'x'.repeat(100_000);

  it('a 100 000-char text yields a SymbolNotOnLine message under 1 KB in every branch', () => {
    const src = new LineIndex('const alpha = beta;\n');
    const thrown = (run: () => unknown): unknown => {
      try {
        run();
      } catch (e) {
        return e;
      }
      throw new Error('expected a throw');
    };
    const errors = [
      thrown(() => resolveToken(src, { line: 1, text: huge })), // not a code token, via the real resolver
      new SymbolNotOnLineError(1, huge, ['alpha'], 1, 2), // too few occurrences
      new SymbolNotOnLineError(1, huge, ['alpha'], 0, 1, true), // reserved word
    ];
    for (const e of errors) {
      expect(e).toBeInstanceOf(SymbolNotOnLineError);
      expect(Buffer.byteLength((e as SymbolNotOnLineError).message)).toBeLessThan(1024);
    }
    const kept = new SymbolNotOnLineError(1, huge, [], 0, 1);
    expect(kept.text).toBe(huge); // the structured field stays intact
    expect(kept.message).toContain('(100000 chars)');
  });

  it('every other echoing error is bounded too', () => {
    for (const e of [
      new UnknownRequestKindError(huge),
      new FileNotFoundError(huge),
      new NoSymbolError('/a.ts', 1, huge),
      new NotCallableError('/a.ts', 1, huge),
      new NoDiagnosticError('/a.ts', 1, 2322, [], huge),
    ]) {
      expect(Buffer.byteLength(e.message)).toBeLessThan(1024);
    }
  });

  it('echo leaves short input alone and never splits a surrogate pair', () => {
    expect(echo('alpha')).toBe('alpha');
    expect(echo('x'.repeat(80))).toBe('x'.repeat(80));
    const cut = echo('x'.repeat(79) + '\u{1F600}' + 'y'.repeat(10));
    expect(cut.startsWith('x'.repeat(79) + '…')).toBe(true);
    expect(cut).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });
});

describe('worker-origin argument failures carry a real code across the IPC', () => {
  it('invalidate without fileNames is InvalidArgument', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const err = await sup.request('ws_1', { kind: 'invalidate' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WorkerRemoteError);
    expect((err as WorkerRemoteError).code).toBe('InvalidArgument');
  });

  it('an unknown request kind is UnknownRequest', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const err = await sup.request('ws_1', { kind: 'definitelyNotAKind' }).catch((e: unknown) => e);
    expect((err as WorkerRemoteError).code).toBe('UnknownRequest');
    expect((err as WorkerRemoteError).message).toMatch(/unknown request kind: definitelyNotAKind/);
  });
});
