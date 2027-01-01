import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { SPINE_TOOLS } from '../../src/tools/catalog.js';
import { toWireInputSchema } from '../../src/tools/schema.js';
import { createApplyIo } from '../../src/tools/apply-io.js';
import { createServer } from '../../src/host/server.js';
import { Runtime } from '../../src/host/runtime.js';
import { registeredKinds } from '../../src/worker/handlers.js';
import {
  NAMED_ERROR_MODULES,
  bareThrowViolations,
  registryParityViolations,
  srcFiles,
  stripComments,
  throwsBareError,
} from './scan.js';

// Agent-cost guards for the read surface (S1 design, "tools/list budget" and "Structural guards").

const DESCRIPTION_LIMIT = 400;
// The serialized tools/list result exactly as a client receives it, for the full (writable) surface.
// Every tool schema is paid for in every agent session; this only ever goes DOWN without operator
// sign-off. History: 24446 was the measured SDK-built payload including `openWorldHint: false`;
// lowered 2026-09-24 to the measured size once server.ts built the list itself without `$schema`,
// the safe-integer bounds and `execution` (no description or annotation removed). Raised 2026-09-24
// by exactly +256 B (21292 -> 21548), the measured cost of describing the five bare inputs
// (workspace_close/revert_apply_by_sequence workspaceId, both editIds, sequence).
// Set to the measured 21668 when `cap`/`diffLimit` gained maxima (ADR 0005; operator-approved up to
// +140 B): the measured payload was 21545 before.
// S2 module graph approval, 2026-12-26. Two graph reads add 1814 bytes.
// S2 import cycles approval. find_circular_imports adds 1126 bytes (23482 -> 24608).
// S2 layer rules approval. check_layer_violations adds 1226 bytes (24608 -> 25834).
// S2 complexity approval. get_complexity_metrics adds 892 bytes (25834 -> 26726).
// S2 coupling approval. get_coupling_metrics adds 942 bytes (26726 -> 27668).
// S2 cohesion approval. get_cohesion_metrics adds 943 bytes (27668 -> 28611).
// S2 unused symbols approval. find_unused_symbols adds 1080 bytes (28611 -> 29691).
// S2 unused imports approval. find_unused_imports adds 981 bytes (29691 -> 30672).
// S2 duplicate code approval. find_duplicated_code adds 1052 bytes (30672 -> 31724).
// S2 type coverage approval. type_coverage adds 1013 bytes (31724 -> 32737).
// S2 test references approval. Both projections add 2461 bytes (32737 -> 35198).
// S3 import cleanup approval, 2026-12-26. Four tools and generic verification add exactly 3429 bytes (35198 -> 38627), measured through the real SDK.
// S3 code fix approval. Two tools and diagnostic action identity add 2269 bytes (38627 -> 40896).
// S3 add import approval. Two tools add 2081 bytes (40896 -> 42977).
// S3 refactor and extraction pairs add 6410 bytes (42977 -> 49387).
// S3 document and range formatting pairs add 3967 bytes (49387 -> 53354).
// S3 fix_all adds 2180 bytes (53354 -> 55534).
const TOOLS_LIST_BYTES_CEILING = 55534;

// Measured through the real server and SDK client, not a reconstruction: server.ts builds each
// entry (schema conversion + annotations) and the SDK serializes it, so a mirror silently misses
// changes to either.
async function listedTools(): Promise<Tool[]> {
  const saved = process.env.TS_MCP_READONLY;
  delete process.env.TS_MCP_READONLY; // the full surface, writers included, is the budgeted payload
  const runtime = new Runtime(createApplyIo);
  const server = createServer(runtime);
  const client = new Client({ name: 'read-surface', version: '0.0.0' });
  try {
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    await client.connect(clientSide);
    return (await client.listTools()).tools;
  } finally {
    await client.close();
    await server.close();
    runtime.dispose();
    if (saved === undefined) delete process.env.TS_MCP_READONLY;
    else process.env.TS_MCP_READONLY = saved;
  }
}

