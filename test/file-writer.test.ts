import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { FileWriter, ReadOnlyViolationError } from '../src/host/file-writer.js';
import { PathEscapeError } from '../src/core/paths.js';
import { BOM, UnsupportedEncodingError } from '../src/core/source-text.js';
import { EditStore, PreconditionDriftError, RevertConflictError } from '../src/host/edit-store.js';
import { hashContent } from '../src/core/hash.js';

// Lets one test make the temp-file write inside FileWriter#write() fail while
// every other call to writeFileSync (including the test file's own setup)
// behaves normally. vi.hoisted keeps this state reachable from the hoisted
// vi.mock factory below without a temporal-dead-zone issue.
const { tmpWriteState } = vi.hoisted(() => ({ tmpWriteState: { fail: false } }));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    writeFileSync(...args: Parameters<typeof actual.writeFileSync>): void {
      const [path] = args;
      if (tmpWriteState.fail && typeof path === 'string' && path.includes('.tmp-')) {
        throw new Error('simulated ENOSPC on temp-file write');
      }
      actual.writeFileSync(...args);
    },
  };
});

let root: string;
let outsideDir: string;
let tmpParent: string;

beforeEach(() => {
  tmpParent = mkdtempSync(join(tmpdir(), 'fw-test-'));
  root = join(tmpParent, 'root');
  outsideDir = join(tmpParent, 'outside');
  mkdirSync(root, { recursive: true });
  mkdirSync(outsideDir, { recursive: true });
  writeFileSync(join(root, 'a.ts'), 'export const a = 1;\n');
  delete process.env.TS_MCP_READONLY;
});

