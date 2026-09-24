// Text-source convention: server-side file text is UTF-8 and NEVER contains a leading
// UTF-8 BOM. Parity with ts.sys.readFile (which strips that BOM) holds for UTF-8 with or
// without one, so hashes, spans and splices computed by the compiler side and by
// FileWriter.read agree on offsets. Parity does NOT hold for UTF-16: ts.sys.readFile
// decodes a UTF-16 BOM (FE FF / FF FE) as UTF-16 while this side speaks only UTF-8, so
// FileWriter.read detects those two byte prefixes and refuses with
// UnsupportedEncodingError instead of handing back mojibake.
// FileWriter.write re-attaches the UTF-8 BOM on disk iff the file already had one.
export const BOM = '\uFEFF';

export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

// Lives in core (mirroring ReadOnlyViolationError in core/read-only.ts) so EditStore can
// `instanceof` it: the structural sole-writer guard forbids any module but the apply
// orchestration from importing host/file-writer.js.
export class UnsupportedEncodingError extends Error {
  constructor(
    readonly fileName: string,
    readonly encoding: string,
  ) {
    super(
      `${fileName} is ${encoding}-encoded; this server reads and writes UTF-8 only. ` +
        `Re-save the file as UTF-8 and retry.`,
    );
    this.name = 'UnsupportedEncodingError';
  }
}