describe('scanner sanity: throwsBareError sees real violations', () => {
  it('flags `throw new Error(...)` however it is spaced', () => {
    expect(throwsBareError("throw new Error('x');")).toBe(true);
    expect(throwsBareError('throw   new  Error (`x`)')).toBe(true);
  });

  it('flags `throw Error(` and `reject(new Error(` too', () => {
    expect(throwsBareError("throw Error('x');")).toBe(true);
    expect(throwsBareError("reject(new Error('x'));")).toBe(true);
    expect(throwsBareError("return Promise.reject(\n  new Error('x'),\n);")).toBe(true);
    expect(throwsBareError("reject(new WorkerNotRunningError('x'));")).toBe(false);
  });

  it('does not flag a named error class, a non-throw `new Error`, or a commented-out throw', () => {
    expect(throwsBareError("throw new InvalidArgumentError('x');")).toBe(false);
    expect(throwsBareError("const e = new Error('x'); return e;")).toBe(false);
    expect(throwsBareError(stripComments("// throw new Error('x');\nconst a = 1;"))).toBe(false);
  });
});

describe('structural: tool descriptions are budgeted', () => {
  it(`every description is at most ${DESCRIPTION_LIMIT} characters`, () => {
    const over = SPINE_TOOLS.filter((t) => t.description.length > DESCRIPTION_LIMIT).map((t) => `${t.name} (${t.description.length})`);
    expect(over).toEqual([]);
  });

  it('the serialized tools/list, as a client receives it, stays under the ceiling', async () => {
    const tools = await listedTools();
    expect(tools.length, 'measured a partial surface').toBe(SPINE_TOOLS.length);
    const measured = Buffer.byteLength(JSON.stringify(tools), 'utf8');
    console.log(JSON.stringify({ toolsListBytes: measured, count: tools.length }));
    expect(measured).toBeLessThanOrEqual(TOOLS_LIST_BYTES_CEILING);
  });

  it('every tool input property on the wire carries a non-empty description', async () => {
    const tools = await listedTools();
    const bare = tools.flatMap((t) =>
      Object.entries(t.inputSchema.properties ?? {})
        .filter(([, p]) => typeof (p as { description?: unknown }).description !== 'string' || !(p as { description: string }).description.trim())
        .map(([name]) => `${t.name}.${name}`),
    );
    expect(tools.length, 'measured a partial surface').toBe(SPINE_TOOLS.length);
    expect(bare).toEqual([]);
  });

  // The exact map, so a new `cap`/`diffLimit` input cannot ship without a maximum.
  it('every cap and diffLimit on the wire declares its maximum', async () => {
    const maxima = Object.fromEntries(
      (await listedTools()).flatMap((t) =>
        Object.entries(t.inputSchema.properties ?? {})
          .filter(([name]) => name === 'cap' || name === 'diffLimit')
          .map(([name, p]) => [`${t.name}.${name}`, (p as { maximum?: number }).maximum]),
      ),
    );
    expect(maxima).toEqual({
      'callers_callees.cap': 500,
      'check_layer_violations.cap': 500,
      'format_document_preview.cap': 500,
      'format_document_preview.diffLimit': 100_000,
      'format_range_preview.cap': 500,
      'format_range_preview.diffLimit': 100_000,
      'refactor_preview.cap': 500,
      'refactor_preview.diffLimit': 100_000,
      'extract_method_preview.cap': 500,
      'extract_method_preview.diffLimit': 100_000,
      'extract_variable_preview.cap': 500,
      'extract_variable_preview.diffLimit': 100_000,
      'add_import_preview.cap': 500,
      'add_import_preview.diffLimit': 100_000,
      'fix_all_preview.cap': 500,
      'fix_all_preview.diffLimit': 100_000,
      'code_fix_preview.cap': 500,
      'code_fix_preview.diffLimit': 100_000,
      'document_symbols.cap': 500,
      'find_circular_imports.cap': 500,
      'find_duplicated_code.cap': 500,
      'find_implementations.cap': 500,
      'find_references.cap': 500,
      'find_unused_imports.cap': 500,
      'test_reference_map.cap': 500,
      'test_related_files.cap': 500,
      'type_coverage.cap': 500,
      'find_unused_symbols.cap': 500,
      'get_cohesion_metrics.cap': 500,
      'get_complexity_metrics.cap': 500,
      'get_coupling_metrics.cap': 500,
      'get_syntax_tree.cap': 1000,
      'goto_definition.cap': 500,
      'goto_type_definition.cap': 500,
      'module_dependencies.cap': 500,
      'project_diagnostics.cap': 500,
      'project_graph.cap': 500,
      'organize_imports_preview.cap': 500,
      'organize_imports_preview.diffLimit': 100_000,
      'remove_unused_imports_preview.cap': 500,
      'remove_unused_imports_preview.diffLimit': 100_000,
      'rename_preview.cap': 500,
      'rename_preview.diffLimit': 100_000,
      'symbol_search.cap': 500,
      'type_hierarchy.cap': 500,
    });
  });

  it('advertises bounded duplicate runs as read-only', async () => {
    const tool = (await listedTools()).find((entry) => entry.name === 'find_duplicated_code');
    expect(tool).toMatchObject({
      annotations: { readOnlyHint: true, destructiveHint: false },
      inputSchema: { properties: { minTokens: { type: 'integer', minimum: 20, maximum: 500 } } },
    });
  });

  it('describes symbol search matching and diagnostic ownership on the wire', async () => {
    const tools = await listedTools();
    const project = tools.find((entry) => entry.name === 'project_diagnostics')?.inputSchema.properties?.project;
    expect.soft(project).toHaveProperty('description', expect.stringContaining('first in graph order'));
    const tool = tools.find((entry) => entry.name === 'symbol_search');
    expect.soft(tool?.description).toContain('Substrings can match word starts or capitals.');
    expect.soft(tool?.description).toContain('Query chunks with capitals can match midword in exact case.');
    expect.soft(tool?.inputSchema.properties?.query).toHaveProperty('description', 'Name or pattern. See tool description.');
  });

  it('tools/list carries no lossless overhead: no $schema, no safe-integer bounds, no execution', async () => {
    const wire = JSON.stringify(await listedTools());
    expect(wire).not.toContain('"$schema"');
    expect(wire).not.toContain(String(Number.MAX_SAFE_INTEGER));
    expect(wire).not.toContain('"execution"');
  });
});

