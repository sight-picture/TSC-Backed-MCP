import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { FileWriter, ReadOnlyViolationError } from '../src/host/file-writer.js';
import { PathEscapeError } from '../src/core/paths.js';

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
