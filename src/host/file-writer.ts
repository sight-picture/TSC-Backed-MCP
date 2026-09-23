import { closeSync, openSync, readFileSync, readSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { assertWithinRoot } from '../core/paths.js';
import { isReadOnlyEnv, ReadOnlyViolationError } from '../core/read-only.js';
import { BOM, stripBom, UnsupportedEncodingError } from '../core/source-text.js';

// Defined in core so the apply orchestration can use it without importing this module.
export { ReadOnlyViolationError };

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

/** The UTF-16 encoding named by the buffer's BOM (`FE FF` / `FF FE`), or undefined for anything else. */
function utf16Bom(buf: Buffer): 'UTF-16BE' | 'UTF-16LE' | undefined {
  if (buf.length < 2) return undefined;
  if (buf[0] === 0xfe && buf[1] === 0xff) return 'UTF-16BE';
  if (buf[0] === 0xff && buf[1] === 0xfe) return 'UTF-16LE';
  return undefined;
}

// THE ONLY module in the server permitted to write to disk. A structural test
// asserts nothing outside *_apply / revert_* imports it.
//
// It is also THE text source for edits: read() returns BOM-stripped UTF-8 text (exactly
// what ts.sys.readFile yields for a UTF-8 file) or throws UnsupportedEncodingError for a
// UTF-16-BOM file, whose text the two sides could not agree on;
// and write() re-attaches a BOM iff the file had one when last read (else, if never read, iff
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
    return isReadOnlyEnv();
  }

  read(fileName: string): string {
    const safe = assertWithinRoot(fileName, this.root);
    const buf = readFileSync(safe);
    // ts.sys.readFile decodes a UTF-16 BOM (FE FF / FF FE) as UTF-16; this writer speaks
    // only UTF-8, so the two text sources would disagree on every offset and hash and the
    // apply would surface as an unfixable "changed or unreadable since preview" drift.
    // Refuse at the source instead of handing back mojibake. Byte sniff, mirroring
    // diskHasBom above; a BOM-less UTF-16 file is UTF-8-decoded by ts.sys.readFile too,
    // so both sides agree there and it stays out of scope.
    const utf16 = utf16Bom(buf);
    if (utf16) throw new UnsupportedEncodingError(safe, utf16);
    const raw = buf.toString('utf8');
    this.#bomSeen.set(safe, raw.charCodeAt(0) === 0xfeff);
    return stripBom(raw);
  }

  write(fileName: string, content: string): void {
    const safe = assertWithinRoot(fileName, this.root);
    if (this.isReadOnly()) throw new ReadOnlyViolationError(safe);
    const hadBom = this.#bomSeen.get(safe) ?? diskHasBom(safe);
    // Write to a temp file in the same directory (so the rename below is a
    // same-filesystem, atomic replace) and only then swap it in. The target
    // is never opened for writing directly, so a failure mid-write can no
    // longer truncate it — the temp file is discarded and the target is
    // left byte-identical to what it was before this call.
    const tmp = `${safe}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`;
    try {
      writeFileSync(tmp, hadBom ? BOM + content : content, 'utf8');
      renameSync(tmp, safe);
    } catch (err) {
      try {
        rmSync(tmp, { force: true });
      } catch {
        // best-effort cleanup; the original error is what matters.
      }
      throw err;
    }
    this.#bomSeen.set(safe, hadBom);
  }
}