describe('structural: toWireInputSchema', () => {
  it('drops only the safe-integer bounds; a real bound and every description survive', () => {
    const wire = toWireInputSchema({
      n: z.number().int().min(1).describe('count'),
      m: z.number().int().max(5),
      s: z.string().optional(),
    });
    expect(wire).toEqual({
      type: 'object',
      properties: {
        n: { type: 'integer', minimum: 1, description: 'count' },
        m: { type: 'integer', maximum: 5 },
        s: { type: 'string' },
      },
      required: ['n', 'm'],
    });
  });

  it('a shape-less tool advertises an empty object schema', () => {
    expect(toWireInputSchema({})).toEqual({ type: 'object', properties: {} });
  });
});

describe('structural: workspaceId field text is stated once in source', () => {
  it('no tool module restates a shared workspaceId description', () => {
    const texts = ['Omit only when exactly one workspace is loaded.', 'Required: mutating tools never guess the workspace.'];
    const restated = srcFiles()
      .filter((f) => f.file.startsWith('src/tools/') && f.file !== 'src/tools/schema.ts')
      .filter((f) => texts.some((t) => f.code.includes(t)))
      .map((f) => f.file);
    expect(restated).toEqual([]);
  });
});

describe('structural: every worker kind is served by exactly one tool, and every tool kind has a handler', () => {
  it('the kinds declared by tool descriptors are unique and equal the registry', () => {
    const declared = SPINE_TOOLS.flatMap((t) => {
      const kind = (t as { workerKind?: string }).workerKind;
      return kind ? [kind] : [];
    });
    expect(registryParityViolations(declared, registeredKinds())).toEqual([]);
  });

  it('the parity rule fails on a duplicate kind, a missing handler and an orphan handler', () => {
    expect(registryParityViolations(['a', 'a'], ['a'])).toEqual(['two tools declare workerKind a']);
    expect(registryParityViolations(['a', 'b'], ['a'])).toEqual(['no handler for declared workerKind b']);
    expect(registryParityViolations(['a'], ['a', 'c'])).toEqual(['no tool declares handler kind c']);
  });
});

