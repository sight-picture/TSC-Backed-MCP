import { readFileSync, writeFileSync } from 'node:fs';
import { assertWithinRoot } from '../core/paths.js';

export class ReadOnlyViolationError extends Error {
  constructor(fileName: string) {
    super(`TS_MCP_READONLY is set; refusing to write ${fileName}`);
    this.name = 'ReadOnlyViolationError';
  }
}

// THE ONLY module in the server permitted to write to disk. A structural test
// asserts nothing outside *_apply / revert_* imports it.
export class FileWriter {
  constructor(private readonly root: string) {}

  isReadOnly(): boolean {
    return process.env.TS_MCP_READONLY === '1';
  }

  read(fileName: string): string {
    return readFileSync(assertWithinRoot(fileName, this.root), 'utf8');
  }

  write(fileName: string, content: string): void {
    const safe = assertWithinRoot(fileName, this.root);
    if (this.isReadOnly()) throw new ReadOnlyViolationError(safe);
    writeFileSync(safe, content, 'utf8');
  }
}
