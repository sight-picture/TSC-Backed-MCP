// Text-source convention: server-side file text NEVER contains a leading UTF-8 BOM.
// This matches ts.sys.readFile (which strips it), so hashes, spans and splices
// computed by the compiler side and by FileWriter.read agree on offsets.
// FileWriter.write re-attaches the BOM on disk iff the file already had one.
export const BOM = '﻿';

export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
