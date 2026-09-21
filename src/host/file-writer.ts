import { closeSync, openSync, readFileSync, readSync, writeFileSync } from 'node:fs';
import { assertWithinRoot } from '../core/paths.js';
import { BOM, stripBom } from '../core/source-text.js';

export class ReadOnlyViolationError extends Error {
  constructor(fileName: string) {
    super(`TS_MCP_READONLY is set; refusing to write ${fileName}`);
    this.name = 'ReadOnlyViolationError';
  }
}

/** True iff the file currently on disk starts with the UTF-8 BOM bytes; missing/unreadable => false. */
function diskHasBom(path: string): boolean {
  let fd: number | undefined;
  try {
    fd = openSync(path, 'r');
    const buf = Buffer.alloc(3);
    return readSync(fd, buf, 0, 3, 0) === 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

// THE ONLY module in the server permitted to write to disk. A structural test
// asserts nothing outside *_apply / revert_* imports it.
//
// It is also THE text source for edits: read() returns BOM-stripped text (exactly
// what ts.sys.readFile yields), and write() re-attaches a BOM iff the file on
// disk currently has one. Preview-time precondition hashes and span offsets MUST
// be computed from FileWriter.read-equivalent (BOM-stripped) text, or every apply
// refuses as drift / every splice lands one char late.
export class FileWriter {
  constructor(private readonly root: string) {}

  isReadOnly(): boolean {
    return process.env.TS_MCP_READONLY === '1';
  }

  read(fileName: string): string {
    return stripBom(readFileSync(assertWithinRoot(fileName, this.root), 'utf8'));
  }

  write(fileName: string, content: string): void {
    const safe = assertWithinRoot(fileName, this.root);
    if (this.isReadOnly()) throw new ReadOnlyViolationError(safe);
    writeFileSync(safe, diskHasBom(safe) ? BOM + content : content, 'utf8');
  }
}