describe('structural: request-path modules throw named errors only', () => {
  const files = srcFiles();

  it('the scan is not vacuous: every handler group and listed module exists', () => {
    const paths = files.map((f) => f.file);
    const handlers = ['navigation', 'symbols', 'hierarchy', 'diagnostics', 'structure', 'edits', 'queries'];
    for (const must of [...handlers.map((n) => `src/worker/handlers/${n}.ts`), ...NAMED_ERROR_MODULES]) {
      expect(paths, must).toContain(must);
    }
  });

  it.each(['src/worker/handlers/edits.ts', ...NAMED_ERROR_MODULES])('a bare throw in %s is reported', (file) => {
    expect(bareThrowViolations([{ file, code: "throw new Error('x');" }])).toEqual([file]);
  });

  it('no request-path module throws or rejects with a bare Error', () => {
    expect(bareThrowViolations(files)).toEqual([]);
  });
});


async function withCleanupClient(readOnly: boolean, run: (client: Client, runtime: Runtime, dir: string) => Promise<void>): Promise<void> {
  const saved = process.env.TS_MCP_READONLY;
  if (readOnly) process.env.TS_MCP_READONLY = '1'; else delete process.env.TS_MCP_READONLY;
  const dir = mkdtempSync(join(resolve('test/fixtures'), '.tmp-cleanup-sdk-'));
  cpSync(resolve('test/fixtures/oop'), dir, { recursive: true });
  writeFileSync(join(dir, 'src/z.ts'), 'export const zed = 1; export const alpha = 2; export const unused = 3;\n');
  writeFileSync(join(dir, 'src/a.ts'), 'export const beta = 4;\n');
  writeFileSync(join(dir, 'src/imports.ts'), 'import { unused, zed, alpha } from "./z";\nimport { beta } from "./a";\nexport const answer  = zed + alpha + beta;\n');
  const runtime = new Runtime(createApplyIo); const server = createServer(runtime); const client = new Client({ name: 'import-cleanup-sdk', version: '0.0.0' });
  try {
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair(); await server.connect(serverSide); await client.connect(clientSide); await run(client, runtime, dir);
  } finally {
    await client.close(); await server.close(); runtime.dispose(); rmSync(dir, { recursive: true, force: true });
    if (saved === undefined) delete process.env.TS_MCP_READONLY; else process.env.TS_MCP_READONLY = saved;
  }
}

