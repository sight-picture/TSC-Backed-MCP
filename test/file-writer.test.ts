import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileWriter, ReadOnlyViolationError } from '../src/host/file-writer.js';
import { PathEscapeError } from '../src/core/paths.js';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'fw-'));
  writeFileSync(join(root, 'a.ts'), 'export const a = 1;\n');
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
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

  it('refuses a write outside root even in read-only mode', () => {
    process.env.TS_MCP_READONLY = '1';
    expect(() => new FileWriter(root).write(join(root, '..', 'evil.ts'), 'x')).toThrow();
  });
});
