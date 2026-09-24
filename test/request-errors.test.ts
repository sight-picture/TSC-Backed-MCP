import { afterEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { errorCodeOf } from '../src/core/error-codes.js';
import { InvalidArgumentError, SourceUnreadableError, UnknownRequestKindError } from '../src/core/request-errors.js';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';
import { capList } from '../src/core/caps.js';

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
