import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { listTools } from '../src/host/server.js';
import { SPINE_TOOLS } from '../src/tools/catalog.js';

afterEach(() => {
  delete process.env.TS_MCP_READONLY;
});

const WRITERS = ['apply_with_verify', 'rename_apply', 'revert_apply_by_sequence', 'revert_last_apply'];

describe('tool registration', () => {
  it('registers exactly the spine surface', () => {
    expect(listTools().map((t) => t.name).sort()).toEqual(
      [
        'apply_with_verify',
        'document_symbols',
        'find_references',
        'goto_definition',
        'rename_apply',
        'rename_preview',
        'revert_apply_by_sequence',
        'revert_last_apply',
        'server_info',
        'workspace_close',
        'workspace_list',
        'workspace_load',
        'workspace_status',
      ].sort(),
    );
  });

  it('tool names are unique', () => {
    const names = SPINE_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('annotates every tool explicitly and describes it', () => {
    for (const t of listTools()) {
      expect(typeof t.readOnly, t.name).toBe('boolean');
      expect(t.description.length, t.name).toBeGreaterThan(10);
      // the input schema must be a valid zod raw shape
      expect(() => z.object(t.inputSchema), t.name).not.toThrow();
    }
  });

  it('exactly the apply/revert tools are writers', () => {
    expect(
      SPINE_TOOLS.filter((t) => !t.readOnly)
        .map((t) => t.name)
        .sort(),
    ).toEqual(WRITERS);
  });

  it('every mutating tool requires an explicit workspaceId (mutating tools never guess the workspace)', () => {
    for (const t of SPINE_TOOLS.filter((x) => !x.readOnly)) {
      const shape = z.object(t.inputSchema);
      expect(shape.safeParse({ editId: 'x', sequence: 1 }).success, t.name).toBe(false);
      expect(shape.safeParse({ workspaceId: 'ws_1', editId: 'x', sequence: 1 }).success, t.name).toBe(true);
    }
  });

  it('drops non-read-only tools from the list when TS_MCP_READONLY=1', () => {
    process.env.TS_MCP_READONLY = '1';
    const names = listTools().map((t) => t.name);
    expect(listTools().some((t) => t.readOnly === false)).toBe(false);
    for (const w of WRITERS) expect(names).not.toContain(w);
    // ...but the read surface is intact
    expect(names).toContain('rename_preview');
    expect(names).toContain('find_references');
  });

  it('listTools() reads TS_MCP_READONLY on every call, not at import time (createServer registers once, at startup)', () => {
    const before = listTools().length;
    process.env.TS_MCP_READONLY = '1';
    expect(listTools().length).toBeLessThan(before);
    delete process.env.TS_MCP_READONLY;
    expect(listTools().length).toBe(before);
  });

  it.each(['true', 'TRUE', 'yes', 'on', 'garbage'])(
    'treats TS_MCP_READONLY=%s as read-only (fail closed on unrecognized truthy spellings)',
    (value) => {
      process.env.TS_MCP_READONLY = value;
      const names = listTools().map((t) => t.name);
      for (const w of WRITERS) expect(names).not.toContain(w);
      expect(names).toContain('rename_preview');
    },
  );

  it.each(['0', 'false', 'FALSE', 'no', 'off'])(
    'treats TS_MCP_READONLY=%s as NOT read-only (explicit falsy spellings opt out)',
    (value) => {
      process.env.TS_MCP_READONLY = value;
      const names = listTools().map((t) => t.name);
      for (const w of WRITERS) expect(names).toContain(w);
    },
  );

  it('treats TS_MCP_READONLY unset as NOT read-only', () => {
    delete process.env.TS_MCP_READONLY;
    const names = listTools().map((t) => t.name);
    for (const w of WRITERS) expect(names).toContain(w);
  });
});
