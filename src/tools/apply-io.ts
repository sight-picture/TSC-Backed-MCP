import type { EditIo } from '../host/edit-store.js';
import { FileWriter } from '../host/file-writer.js';

// THE one module that instantiates FileWriter for the tool layer (the structural test pins
// this file as the only allowed importer besides file-writer.ts itself). Callers hand the
// resulting io to host/apply.ts, which never sees the writer.
export function createApplyIo(rootDir: string): EditIo & { isReadOnly(): boolean } {
  const w = new FileWriter(rootDir);
  return {
    read: (f) => w.read(f),
    write: (f, c) => w.write(f, c),
    isReadOnly: () => w.isReadOnly(),
  };
}