afterEach(() => {
  try {
    rmSync(tmpParent, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }
  delete process.env.TS_MCP_READONLY;
});

describe('FileWriter', () => {
  it('writes a file inside the root', () => {
    new FileWriter(root).write(join(root, 'a.ts'), 'export const a = 2;\n');
    expect(readFileSync(join(root, 'a.ts'), 'utf8')).toBe('export const a = 2;\n');
  });

  it('refuses a write outside the root', () => {
    expect(() => new FileWriter(root).write(join(root, '..', 'evil.ts'), 'x')).toThrowError(
      PathEscapeError,
    );
  });

  it('throws on every write when TS_MCP_READONLY=1', () => {
    process.env.TS_MCP_READONLY = '1';
    const w = new FileWriter(root);
    expect(w.isReadOnly()).toBe(true);
    expect(() => w.write(join(root, 'a.ts'), 'x')).toThrowError(ReadOnlyViolationError);
  });

  it('still permits reads when read-only', () => {
    process.env.TS_MCP_READONLY = '1';
    expect(new FileWriter(root).read(join(root, 'a.ts'))).toContain('export const a = 1');
  });

  it('leaves the file untouched when a read-only write is refused', () => {
    process.env.TS_MCP_READONLY = '1';
    try {
      new FileWriter(root).write(join(root, 'a.ts'), 'CLOBBERED');
    } catch {
      /* expected */
    }
    expect(readFileSync(join(root, 'a.ts'), 'utf8')).toBe('export const a = 1;\n');
  });

  it('refuses a write outside root even in read-only mode (PathEscapeError before readonly check)', () => {
    process.env.TS_MCP_READONLY = '1';
    // The escape attempt: join(root, '..', 'evil.ts') resolves to tmpParent/evil.ts
    const evilPath = join(tmpParent, 'evil.ts');
    expect(() => new FileWriter(root).write(join(root, '..', 'evil.ts'), 'x')).toThrowError(
      PathEscapeError,
    );
    // Verify the outside file was NOT created
    expect(existsSync(evilPath)).toBe(false);
  });

  it.each(['true', 'TRUE', 'yes', 'on', 'garbage'])(
    'treats TS_MCP_READONLY=%s as read-only (fail closed on unrecognized truthy spellings)',
    (value) => {
      process.env.TS_MCP_READONLY = value;
      const w = new FileWriter(root);
      expect(w.isReadOnly()).toBe(true);
      expect(() => w.write(join(root, 'a.ts'), 'x')).toThrowError(ReadOnlyViolationError);
    },
  );

  it.each(['0', 'false', 'FALSE', 'no', 'off'])(
    'treats TS_MCP_READONLY=%s as NOT read-only (explicit falsy spellings opt out)',
    (value) => {
      process.env.TS_MCP_READONLY = value;
      const w = new FileWriter(root);
      expect(w.isReadOnly()).toBe(false);
      w.write(join(root, 'a.ts'), 'ok');
      expect(readFileSync(join(root, 'a.ts'), 'utf8')).toBe('ok');
    },
  );

  it('checks TS_MCP_READONLY at call time, not construction time', () => {
    // Construct FileWriter before setting TS_MCP_READONLY
    const w = new FileWriter(root);
    expect(w.isReadOnly()).toBe(false);

    // Write should succeed initially
    w.write(join(root, 'b.ts'), 'content');
    expect(readFileSync(join(root, 'b.ts'), 'utf8')).toBe('content');

    // Now set the readonly flag
    process.env.TS_MCP_READONLY = '1';
    expect(w.isReadOnly()).toBe(true);

    // Same instance should now refuse writes
    expect(() => w.write(join(root, 'c.ts'), 'content')).toThrowError(ReadOnlyViolationError);

    // Delete the flag
    delete process.env.TS_MCP_READONLY;
    expect(w.isReadOnly()).toBe(false);

    // Should be writable again
    w.write(join(root, 'd.ts'), 'content');
    expect(readFileSync(join(root, 'd.ts'), 'utf8')).toBe('content');
  });

  it('a write whose temp-file write throws leaves the target byte-identical', () => {
    const f = join(root, 'a.ts');
    const before = readFileSync(f, 'utf8');
    tmpWriteState.fail = true;
    try {
      expect(() => new FileWriter(root).write(f, 'CLOBBERED')).toThrowError(
        /simulated ENOSPC/,
      );
    } finally {
      tmpWriteState.fail = false;
    }
    // The target was never opened for writing, so it is untouched, and the
    // failed temp file was cleaned up rather than left behind.
    expect(readFileSync(f, 'utf8')).toBe(before);
    expect(readdirSync(root).some((name) => name.includes('.tmp-'))).toBe(false);
  });

  it('a successful write still round-trips content exactly (atomic rename path)', () => {
    const f = join(root, 'a.ts');
    new FileWriter(root).write(f, 'export const a = 3;\n');
    expect(readFileSync(f, 'utf8')).toBe('export const a = 3;\n');
    // No leftover temp file after a successful rename.
    expect(readdirSync(root).some((name) => name.includes('.tmp-'))).toBe(false);
  });

  it('read-only refuses before any temp file is created', () => {
    process.env.TS_MCP_READONLY = '1';
    const before = readdirSync(root);
    try {
      new FileWriter(root).write(join(root, 'a.ts'), 'CLOBBERED');
    } catch {
      /* expected */
    }
    expect(readdirSync(root)).toEqual(before);
  });
});

describe('FileWriter BOM handling (single text source, matches ts.sys.readFile)', () => {
  const BOM_BYTES = Buffer.from([0xef, 0xbb, 0xbf]);
  const bomFile = () => Buffer.concat([BOM_BYTES, Buffer.from('abc\r\ndef\r\n', 'utf8')]);

  it('the BOM constant is exactly U+FEFF and encodes to the EF BB BF bytes', () => {
    expect(BOM).toBe('\uFEFF');
    expect(BOM.length).toBe(1);
    expect(Buffer.from(BOM, 'utf8').equals(BOM_BYTES)).toBe(true);
  });

  it('read() strips a leading BOM and leaves CRLF intact', () => {
    const f = join(root, 'bom.ts');
    writeFileSync(f, bomFile());
    const text = new FileWriter(root).read(f);
    expect(text).toBe('abc\r\ndef\r\n');
    expect(text.charCodeAt(0)).not.toBe(0xfeff);
  });

  it('write() round-trip keeps the BOM and CRLF byte-for-byte on disk', () => {
    const f = join(root, 'bom.ts');
    writeFileSync(f, bomFile());
    const w = new FileWriter(root);
    w.write(f, w.read(f));
    expect(readFileSync(f).equals(bomFile())).toBe(true);
    w.write(f, 'xyz\r\n');
    expect(readFileSync(f).equals(Buffer.concat([BOM_BYTES, Buffer.from('xyz\r\n')]))).toBe(true);
  });

  it('restore after a failed truncating write keeps the BOM (state remembered from read, not probed after truncation)', () => {
    const f = join(root, 'bom.ts');
    writeFileSync(f, bomFile());
    const w = new FileWriter(root);
    const before = w.read(f);
    // Simulate a write that truncated the file and then failed: disk is now empty.
    writeFileSync(f, Buffer.alloc(0));
    w.write(f, before);
    expect(readFileSync(f).equals(bomFile())).toBe(true);
  });

  it('a file never read through this writer is probed on disk (no BOM => none added)', () => {
    const f = join(root, 'plain.ts');
    writeFileSync(f, 'abc');
    new FileWriter(root).write(f, 'xyz');
    expect(readFileSync(f).equals(Buffer.from('xyz'))).toBe(true);
  });

  it('a file without a BOM never gains one', () => {
    const f = join(root, 'plain.ts');
    writeFileSync(f, 'abc');
    const w = new FileWriter(root);
    w.write(f, w.read(f) + 'd');
    expect(readFileSync(f).equals(Buffer.from('abcd'))).toBe(true);
  });

  it('a newly created file gets no BOM', () => {
    const f = join(root, 'new.ts');
    new FileWriter(root).write(f, 'hello');
    expect(readFileSync(f).equals(Buffer.from('hello'))).toBe(true);
  });

  it('an edit at offset 0 of a BOM file lands on the right chars and preserves the BOM (through EditStore)', () => {
    const f = join(root, 'bom.ts');
    writeFileSync(f, bomFile());
    const w = new FileWriter(root);
    const before = w.read(f);
    const store = new EditStore('ws_1');
    store.stage({
      editId: 'e1',
      workspaceId: 'ws_1',
      fileChanges: [{ fileName: f, textChanges: [{ span: { start: 0, length: 1 }, newText: 'Z' }] }],
      diff: '',
      affectedFiles: [f],
      preconditions: { [f]: hashContent(before) },
      diagnosticsBefore: [],
    });
    store.commit('e1', w);
    expect(readFileSync(f).equals(Buffer.concat([BOM_BYTES, Buffer.from('Zbc\r\ndef\r\n')]))).toBe(true);
    store.revertLast(w);
    expect(readFileSync(f).equals(bomFile())).toBe(true); // undo keeps the BOM too
  });

  // ts.sys.readFile decodes a UTF-16 BOM as UTF-16 while FileWriter speaks only UTF-8, so the
  // two text sources could never agree on offsets or hashes. Refuse at read rather than hand
  // back mojibake that surfaces downstream as a false, unfixable PreconditionDriftError.
  it('read() refuses a UTF-16LE-BOM file, naming the file and the encoding', () => {
    const f = join(root, 'utf16le.ts');
    writeFileSync(f, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('abc', 'utf16le')]));
    let err: unknown;
    try {
      new FileWriter(root).read(f);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(UnsupportedEncodingError);
    // assertWithinRoot normalizes separators, so the message names the normalized path.
    expect((err as Error).message).toContain(f.replace(/\\/g, '/'));
    expect((err as Error).message).toContain('UTF-16LE');
  });

  it('read() refuses a UTF-16BE-BOM file, naming the file and the encoding', () => {
    const be = Buffer.from('abc', 'utf16le');
    be.swap16();
    const f = join(root, 'utf16be.ts');
    writeFileSync(f, Buffer.concat([Buffer.from([0xfe, 0xff]), be]));
    let err: unknown;
    try {
      new FileWriter(root).read(f);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(UnsupportedEncodingError);
    expect((err as Error).message).toContain(f.replace(/\\/g, '/'));
    expect((err as Error).message).toContain('UTF-16BE');
  });

  it('the UTF-8-BOM and no-BOM cases still round-trip byte-for-byte', () => {
    const w = new FileWriter(root);
    const withBom = join(root, 'still-bom.ts');
    writeFileSync(withBom, bomFile());
    w.write(withBom, w.read(withBom));
    expect(readFileSync(withBom).equals(bomFile())).toBe(true);

    const plain = join(root, 'still-plain.ts');
    const plainBytes = Buffer.from('abc\r\ndef\r\n', 'utf8');
    writeFileSync(plain, plainBytes);
    w.write(plain, w.read(plain));
    expect(readFileSync(plain).equals(plainBytes)).toBe(true);
  });

  it('through EditStore.commit the refusal surfaces as UnsupportedEncodingError, not PreconditionDriftError', () => {
    const f = join(root, 'utf16-commit.ts');
    // Stage against the UTF-8 text, then replace the file with its UTF-16LE form: the bytes the
    // commit re-reads are exactly what a UTF-16 checkout would hand it.
    writeFileSync(f, Buffer.from('abc\r\ndef\r\n', 'utf8'));
    const w = new FileWriter(root);
    const before = w.read(f);
    const store = new EditStore('ws_1');
    store.stage({
      editId: 'e1',
      workspaceId: 'ws_1',
      fileChanges: [{ fileName: f, textChanges: [{ span: { start: 0, length: 1 }, newText: 'Z' }] }],
      diff: '',
      affectedFiles: [f],
      preconditions: { [f]: hashContent(before) },
      diagnosticsBefore: [],
    });
    writeFileSync(f, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(before, 'utf16le')]));
    let err: unknown;
    try {
      store.commit('e1', w);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(UnsupportedEncodingError);
    expect(err).not.toBeInstanceOf(PreconditionDriftError);
    expect((err as Error).message).toContain('UTF-16LE');
  });

  it('through EditStore.revertLast the refusal surfaces as UnsupportedEncodingError, not RevertConflictError', () => {
    const f = join(root, 'utf16-revert.ts');
    writeFileSync(f, Buffer.from('abc\r\ndef\r\n', 'utf8'));
    const w = new FileWriter(root);
    const before = w.read(f);
    const store = new EditStore('ws_1');
    store.stage({
      editId: 'e1',
      workspaceId: 'ws_1',
      fileChanges: [{ fileName: f, textChanges: [{ span: { start: 0, length: 1 }, newText: 'Z' }] }],
      diff: '',
      affectedFiles: [f],
      preconditions: { [f]: hashContent(before) },
      diagnosticsBefore: [],
    });
    const { sequence } = store.commit('e1', w);
    const after = readFileSync(f, 'utf8');
    // Rewrite the committed target as UTF-16LE-with-BOM: the revert's re-read hits the refusal.
    writeFileSync(f, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(after, 'utf16le')]));
    let err: unknown;
    try {
      store.revertLast(w);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(UnsupportedEncodingError);
    expect(err).not.toBeInstanceOf(RevertConflictError);
    expect((err as Error).message).toContain('UTF-16LE');
    // The refusal dropped nothing: restore the UTF-8 post-edit bytes and the same record reverts.
    writeFileSync(f, Buffer.from(after, 'utf8'));
    expect(store.revertLast(w)).toBe(sequence);
    expect(readFileSync(f, 'utf8')).toBe(before);
  });
});