describe('structural: code fix and import cleanup SDK contract', () => {
  it('advertises file-only bounded previews and required operation-specific applies', async () => {
    const tools = await listedTools(); expect(tools).toHaveLength(57);
    for (const name of ['organize_imports', 'remove_unused_imports']) {
      const preview = tools.find(t => t.name === name + '_preview')!; const apply = tools.find(t => t.name === name + '_apply')!;
      expect(Object.keys(preview.inputSchema.properties!).sort()).toEqual(['cap', 'diffLimit', 'file', 'workspaceId']); expect(preview.inputSchema.required).toEqual(['file']);
      expect(preview.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
      expect(Object.keys(apply.inputSchema.properties!).sort()).toEqual(['editId', 'workspaceId']); expect(apply.inputSchema.required).toEqual(['workspaceId', 'editId']);
      expect(apply.inputSchema.properties?.editId).toHaveProperty('description', 'From ' + name + '_preview.');
      expect(apply.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    }
  });

  it.each(['organize_imports', 'remove_unused_imports'])('%s rejects untrusted selectors before dispatch and exercises bounded preview/matching apply', async name => {
    await withCleanupClient(false, async (client, rt, dir) => {
      const loaded = await rt.load(join(dir, 'tsconfig.json'));
      const request = vi.spyOn(rt.supervisor, 'request');
      const file = join(dir, 'src/imports.ts'); const original = readFileSync(file);
      try {
        for (const selector of ['mode', 'kind', 'operation', 'extra']) {
          const result = await client.callTool({ name: name + '_preview', arguments: { workspaceId: loaded.workspaceId, file, [selector]: 'All' } });
          expect(result.isError).toBe(true); expect(JSON.stringify(result)).toContain('unknown argument');
        }
        for (const invalid of [{ cap: 501 }, { cap: 0 }, { diffLimit: 100001 }, { diffLimit: -1 }]) {
          const result = await client.callTool({ name: name + '_preview', arguments: { file, ...invalid } }); expect(result.isError).toBe(true);
        }
        expect(request).not.toHaveBeenCalled();
        const response = await client.callTool({ name: name + '_preview', arguments: { workspaceId: loaded.workspaceId, file, cap: 1, diffLimit: 0 } });
        expect(response.isError).not.toBe(true);
        const summary = JSON.parse((response.content as { text: string }[])[0]!.text) as { editId: string; files: { fileName: string }[]; diff: string; diffTruncated: boolean; totalFiles: number };
        expect(Object.keys(summary).sort()).toEqual(['diagnosticsBeforeCount', 'diff', 'diffChars', 'diffTruncated', 'editId', 'files', 'totalFiles', 'totalLocations', 'truncated', 'workspaceId']);
        expect(summary).toMatchObject({ totalFiles: 1, files: [{ fileName: 'src/imports.ts', changes: expect.any(Number) }], diff: '', diffTruncated: true });
        expect(readFileSync(file)).toEqual(original);
        const badApply = await client.callTool({ name: name + '_apply', arguments: { editId: summary.editId } }); expect(badApply.isError).toBe(true);
        const other = name === 'organize_imports' ? 'remove_unused_imports' : 'organize_imports';
        const wrong = await client.callTool({ name: other + '_apply', arguments: { workspaceId: loaded.workspaceId, editId: summary.editId } }); expect(wrong.isError).toBe(true); expect(JSON.stringify(wrong)).toContain(name + '_apply');
        const applied = await client.callTool({ name: name + '_apply', arguments: { workspaceId: loaded.workspaceId, editId: summary.editId } }); expect(applied.isError).not.toBe(true);
        expect(readFileSync(file, 'utf8')).not.toContain('unused');
        await rt.revertLast({ workspaceId: loaded.workspaceId }); expect(readFileSync(file)).toEqual(original);
      } finally { request.mockRestore(); }
    });
  }, 60_000);

  it.each(['code_fix', 'fix_all'])('%s rejects caller edits and applies a discovered fix only with explicit workspace authority', async operation => {
    await withCleanupClient(false, async (client, runtime, dir) => {
      const file = join(dir, 'src/typo.ts');
      const original = 'export const greeting = 1;\nexport const y = greetin;\n' + (operation === 'fix_all' ? 'export const z = greting;\n' : '');
      writeFileSync(file, original);
      const { workspaceId } = await runtime.load(join(dir, 'tsconfig.json'));
      const name = operation + '_preview';
      const location = { file, line: 2, character: 18, code: 2552 };
      const request = vi.spyOn(runtime.supervisor, 'request');
      try {
        const selectors = operation === 'fix_all' ? { actionId: 'id', fixName: 'name' } : {};
        if (operation === 'fix_all') {
          for (const missing of [{}, { actionId: 'id' }, { fixName: 'name' }]) {
            expect((await client.callTool({ name, arguments: { ...location, ...missing } })).isError).toBe(true);
          }
        }
        for (const invalid of [{ character: 0 }, { changes: [] }, { fixId: 'all' }, { kind: 'renamePreview' }]) {
          expect((await client.callTool({ name, arguments: { ...location, ...selectors, ...invalid } })).isError).toBe(true);
        }
        for (const invalid of [{ fixName: 'import' }, { moduleSpecifier: './a' }, { changes: [] }]) {
          expect((await client.callTool({ name: 'add_import_preview', arguments: { ...location, ...invalid } })).isError).toBe(true);
        }
        expect(request).not.toHaveBeenCalled();
        const discovery = await client.callTool({ name: 'code_fix_preview', arguments: location });
        const { fixes } = JSON.parse((discovery.content as { text: string }[])[0]!.text);
        const { actionId, fixName } = fixes[0];
        const summary = await client.callTool({ name, arguments: { ...location, actionId, fixName, diffLimit: 0 } });
        const selected = JSON.parse((summary.content as { text: string }[])[0]!.text);
        expect(selected).toMatchObject({ workspaceId, diff: '', diffTruncated: true, files: [{ fileName: 'src/typo.ts', changes: operation === 'fix_all' ? 2 : 1 }] });
        const apply = { name: operation + '_apply', arguments: { editId: selected.editId } };
        expect((await client.callTool(apply)).isError).toBe(true);
        expect((await client.callTool({ ...apply, arguments: { ...apply.arguments, workspaceId } })).isError).not.toBe(true);
        expect(readFileSync(file, 'utf8')).toBe(original.replace('greetin;', 'greeting;').replace('greting;', 'greeting;'));
        await runtime.revertLast({ workspaceId });
        expect(readFileSync(file, 'utf8')).toBe(original);
      } finally { request.mockRestore(); }
    });
  }, 60_000);

  it('rejects malformed refactor addresses, caller edits and missing writer authority before dispatch', async () => {
    await withCleanupClient(false, async (client, runtime, dir) => {
      const { workspaceId } = await runtime.load(join(dir, 'tsconfig.json'));
      const dispatch = vi.spyOn(runtime.supervisor, 'request');
      try {
        const point = { line: 1, character: 1 };
        const range = { start: point, end: { line: 1, character: 2 } };
        for (const operation of ['refactor', 'extract_method', 'extract_variable']) {
          const name = operation + '_preview';
          for (const invalid of [{ range: { start: point } }, { range: { ...range, end: { ...point, character: 0 } } },
            { changes: [] }, { kind: 'renamePreview' }, { actionId: '' }]) {
            expect((await client.callTool({ name, arguments: { workspaceId, file: 'src/a.ts', range, ...invalid } })).isError).toBe(true);
          }
          expect((await client.callTool({ name: operation + '_apply', arguments: { editId: 'x' } })).isError).toBe(true);
        }
        expect(dispatch).not.toHaveBeenCalled();
      } finally { dispatch.mockRestore(); }
    });
  });

  it.each(['format_document', 'format_range'])('%s formatting validates preferences and applies a bounded preview', async operation => {
    await withCleanupClient(false, async (client, rt, dir) => {
      const file = join(dir, 'src/format.ts');
      const original = 'export function f() {\nreturn 1;\n}\n';
      writeFileSync(file, original);
      const { workspaceId } = await rt.load(join(dir, 'tsconfig.json'));
      const range = { start: { line: 2, character: 1 }, end: { line: 3, character: 1 } };
      const address = operation === 'format_range' ? { file, range } : { file };
      const name = operation + '_preview';
      const dispatch = vi.spyOn(rt.supervisor, 'request');
      try {
        for (const invalid of [{ tabSize: 0 }, { indentSize: 17 }, { tabSize: 1.5 }, { newLineCharacter: '\r' },
          { convertTabsToSpaces: 'false' }, { changes: [] }, { range: operation === 'format_range' ? undefined : range }]) {
          expect((await client.callTool({ name, arguments: { ...address, ...invalid } })).isError).toBe(true);
        }
        expect(dispatch).not.toHaveBeenCalled();
        const response = await client.callTool({ name, arguments: { ...address, indentSize: 2, cap: 1, diffLimit: 0 } });
        expect(response.isError).not.toBe(true);
        const summary = JSON.parse((response.content as { text: string }[])[0]!.text);
        expect(summary).toMatchObject({ workspaceId, diff: '', diffTruncated: true, files: [{ fileName: 'src/format.ts', changes: 1 }] });
        expect(readFileSync(file, 'utf8')).toBe(original);
        const apply = { name: operation + '_apply', arguments: { editId: summary.editId } };
        expect((await client.callTool(apply)).isError).toBe(true);
        expect((await client.callTool({ ...apply, arguments: { ...apply.arguments, workspaceId } })).isError).not.toBe(true);
        expect(readFileSync(file, 'utf8')).toBe(original.replace('return', '  return'));
        await rt.revertLast({ workspaceId });
        expect(readFileSync(file, 'utf8')).toBe(original);
      } finally { dispatch.mockRestore(); }
    });
  }, 60_000);

  it('startup read-only hides paired applies while keeping previews', async () => {
    await withCleanupClient(true, async client => {
      const names = (await client.listTools()).tools.map(tool => tool.name);
      for (const operation of ['refactor', 'extract_method', 'extract_variable', 'format_document', 'format_range', 'code_fix', 'fix_all', 'add_import', 'organize_imports', 'remove_unused_imports']) { expect(names).toContain(operation + '_preview'); expect(names).not.toContain(operation + '_apply'); }
      expect(names).not.toContain('apply_with_verify');
    });
  });
});
