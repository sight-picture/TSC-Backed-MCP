import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { handle, initState, type WorkerState } from '../src/worker/handlers.js';
import {
  DEFAULT_MAX_MATERIALIZED,
  MAX_MATERIALIZED_ENV,
  parseMaxMaterialized,
  projectsOf,
} from '../src/worker/context.js';
import { normalizePath, pathKey } from '../src/core/paths.js';
import type { ProjectHost } from '../src/compiler/project.js';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { InvalidArgumentError } from '../src/core/request-errors.js';
import { at } from './helpers/at.js';
import { gate } from './helpers/gate.js';

function inProcessRuntime() {
  const runtime = new Runtime(createApplyIo);
  const supervisor = runtime.supervisor;
  const has = vi.spyOn(supervisor, 'has').mockReturnValue(false);
  vi.spyOn(supervisor, 'spawn').mockImplementation(async id => {
    state = makeState('1', id);
    has.mockReturnValue(true);
    return { version: state.version };
  });
  return runtime;
}

// Three leaf projects (a, b, c) under one solution root, each with one file carrying one TS2322, so
// a diagnostics request touches exactly the owning project's LanguageService.
const NAMES = ['a', 'b', 'c'] as const;
type Name = (typeof NAMES)[number];

let root: string;
let state: WorkerState;

const file = (n: Name) => normalizePath(join(root, n, `${n}.ts`));
const project = (n: Name): ProjectHost =>
  projectsOf(state).find((p) => pathKey(p.node.path) === pathKey(join(root, `tsconfig.${n}.json`)))!;
const materialized = () => NAMES.filter((n) => project(n).materialized);
type Diags = { diagnostics: { file: string; code: number }[] };
const touch = async (n: Name) => (await handle(state, { kind: 'diagnostics', fileNames: [file(n)] })) as Diags;

function makeState(cap: string | undefined, workspaceId = 'ws-lru'): WorkerState {
  if (cap === undefined) delete process.env[MAX_MATERIALIZED_ENV];
  else process.env[MAX_MATERIALIZED_ENV] = cap;
  return initState(join(root, 'tsconfig.json'), workspaceId);
}

beforeEach(() => {
  // under test/fixtures so the workspace resolves the fixtures' own TypeScript
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-lru-'));
  writeFileSync(
    join(root, 'tsconfig.json'),
    JSON.stringify({ files: [], references: NAMES.map((n) => ({ path: `./tsconfig.${n}.json` })) }),
  );
  for (const n of NAMES) {
    mkdirSync(join(root, n));
    writeFileSync(
      join(root, `tsconfig.${n}.json`),
      JSON.stringify({ compilerOptions: { strict: true, target: 'ES2022', noEmit: true }, include: [n] }),
    );
    writeFileSync(file(n), `export function ${n}Fn(): number {\n  return 1;\n}\nexport const ${n}Bad: number = 'x';\n`);
  }
});

afterEach(() => {
  delete process.env[MAX_MATERIALIZED_ENV];
  rmSync(root, { recursive: true, force: true });
});

function backdateInputs() {
  for (const n of NAMES) {
    utimesSync(join(root, n), 1000, 1000);
    utimesSync(join(root, `tsconfig.${n}.json`), 1000, 1000);
  }
}

