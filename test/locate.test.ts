import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';
import { at, offsetOf } from './helpers/at.js';

const flat = resolve('test/fixtures/flat/tsconfig.json');
const idx = resolve('test/fixtures/flat/src/index.ts');

let sup: Supervisor;
afterEach(() => sup?.killAll());

type Hit = { file: string; start: number; length: number; line: number; character: number; text: string; src: string; occ?: number };
type Refs = { items: Hit[]; total: number; at: { line: number; character: number }; occurrences?: number };

describe('worker position by line+text', () => {
  it('find_references by line+text answers exactly what the offset form answers, and echoes where it landed', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const byText = (await sup.request('ws_1', { kind: 'findReferences', ...at(idx, 'greet') })) as Refs;
    const byOffset = (await sup.request('ws_1', { kind: 'findReferences', file: idx, position: offsetOf(idx, 'greet') })) as Refs;
    expect(byText.items.map((i) => i.start)).toEqual(byOffset.items.map((i) => i.start));
    expect(byText.at).toEqual({ line: 1, character: 17 });
    expect(byOffset.at).toEqual({ line: 1, character: 17 });
  });

  it('every reference is re-addressable: line, character, text and the trimmed source line', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const r = (await sup.request('ws_1', { kind: 'findReferences', ...at(idx, 'greet') })) as Refs;
    const call = r.items.find((i) => i.line === 4)!;
    expect(call).toMatchObject({ text: 'greet', src: "export const greeting = greet('world');", length: 5 });
    expect(call.character).toBe("export const greeting = greet('world');".indexOf("greet('world')") + 1);
    expect(call.occ).toBeUndefined(); // `greeting` is a different token, so this is the first `greet` on its line
  });

  it('a name that is not on the line is SymbolNotOnLine, listing the tokens that are', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const err = (await sup
      .request('ws_1', { kind: 'findReferences', file: idx, line: 4, text: 'nope' })
      .catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('SymbolNotOnLine');
    expect(err.message).toMatch(/tokens on that line: export, const, greeting, greet/);
  });

  it('a reserved word is refused by every position request instead of retargeting to the adjacent declaration', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    for (const kind of ['findReferences', 'renamePreview', 'symbolInfo', 'gotoDefinition']) {
      const res = await sup
        .request('ws_1', { kind, file: idx, line: 1, text: kind === 'symbolInfo' ? 'function' : 'export', newName: 'zzz' })
        .catch((e: unknown) => e);
      expect(res, kind).toBeInstanceOf(WorkerRemoteError);
      const err = res as WorkerRemoteError;
      expect(err.code, kind).toBe('SymbolNotOnLine');
      expect(err.message, kind).toMatch(/is a reserved word, not a symbol; identifiers on line 1: greet, who, string$/);
    }
  });

  it('symbol_info reports the name of the symbol, never the queried text', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const r = (await sup.request('ws_1', { kind: 'symbolInfo', ...at(idx, "greet('world')") })) as { name: string; kind: string };
    expect(r).toMatchObject({ name: 'greet', kind: 'function' });
  });

  it('a line beyond the file is LineOutOfRange', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const err = (await sup
      .request('ws_1', { kind: 'findReferences', file: idx, line: 99, text: 'greet' })
      .catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('LineOutOfRange');
  });

  it('`line` without `text` is an InvalidArgument', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const err = (await sup.request('ws_1', { kind: 'findReferences', file: idx, line: 1 }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('InvalidArgument');
  });

  it('goto_definition and rename_preview take line+text too', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const def = (await sup.request('ws_1', { kind: 'gotoDefinition', ...at(idx, "greet('world')") })) as { items: Hit[] };
    expect(def.items.map((i) => i.line)).toEqual([1]);
    const preview = (await sup.request('ws_1', { kind: 'renamePreview', ...at(idx, 'greet'), newName: 'salute', previewSequence: 1 })) as {
      affectedFiles: string[];
    };
    expect(preview.affectedFiles).toHaveLength(1);
  });

  it('document_symbols items are re-addressable by line and text', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const r = (await sup.request('ws_1', { kind: 'documentSymbols', file: idx })) as {
      symbols: { name: string; line: number; text: string }[];
    };
    expect(r.symbols.find((s) => s.name === 'greet')).toMatchObject({ line: 1, text: 'greet' });
    expect(r.symbols.find((s) => s.name === 'greeting')).toMatchObject({ line: 4, text: 'greeting' });
  });

  it('`position` together with a line-form field is an InvalidArgument, never silently one of them', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    for (const extra of [{ line: 1, text: 'greet' }, { line: 1 }, { text: 'greet' }, { occurrence: 1 }]) {
      const err = await sup.request('ws_1', { kind: 'findReferences', file: idx, position: offsetOf(idx, 'greet'), ...extra }).catch((e: unknown) => e);
      expect((err as WorkerRemoteError).code, JSON.stringify(extra)).toBe('InvalidArgument');
    }
  });

  it('enclosing_symbol refuses `position` with a bare `line` too, instead of answering for the line', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const err = await sup.request('ws_1', { kind: 'enclosingSymbol', file: idx, position: offsetOf(idx, 'greet'), line: 4 }).catch((e: unknown) => e);
    expect((err as WorkerRemoteError).code).toBe('InvalidArgument');
  });
});

describe('at() test helper', () => {
  it('refuses a needle that stops inside a longer token instead of addressing that token', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tsc-mcp-at-'));
    try {
      const f = join(dir, 'a.ts');
      writeFileSync(f, 'const greeting = 1;\n');
      expect(() => at(f, 'greet')).toThrow(/whole code identifier/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
