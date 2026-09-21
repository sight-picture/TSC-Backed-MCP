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
// what ts.sys.readFile yields), and write() re-attaches a BOM iff the file had one when last read (else, if never read, iff
// the disk has one now). Preview-time precondition hashes and span offsets MUST
// be computed from FileWriter.read-equivalent (BOM-stripped) text, or every apply
// refuses as drift / every splice lands one char late.
export class FileWriter {
  // BOM presence as last SEEN by read(). A failed writeFileSync leaves the file
  // truncated, so probing the disk at restore time would see no BOM and drop it
  // permanently; the read-time observation is what a restore must honour.
  #bomSeen = new Map<string, boolean>();

  constructor(private readonly root: string) {}

  isReadOnly(): boolean {
    return process.env.TS_MCP_READONLY === '1';
  }

  read(fileName: string): string {
    const safe = assertWithinRoot(fileName, this.root);
    const raw = readFileSync(safe, 'utf8');
    this.#bomSeen.set(safe, raw.charCodeAt(0) === 0xfeff);
    return stripBom(raw);
  }

  write(fileName: string, content: string): void {
    const safe = assertWithinRoot(fileName, this.root);
    if (this.isReadOnly()) throw new ReadOnlyViolationError(safe);
    const hadBom = this.#bomSeen.get(safe) ?? diskHasBom(safe);
    writeFileSync(safe, hadBom ? BOM + content : content, 'utf8');
    this.#bomSeen.set(safe, hadBom);
  }
}
