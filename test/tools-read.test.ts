import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { WorkerRemoteError } from '../src/host/supervisor.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { documentSymbolsTool } from '../src/tools/document-symbols.js';
import { gotoDefinitionTool } from '../src/tools/goto-definition.js';
import { findReferencesTool } from '../src/tools/find-references.js';
import { renamePreviewTool } from '../src/tools/rename.js';

// Reads the flat fixture in place (read tools write nothing), through the same descriptors the
// MCP server registers.
const flatTsconfig = resolve('test/fixtures/flat/tsconfig.json');
const idx = resolve('test/fixtures/flat/src/index.ts');

let rt: Runtime;
beforeEach(async () => {
  rt = new Runtime(createApplyIo);
  await rt.load(flatTsconfig);
});
afterEach(() => rt.dispose());

describe('document_symbols (agent-facing)', () => {
  it('takes a workspace-relative file and returns re-addressable symbols without internal offsets', async () => {
    const r = (await documentSymbolsTool.run(rt, { file: 'src/index.ts' })) as {
      symbols: { name: string; kind: string; line: number; text: string }[];
      total: number;
      omitted: number;
      truncated: boolean;
    };
    expect(r.symbols).toEqual([
      { name: 'greet', kind: 'function', line: 1, text: 'greet' },
      { name: 'greeting', kind: 'const', line: 4, text: 'greeting' },
    ]);
    expect(r).toMatchObject({ total: 2, omitted: 0, truncated: false });
    expect(r).not.toHaveProperty('queriedFileExternal');
  });

  it('accepts the same file as an absolute path', async () => {
    const rel = await documentSymbolsTool.run(rt, { file: 'src/index.ts' });
    const abs = await documentSymbolsTool.run(rt, { file: idx });
    expect(abs).toEqual(rel);
  });
});

describe('goto_definition (agent-facing)', () => {
  it('addresses the symbol by line+text and answers grouped, with the resolved position echoed', async () => {
    const r = (await gotoDefinitionTool.run(rt, { file: 'src/index.ts', line: 4, text: 'greet' })) as {
      results: Record<string, { line: number; text: string; src: string }[]>;
      total: number;
      at: { line: number; character: number };
      projects: string[];
    };
    expect(r.results).toEqual({
      'src/index.ts': [{ line: 1, text: 'greet', src: 'export function greet(who: string): string {', kind: 'function' }],
    });
    expect(r.total).toBe(1);
    expect(r.at).toEqual({ line: 4, character: 25 });
    expect(r.projects).toEqual(['tsconfig.json']);
  });

  it('a name that is not on the line fails with a code and a hint listing what is', async () => {
    const err = (await gotoDefinitionTool.run(rt, { file: 'src/index.ts', line: 4, text: 'nope' }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('SymbolNotOnLine');
    expect(err.message).toMatch(/tokens on that line: export, const, greeting, greet/);
  });

  it('a workspace-relative file that does not exist is FileNotFound naming the resolved path, not NoOwner', async () => {
    const err = (await gotoDefinitionTool.run(rt, { file: 'src/missing.ts', line: 1, text: 'x' }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('FileNotFound');
    expect(err.message).toContain(`file not found: ${resolve('test/fixtures/flat/src/missing.ts').replace(/\\/g, '/')}`);
  });

  it('an existing file no project owns is still an attributed NoOwner error', async () => {
    const err = (await documentSymbolsTool.run(rt, { file: 'tsconfig.json' }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('NoOwner');
  });

  it.each(['src', ''])('a directory (%j) is refused as not a file', async (file) => {
    const err = (await findReferencesTool.run(rt, { file, line: 1, text: 'x' }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('InvalidArgument');
    expect(err.message).toMatch(/is a directory, not a file/);
  });
});

describe('find_references (agent-facing)', () => {
  it('answers grouped by file with re-addressable hits, the resolved position, and the projects consulted', async () => {
    const r = (await findReferencesTool.run(rt, { file: 'src/index.ts', line: 1, text: 'greet' })) as {
      results: Record<string, { line: number; text: string; src: string }[]>;
      total: number;
      omitted: number;
      truncated: boolean;
      at: { line: number; character: number };
      projects: string[];
    };
    expect(Object.keys(r.results)).toEqual(['src/index.ts']);
    expect(r.results['src/index.ts']!.map((h) => h.line)).toEqual([1, 4]);
    expect(r.results['src/index.ts']![1]).toMatchObject({ text: 'greet', src: "export const greeting = greet('world');" });
    expect(r).toMatchObject({ total: 2, omitted: 0, truncated: false, at: { line: 1, character: 17 }, projects: ['tsconfig.json'] });
  });

  it('cap limits the hits, never the true total', async () => {
    const r = (await findReferencesTool.run(rt, { file: 'src/index.ts', line: 1, text: 'greet', cap: 1 })) as {
      results: Record<string, unknown[]>;
      total: number;
      omitted: number;
      truncated: boolean;
    };
    expect(r).toMatchObject({ total: 2, omitted: 1, truncated: true });
    expect(Object.values(r.results).flat()).toHaveLength(1);
  });
});

describe('rename_preview (agent-facing)', () => {
  it('addresses the identifier by line+text and lists affected files workspace-relative; nothing is written', async () => {
    const before = readFileSync(idx, 'utf8');
    const r = (await renamePreviewTool.run(rt, { file: 'src/index.ts', line: 1, text: 'greet', newName: 'salute' })) as {
      editId: string;
      totalFiles: number;
      totalLocations: number;
      files: { fileName: string; changes: number }[];
    };
    expect(r.editId).toBeTruthy();
    expect(r).toMatchObject({ totalFiles: 1, totalLocations: 2 });
    expect(r.files).toEqual([{ fileName: 'src/index.ts', changes: 2 }]);
    expect(readFileSync(idx, 'utf8')).toBe(before);
  });

  it('a position that is not renameable is still an attributed NotRenameable error', async () => {
    const err = (await renamePreviewTool
      .run(rt, { file: 'src/index.ts', line: 1, text: 'string', newName: 'x' })
      .catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('NotRenameable');
  });
});
