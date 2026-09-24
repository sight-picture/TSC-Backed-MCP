import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { SPINE_TOOLS } from '../../src/tools/catalog.js';
import { registeredKinds } from '../../src/worker/handlers.js';
import { srcFiles, stripComments, throwsBareError } from './scan.js';

// Agent-cost guards for the read surface (S1 design, "tools/list budget" and "Structural guards").

const DESCRIPTION_LIMIT = 400;
// Fixed at the size measured at the END of S1 (Step 5). Every tool schema is paid for in every
// agent session; this only ever goes DOWN without operator sign-off.
const TOOLS_LIST_BYTES_CEILING = 23800;

function toolsListBytes(): number {
  const listed = SPINE_TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: z.toJSONSchema(z.object(t.inputSchema)),
    annotations: { readOnlyHint: t.readOnly, destructiveHint: !t.readOnly },
  }));
  return Buffer.byteLength(JSON.stringify(listed), 'utf8');
}

describe('scanner sanity: throwsBareError sees real violations', () => {
  it('flags `throw new Error(...)` however it is spaced', () => {
    expect(throwsBareError("throw new Error('x');")).toBe(true);
    expect(throwsBareError('throw   new  Error (`x`)')).toBe(true);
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

  it('the serialized tools/list stays under the end-of-S1 ceiling', () => {
    expect(toolsListBytes()).toBeLessThanOrEqual(TOOLS_LIST_BYTES_CEILING);
  });
});

describe('structural: every worker kind is served by exactly one tool, and every tool kind has a handler', () => {
  it('the kinds declared by tool descriptors are unique and equal the registry', () => {
    const declared = SPINE_TOOLS.flatMap((t) => {
      const kind = (t as { workerKind?: string }).workerKind;
      return kind ? [kind] : [];
    });
    expect(new Set(declared).size, 'two tools declare the same workerKind').toBe(declared.length);
    expect([...declared].sort()).toEqual(registeredKinds());
  });
});

describe('structural: worker handlers throw named errors only', () => {
  const handlers = srcFiles().filter((f) => f.file.replace(/\\/g, '/').startsWith('src/worker/handlers/'));

  it('the scan is not vacuous: it covers every handler group', () => {
    const names = handlers.map((f) => f.file.replace(/\\/g, '/').split('/').pop());
    for (const must of ['navigation.ts', 'symbols.ts', 'hierarchy.ts', 'diagnostics.ts', 'structure.ts', 'edits.ts', 'queries.ts']) {
      expect(names, must).toContain(must);
    }
  });

  it('no handler module contains `throw new Error(`', () => {
    expect(handlers.filter((f) => throwsBareError(f.code)).map((f) => f.file)).toEqual([]);
  });
});
