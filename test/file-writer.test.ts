import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { FileWriter, ReadOnlyViolationError } from '../src/host/file-writer.js';
import { PathEscapeError } from '../src/core/paths.js';
import { EditStore } from '../src/host/edit-store.js';
import { hashContent } from '../src/core/hash.js';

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
});

describe('FileWriter BOM handling (single text source, matches ts.sys.readFile)', () => {
  const BOM_BYTES = Buffer.from([0xef, 0xbb, 0xbf]);
  const bomFile = () => Buffer.concat([BOM_BYTES, Buffer.from('abc\r\ndef\r\n', 'utf8')]);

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
});