describe('LRU eviction of materialized LanguageServices', () => {
  it.each([undefined, '3'])('cap=%s avoids cold source replay when every service fits', cap => {
    backdateInputs();
    const count = (direct: boolean) => {
      state = makeState(cap);
      const { ts } = state;
      let reads = 0;
      state.ts = { ...ts, sys: { ...ts.sys, readFile(name, encoding) {
        if (pathKey(name) === pathKey(file('a'))) reads++;
        return ts.sys.readFile(name, encoding);
      } } };
      const host = project('a');
      const program = direct ? host.getLanguageService().getProgram() : host.getProgram();
      expect(program?.getSourceFile(file('a'))).toBeDefined();
      host.evict();
      return reads;
    };
    const control = count(true);
    expect(control).toBeGreaterThan(0);
    expect(count(false)).toBe(control);
  });

  it.each(['1', '2'])('cap=%s repeats fan-out without rebuilding unrelated evicted projects', async cap => {
    backdateInputs();
    state = makeState(cap);
    const ts = state.ts;
    const created: string[] = [];
    state.ts = { ...ts, createLanguageService(host, registry) {
      created.push(...(host as { getScriptFileNames(): string[] }).getScriptFileNames());
      return ts.createLanguageService(host, registry);
    } };
    const request = { kind: 'findReferences', ...at(file('a'), 'aFn') };
    const first = await handle(state, request);
    expect(first).toMatchObject({ projects: [project('a').node.path], total: 1 });
    expect(created.sort()).toEqual(NAMES.map(file).sort());
    await handle(state, { kind: 'renamePreview', ...at(file('b'), 'bFn'), newName: 'next', previewSequence: 1 });
    if (cap === '2') await touch('c');
    expect(project('a').materialized).toBe(false);
    expect(project('b').materialized).toBe(true);
    for (let i = 0; i < 2; i++) {
      created.length = 0;
      const ownerLive = project('a').materialized;
      expect(await handle(state, request)).toEqual(first);
      expect(created).toEqual(ownerLive ? [] : [file('a')]);
      expect(project('b').materialized).toBe(true);
    }
  });

  it('cap=2 over 3 projects evicts the least recently used one, and the next touch rebuilds a working LanguageService', async () => {
    state = makeState('2');
    await touch('a');
    await touch('b');
    const oldLs = project('a').getLanguageService();
    await touch('b'); // `a` stays the oldest: getLanguageService above stamped it, then b was re-used
    const dispose = vi.spyOn(oldLs, 'dispose');
    expect(materialized()).toEqual(['a', 'b']);

    await touch('c');
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(materialized()).toEqual(['b', 'c']);

    const again = await touch('a');
    expect(project('a').getLanguageService()).not.toBe(oldLs);
    expect(again.diagnostics.map((d) => [d.file, d.code])).toEqual([[file('a'), 2322]]);
    expect(materialized()).toEqual(['a', 'c']); // b became the oldest
  });

  it('a project pinned by an outstanding rename_preview editId is kept; the next-oldest is evicted instead', async () => {
    state = makeState('2');
    const preview = (await handle(state, { kind: 'renamePreview', ...at(file('a'), 'aFn'), newName: 'renamed', previewSequence: 1 })) as {
      editId: string;
    };
    expect(state.pins.get(preview.editId)).toEqual({ previewSequence: 1, projectKeys: new Set([pathKey(project('a').node.path)]) });
    await touch('b');
    await touch('c'); // a is the oldest but pinned: b goes
    expect(materialized()).toEqual(['a', 'c']);

    // `reload` keeps pins (staged previews live host-side)
    await handle(state, { kind: 'reload' });
    expect(state.pins.has(preview.editId)).toBe(true);
    await touch('a');
    await touch('b');
    await touch('c');
    expect(materialized()).toEqual(['a', 'c']);

    // the host dropped the editId: a is no longer protected
    const release = { kind: 'retainEdits', editIds: [], issuedThrough: 1, pendingSequences: [], syncSequence: 1 };
    expect(await handle(state, release)).toEqual({ pinned: 0 });
    await touch('b');
    expect(materialized()).toEqual(['b', 'c']);
    // idempotent
    expect(await handle(state, release)).toEqual({ pinned: 0 });
  });

  it('retainEdits keeps only the named editIds and rejects a non-array', async () => {
    state = makeState('2');
    const one = (await handle(state, { kind: 'renamePreview', ...at(file('a'), 'aFn'), newName: 'x1', previewSequence: 1 })) as { editId: string };
    const two = (await handle(state, { kind: 'renamePreview', ...at(file('b'), 'bFn'), newName: 'x2', previewSequence: 2 })) as { editId: string };
    expect(await handle(state, {
      kind: 'retainEdits', editIds: [two.editId], issuedThrough: 2, pendingSequences: [], syncSequence: 1,
    })).toEqual({ pinned: 1 });
    expect([...state.pins.keys()]).toEqual([two.editId]);
    expect(state.pins.has(one.editId)).toBe(false);
    await expect(handle(state, { kind: 'retainEdits' })).rejects.toThrowError(/editIds: string\[\]/);
  });

  it('rejects a missing or invalid preview sequence before building or pinning', async () => {
    state = makeState('1');
    for (const previewSequence of [undefined, 0, -1, 1.5, '1', Number.MAX_SAFE_INTEGER + 1]) {
      await expect(handle(state, {
        kind: 'renamePreview', ...at(file('a'), 'aFn'), newName: 'renamed', previewSequence,
      })).rejects.toThrowError(InvalidArgumentError);
      expect(state.pins.size).toBe(0);
    }
  });

  it('rejects malformed snapshots before pruning or advancing the ordering watermark', async () => {
    state = makeState('1');
    const preview = await handle(state, {
      kind: 'renamePreview', ...at(file('a'), 'aFn'), newName: 'renamed', previewSequence: 1,
    }) as { editId: string };
    const snapshot = { kind: 'retainEdits', editIds: [], pendingSequences: [], issuedThrough: 1, syncSequence: 2 };
    for (const bad of [
      { editIds: [1] }, { editIds: new Array(1) },
      { pendingSequences: null }, { pendingSequences: new Array(1) },
      { pendingSequences: [0] }, { pendingSequences: [2] }, { pendingSequences: ['1'] },
      { issuedThrough: -1 }, { issuedThrough: 1.5 },
      { syncSequence: 0 }, { syncSequence: Number.MAX_SAFE_INTEGER + 1 },
    ]) {
      await expect(handle(state, { ...snapshot, ...bad })).rejects.toThrowError(InvalidArgumentError);
      expect(state.pins.has(preview.editId)).toBe(true);
    }
    expect(await handle(state, { ...snapshot, syncSequence: 1 })).toEqual({ pinned: 0 });
  });

  it('ignores older and duplicate snapshots even after reload', async () => {
    state = makeState('1');
    const preview = await handle(state, {
      kind: 'renamePreview', ...at(file('a'), 'aFn'), newName: 'renamed', previewSequence: 1,
    }) as { editId: string };
    const snapshot = { kind: 'retainEdits', editIds: [preview.editId], pendingSequences: [], issuedThrough: 1, syncSequence: 2 };
    await handle(state, snapshot);
    await handle(state, { kind: 'reload' });
    for (const syncSequence of [2, 1]) {
      expect(await handle(state, { ...snapshot, syncSequence, editIds: [] })).toEqual({ pinned: 1 });
    }
    expect(await handle(state, { ...snapshot, syncSequence: 3, editIds: [] })).toEqual({ pinned: 0 });
  });

  it.each(['before staging', 'after staging', 'before admission'] as const)(
    'keeps B pinned under cap pressure when A snapshots %s of B', async order => {
      const stateDir = mkdtempSync(join(tmpdir(), 'tsc-mcp-undo-lru-'));
      onTestFinished(() => {
        vi.unstubAllEnvs();
        rmSync(stateDir, { recursive: true, force: true });
      });
      vi.stubEnv('TS_MCP_STATE_DIR', stateDir);
      const runtime = inProcessRuntime();
      const dispatch = (req: Record<string, unknown>) => handle(state, { ...req, kind: String(req.kind) });
      const aReady = gate();
      const sendA = gate();
      const sendB = gate();
      const bPinned = gate();
      const returnB = gate();
      const counts: number[] = [];
      let firstSync = true;
      vi.spyOn(runtime.supervisor, 'request').mockImplementation(async (_, req) => {
        if (req.kind === 'renamePreview' && req.newName === 'renamedB') {
          await sendB.wait;
          const preview = await dispatch(req);
          bPinned.open();
          await returnB.wait;
          return preview;
        }
        if (req.kind !== 'retainEdits') return dispatch(req);
        // B is held before dispatch, so the first snapshot belongs to A.
        if (firstSync) {
          firstSync = false;
          aReady.open();
          await sendA.wait;
        }
        const result = (await dispatch(req)) as { pinned: number };
        counts.push(result.pinned);
        return result;
      });
      const { workspaceId } = await runtime.load(join(root, 'tsconfig.json'));
      const a = runtime.renamePreview({ workspaceId, ...at(file('a'), 'aFn'), newName: 'renamedA' });
      const startB = () => runtime.renamePreview({ workspaceId, ...at(file('b'), 'bFn'), newName: 'renamedB' });
      let b = order === 'before admission' ? undefined : startB();
      try {
        await aReady.reached(a);
        b ??= startB();
        sendB.open();
        await bPinned.reached(b);
        const ids = [...state.pins.keys()];
        expect(ids).toHaveLength(2);
        if (order === 'after staging') {
          returnB.open();
          await b;
        }
        sendA.open();
        const first = await a;
        await touch('c');
        expect(counts).toEqual(order === 'after staging' ? [2, 2] : [2]);
        expect([...state.pins.keys()]).toEqual(ids);
        expect(materialized()).toEqual(['a', 'b']);
        returnB.open();
        const second = await b;
        expect(counts).toEqual([2, 2]);
        expect([...state.pins.keys()]).toEqual([first.editId, second.editId]);
        await touch('c');
        expect(materialized()).toEqual(['a', 'b']);
        await runtime.renameApply({ workspaceId, editId: first.editId });
        expect([...state.pins.keys()]).toEqual([second.editId]);
        await touch('c');
        expect(materialized()).toEqual(['b']);
        await runtime.renameApply({ workspaceId, editId: second.editId });
        expect(state.pins.size).toBe(0);
        await touch('c');
        expect(materialized()).toEqual(['c']);
      } finally {
        sendA.open();
        sendB.open();
        returnB.open();
        await Promise.allSettled([a, b]);
        runtime.dispose();
      }
    },
  );

  it('never evicts while another request is paused mid-flight', async () => {
    state = makeState('1');
    await touch('c'); // {c}
    // diagnostics over three files yields between files. After `a` it is paused holding {c, a},
    // over the cap: the ping finishing meanwhile must not evict anything under the paused pass.
    const pass = handle(state, { kind: 'diagnostics', fileNames: NAMES.map(file) }) as Promise<Diags>;
    await handle(state, { kind: 'ping' });
    expect(materialized()).toEqual(['a', 'c']);
    const r = await pass;
    expect(r.diagnostics.map((d) => d.file).sort()).toEqual(NAMES.map(file).sort());
    expect(materialized()).toEqual(['c']); // the pass's own boundary enforced the cap afterwards
  });

  it('under the cap nothing is evicted', async () => {
    state = makeState(undefined);
    expect(state.maxMaterialized).toBe(DEFAULT_MAX_MATERIALIZED);
    for (const n of NAMES) await touch(n);
    expect(materialized()).toEqual(['a', 'b', 'c']);
  });
});

describe(`${MAX_MATERIALIZED_ENV} parsing`, () => {
  it('unset or empty means the default; a positive integer is taken as is', () => {
    expect(parseMaxMaterialized(undefined)).toBe(DEFAULT_MAX_MATERIALIZED);
    expect(parseMaxMaterialized('')).toBe(DEFAULT_MAX_MATERIALIZED);
    expect(parseMaxMaterialized('1')).toBe(1);
    expect(parseMaxMaterialized('64')).toBe(64);
  });

  it.each(['0', '-1', 'abc', '1.5', ' 3', '03', '1e3', '99999999999999999999'])('refuses %j and fails worker init', (raw) => {
    expect(() => parseMaxMaterialized(raw)).toThrowError(new RegExp(`${MAX_MATERIALIZED_ENV} must be a positive integer`));
    expect(() => makeState(raw)).toThrowError(/must be a positive integer/);
  });
});
