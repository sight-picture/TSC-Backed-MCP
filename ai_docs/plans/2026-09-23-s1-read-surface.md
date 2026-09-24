# S1 Agent-First Read Surface Implementation Plan
<!-- purpose: Implementation plan for catalog slice S1 — 11 new read tools, migration of 4 shipped position tools, and two prerequisite backlog rows. -->
<!-- scope: in-repo -->
<!-- artifact: plan -->
<!-- status: active -->

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship 11 new agent-first read tools (navigation, diagnostics, syntax tree), migrate the 4 shipped position tools to the one `file`+`line`+`text` input and grouped-result output, and land the two prerequisite backlog rows first.

**Architecture:** Worker request handlers move from one `switch` into per-group registry modules over a shared `worker/context.ts`. Pure `core/position.ts` (line index + comment/string-aware token resolution) and `core/results.ts` (dedup/group/relativize) carry the red-first logic. The worker still speaks offsets internally (its raw tests stay valid) and additionally accepts `line`+`text`; the tool layer (`tools/shape.ts`) turns raw worker results into the grouped agent-facing envelope.

**Tech Stack:** TypeScript 7 native `tsc` (build) analysing each workspace's own TypeScript 5.6–6.x, ESM/NodeNext, `@modelcontextprotocol/sdk`, `zod`, `vitest`.

**Spec:** `ai_docs/design/2026-09-23-s1-read-surface-design.md` (parent: `ai_docs/design/2026-09-21-tsc-mcp-design.md`). Executors read both.

## Global Constraints

- Node ESM with `module: NodeNext`: relative imports end in `.js`; type-only imports use `import type`. `strict` + `noUncheckedIndexedAccess` are on, **for `test/` too** (`npm run typecheck` compiles tests): index into arrays with `!` or a guard.
- Supported analysed TypeScript range `>=5.6.0 <7.0.0`; tested matrix **5.6.3, 5.9.3, 6.0.3**. The repo root's own `typescript` is 7.x (build only) — fixtures resolve TS 5.9.3 from `test/fixtures/node_modules`.
- `compiler/` and `worker/` never `import ... from 'typescript'`; the compiler arrives as the dynamically loaded `state.ts`/`ts` instance. No numeric `SyntaxKind` literal anywhere in `src/` (guard scans for it): use named kinds only.
- Only `FileWriter` writes to a workspace tree. Every task in this plan is read-only except where it says otherwise.
- One descriptor per tool, `name` and `readOnly` adjacent and literal (the structural guard scans for that pair). Every read tool has `workerKind`.
- After Task 2, **no bare `throw new Error(...)` under `src/worker/handlers/`** — throw a named error class from `core/request-errors.ts` mapped in `core/error-codes.ts`.
- Position input for agent-facing tools: `file` + `line` (1-based) + `text` (whole-token, comments/strings excluded) + optional `occurrence` (default 1). Lines break only on `\n` / `\r\n`. `character` is 1-based UTF-16 code units, BOM excluded.
- Result envelope: `{results, total, omitted, truncated, projects?, failed?, external?}`; default `cap` 100; hits `{line, text, src, occ?, w?}` grouped by workspace-relative `/`-separated path; `src` ≤160 chars trimmed.
- Tool descriptions ≤400 chars (enforced from Task 20).
- Fixtures that need `typescript` must live under `test/fixtures/` (or a matrix tree); per-test scratch copies are `mkdtempSync(join(resolve('test/fixtures'), '.tmp-…'))` (gitignored).
- Inline `node -e` / heredocs are blocked by a hook in this repo: write `.mjs` files, or use the Write tool.
- Backlog rows change only through `node ~/.claude/scripts/backlog.mjs …` (never hand-edit `ai_docs/backlog.md`). Follow-ons become backlog rows, not task chips.
- Validation gates (from `AGENTS.md` §Validation runtime): `npm run typecheck` (~4 s), `npx vitest run` (~20 s; builds `dist/` first). Run `npx vitest run <file>` for a single file.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/core/request-errors.ts` (new) | Named request/argument errors: `InvalidArgumentError`, `UnknownRequestKindError`, `SourceUnreadableError`, `InvalidTsconfigError`, `SymbolNotOnLineError`, `LineOutOfRangeError`, `NotCallableError` |
| `src/core/error-codes.ts` | Adds the new `WorkerErrorCode`s and name→code entries |
| `src/core/position.ts` (new, pure) | `LineIndex`, `codeIdentifiers`, `resolveToken` |
| `src/core/results.ts` (new, pure) | Raw-hit types, `dedupHits`, `groupHits`, `relativeTo`, `mergeCallDirections`, `dedupSymbols`, `envelope` |
| `src/worker/context.ts` (new) | `WorkerState`, `Handler`, `projectsOf`, `refreshProjects`, `resolveIn`, `ownerOf`, `checkedPosition`, `locate`, `diagnosticsByOwner` |
| `src/worker/handlers/queries.ts` (new) | `usageQuery` (every healthy project that sees the file) and `ownerQuery` (owner only): the two shapes of navigation question |
| `src/worker/handlers/navigation.ts` (new) | Kinds: `documentSymbols`, `findReferences`, `gotoDefinition`, `gotoTypeDefinition`, `findImplementations` |
| `src/worker/handlers/symbols.ts` (new) | Kinds: `symbolInfo`, `symbolSearch`, `enclosingSymbol` |
| `src/worker/handlers/hierarchy.ts` (new) | Kinds: `typeHierarchy`, `callersCallees` |
| `src/worker/handlers/diagnostics.ts` (new) | Kinds: `projectDiagnostics`, `workspaceDiagnostics`, `diagnosticDetails` |
| `src/worker/handlers/structure.ts` (new) | Kind: `syntaxTree` |
| `src/worker/handlers/edits.ts` (new) | Kind: `renamePreview` |
| `src/core/enclosing.ts`, `src/core/diagnostics-summary.ts`, `src/core/syntax-kind-names.ts` (new, pure) | Navigation-tree span walk; diagnostics dedup/summary; canonical `SyntaxKind` names |
| `src/compiler/reference-roles.ts` (new) | `nodeAt`, `isTypePosition` (works on the dynamically loaded compiler instance) |
| `src/worker/handlers.ts` | Lifecycle kinds + dispatch over the merged registry |
| `src/tools/shape.ts` (new) | Turns raw worker results into the agent-facing envelope |
| `src/tools/<tool>.ts` | One descriptor per tool (11 new files; 4 migrated) |
| `test/helpers/at.ts` (new) | `at(file, needle, occurrence?)` → `{file, line, text, occurrence?}` for tests |
| `test/fixtures/oop/` (new) | Classes, interfaces, overrides, call chain, property writes, one TS error, one TSX file |
| `test/tool-contracts.ts` (new) | Table: tool → fixture call → shape check (run on 3 TS versions in Task 21) |

Build order = task order: registry (1) → prerequisites (2, 3) → pure cores (4, 5) → locate/fixture (6) → migrations (7–9) → new tools (10–19) → guards (20) → matrix/smoke (21, 22) → docs and backlog (23).

---

### Task 1: Worker handler registry (no behavior change)

**Files:**
- Create: `src/worker/context.ts`, `src/worker/handlers/navigation.ts`, `src/worker/handlers/edits.ts`
- Modify: `src/worker/handlers.ts`
- Test: `test/handler-registry.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces:
  - `type Handler = (state: WorkerState, req: WorkerRequest) => unknown | Promise<unknown>`
  - from `context.ts`: `WorkerState`, `WorkerRequest`, `Handler`, `initState`, `projectsOf(state): ProjectHost[]`, `refreshProjects(state): ProjectHost[]`, `resolveIn(ps, file): ProjectHost`, `ownerOf(state, file): ProjectHost`, `checkedPosition(owner, file, raw): number`, `diagnosticsByOwner(state, files)`
  - from `handlers.ts`: `handle`, `initState`, `type WorkerState`, `type WorkerRequest` (unchanged for `entry.ts`) and new `registeredKinds(): string[]` (sorted)
  - `NAVIGATION_HANDLERS`, `EDITS_HANDLERS`: `ReadonlyMap<string, Handler>`

- [ ] **Step 1: Write the failing test**

`test/handler-registry.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { registeredKinds } from '../src/worker/handlers.js';

describe('worker handler registry', () => {
  it('registers the read and edit kinds by name, each exactly once', () => {
    expect(registeredKinds()).toEqual(['documentSymbols', 'findReferences', 'gotoDefinition', 'renamePreview']);
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `npx vitest run test/handler-registry.test.ts`
Expected: FAIL — `registeredKinds` is not exported (a TypeError or undefined-is-not-a-function).

- [ ] **Step 3: Create `src/worker/context.ts`** (the plumbing, moved verbatim from `handlers.ts`, plus exports)

```ts
import { dirname } from 'node:path';
import { buildProjects, readConfigWith, type ProjectHost } from '../compiler/project.js';
import { resolveTypeScript } from '../compiler/resolve-typescript.js';
import { collectDiagnostics } from '../compiler/diagnostics.js';
import { NoOwnerError, resolveOwner } from '../core/ownership.js';
import { normalizePath } from '../core/paths.js';
import type { Diagnostic } from '../core/types.js';

export type WorkerState = {
  workspaceId: string;
  tsconfigPath: string;
  version: string;
  resolvedFrom: string;
  ts: unknown;
  projects?: ProjectHost[];
};

export type WorkerRequest = { kind: string; [k: string]: unknown };
export type Handler = (state: WorkerState, req: WorkerRequest) => unknown | Promise<unknown>;

export function initState(tsconfigPath: string, workspaceId: string): WorkerState {
  const r = resolveTypeScript(dirname(tsconfigPath));
  return { workspaceId, tsconfigPath, version: r.version, resolvedFrom: r.resolvedFrom, ts: r.ts };
}

// Config is read lazily on first use; each project's LanguageService is materialized
// lazily on top of that (ProjectHost.materialize).
export function projectsOf(state: WorkerState): ProjectHost[] {
  state.projects ??= buildProjects(state.ts, state.tsconfigPath);
  return state.projects;
}

// The file set is NOT frozen at load: files created or deleted since then must be seen. Re-read
// every project's tsconfig (same paths) and swap the new fileNames/options into the live
// ProjectHosts; their LanguageServices read those on each program sync. A changed reference
// graph is a different shape: that is what the `reload` request is for.
export function refreshProjects(state: WorkerState): ProjectHost[] {
  if (!state.projects) return projectsOf(state); // not built yet: the build itself reads current disk state
  const read = readConfigWith(state.ts);
  for (const p of state.projects) p.refresh(read(p.node.path));
  return state.projects;
}

export function resolveIn(ps: ProjectHost[], file: string): ProjectHost {
  const node = resolveOwner(normalizePath(file), ps.map((p) => p.node));
  return ps.find((p) => p.node.path === node.path)!;
}

// Cheap per-file requests: try the current set; only when NO project owns the file (it may have
// been created since load) refresh once and retry.
export function ownerOf(state: WorkerState, file: string): ProjectHost {
  try {
    return resolveIn(projectsOf(state), file);
  } catch (e) {
    if (!(e instanceof NoOwnerError)) throw e;
    return resolveIn(refreshProjects(state), file);
  }
}

// The compiler asserts (or answers nonsense) on out-of-range offsets; reject them here with an
// attributable error instead. Bounds come from the OWNER's program source file, not a fresh disk
// read: `getProgram()` synchronizes host data first, so `sf.text` is exactly the snapshot the
// language-service call that follows will index. Amendment A1 (ts.sys.readFile is the one
// BOM-stripped text source) makes the two offset SPACES identical, but only reading through the
// program makes it the same text INSTANT — between an `invalidate` bump and the next sync, disk
// and snapshot can differ. It also costs no extra work: all call sites already force
// `getProgram()` (projectsSeeing, or the language-service entry point).
// A missing source file means the owner lists `file` as a config root but its getScriptSnapshot
// returned undefined (unreadable/absent). Say so, rather than folding it into `len = 0` where
// `position: 0` silently passes and everything else is rejected against the bogus range [0, 0].
// The wording deliberately avoids the word "position" so the range assertions in
// test/read-tools.test.ts cannot absorb it.
export function checkedPosition(owner: ProjectHost, file: string, raw: unknown): number {
  const sf = owner.getProgram().getSourceFile(file) as { text: string } | undefined;
  if (sf === undefined) {
    throw new Error(`cannot read ${file}: project ${owner.node.path} lists it but no source text is available`);
  }
  const len = sf.text.length;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > len) {
    throw new Error(`position must be an integer offset in [0, ${len}] for ${file}; got ${String(raw)}`);
  }
  return raw;
}

// Each file is answered by the project that OWNS it; a file no project owns is reported as
// `unchecked` rather than silently treated as clean. Used for BOTH halves of diagnosticsDelta so
// before and after are computed under the same compiler options.
// Yields to the event loop after each file (a large preview's diagnostics pass otherwise runs to
// completion synchronously, starving every other request queued to this workspace's worker).
export async function diagnosticsByOwner(
  state: WorkerState,
  files: string[],
): Promise<{ diagnostics: Diagnostic[]; unchecked: string[] }> {
  const diagnostics: Diagnostic[] = [];
  const unchecked: string[] = [];
  for (const f of files) {
    let owner: ProjectHost;
    try {
      owner = ownerOf(state, f);
    } catch (e) {
      if (e instanceof NoOwnerError) {
        unchecked.push(f);
        continue;
      }
      throw e;
    }
    diagnostics.push(...collectDiagnostics(owner.getLanguageService(), state.ts, [f]));
    await new Promise<void>((r) => setImmediate(r));
  }
  return { diagnostics, unchecked };
}
```

- [ ] **Step 4: Create `src/worker/handlers/navigation.ts`** (the three read kinds, bodies moved verbatim)

```ts
import { projectsSeeing } from '../../compiler/project.js';
import { capList } from '../../core/caps.js';
import { normalizePath } from '../../core/paths.js';
import { checkedPosition, ownerOf, refreshProjects, resolveIn, type Handler } from '../context.js';

export const NAVIGATION_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'documentSymbols',
    (state, req) => {
      const file = normalizePath(String(req.file));
      const tree = ownerOf(state, file).getLanguageService().getNavigationTree(file);
      const children = (tree?.childItems ?? []) as {
        text: string;
        kind: string;
        nameSpan?: { start: number };
        spans?: { start: number }[];
      }[];
      const symbols: { name: string; kind: string; start: number }[] = [];
      let importsOmitted = 0;
      for (const child of children) {
        // `alias` is the navigation tree's kind for an import/re-export BINDING, not a
        // declaration of this file. Verified live on TypeScript 5.9.3: `import { x }`,
        // `import x`, `import * as ns`, `import type { T }` and `export { x } from './y'`
        // all report it, each with an empty kindModifiers. Drop them and count the drop once.
        if (child.kind === 'alias') {
          importsOmitted++;
          continue;
        }
        // nameSpan is the identifier itself (what find_references/rename take as a position); some
        // items (e.g. `export default`) have none, so fall back to the whole span.
        const span = child.nameSpan ?? child.spans?.[0];
        symbols.push({ name: child.text, kind: child.kind, start: span?.start ?? 0 });
      }
      // Cap AFTER filtering, so `total` is the true count of real declarations.
      const { items, ...capped } = capList(symbols, req.cap as number | undefined);
      return { symbols: items, importsOmitted, ...capped };
    },
  ],
  [
    'findReferences',
    (state, req) => {
      const file = normalizePath(String(req.file));
      // Owner first, then the position: the bounds come from the owner's program.
      const all = refreshProjects(state);
      const owner = resolveIn(all, file); // NoOwnerError if no registered project owns `file`
      const position = checkedPosition(owner, file, req.position);
      const seeing = projectsSeeing(all, file);
      // Merge hits from every project that can SEE `file` (Program membership), not just its owner.
      const seen = new Map<string, { file: string; start: number; length: number }>();
      for (const p of seeing) {
        const raw = (p.getLanguageService().getReferencesAtPosition(file, position) ?? []) as {
          fileName: string;
          textSpan: { start: number; length: number };
        }[];
        for (const r of raw) {
          const rf = normalizePath(r.fileName);
          const key = `${rf}:${r.textSpan.start}:${r.textSpan.length}`;
          if (!seen.has(key)) seen.set(key, { file: rf, start: r.textSpan.start, length: r.textSpan.length });
        }
      }
      return { ...capList([...seen.values()], req.cap as number | undefined), projects: seeing.map((p) => p.node.path) };
    },
  ],
  [
    'gotoDefinition',
    (state, req) => {
      const file = normalizePath(String(req.file));
      const owner = ownerOf(state, file); // owner first: checkedPosition takes its bounds from it
      const position = checkedPosition(owner, file, req.position);
      const items = (owner.getLanguageService().getDefinitionAtPosition(file, position) ?? []).map(
        (d: { fileName: string; textSpan: { start: number } }) => ({
          file: normalizePath(d.fileName),
          start: d.textSpan.start,
        }),
      );
      return { items, project: owner.node.path };
    },
  ],
]);
```

- [ ] **Step 5: Create `src/worker/handlers/edits.ts`**

```ts
import { buildRenamePreview } from '../../compiler/edits.js';
import { projectsSeeing, type ProjectHost } from '../../compiler/project.js';
import { normalizePath } from '../../core/paths.js';
import {
  checkedPosition,
  diagnosticsByOwner,
  refreshProjects,
  resolveIn,
  type Handler,
} from '../context.js';

// Combines every project that can SEE `file` into one findRenameLocations result, while gating
// renameability (getRenameInfo/canRename) by the OWNER only — renameability is a property of the
// identifier, not of which project asked. Presented as a single language-service-shaped object so
// buildRenamePreview's existing merge logic (compiler/edits.ts) needs no change.
function mergedRenameLs(owner: ProjectHost, seeing: ProjectHost[]) {
  const ownerLs = owner.getLanguageService();
  return {
    getRenameInfo: (file: string, position: number, options: unknown) => ownerLs.getRenameInfo(file, position, options),
    findRenameLocations: (
      file: string,
      position: number,
      findInStrings: boolean,
      findInComments: boolean,
      options: unknown,
    ) => {
      const merged: unknown[] = [];
      for (const p of seeing) {
        const locs = p.getLanguageService().findRenameLocations(file, position, findInStrings, findInComments, options);
        if (locs) merged.push(...locs);
      }
      return merged;
    },
  };
}

export const EDITS_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'renamePreview',
    async (state, req) => {
      const file = normalizePath(String(req.file));
      const ts = state.ts as { sys: { readFile(f: string): string | undefined } };
      const all = refreshProjects(state);
      const owner = resolveIn(all, file); // owner first: checkedPosition takes its bounds from it
      const position = checkedPosition(owner, file, req.position);
      const seeing = projectsSeeing(all, file);
      return await buildRenamePreview(
        mergedRenameLs(owner, seeing),
        state.ts,
        state.workspaceId,
        file,
        position,
        req.newName as string,
        (p) => ts.sys.readFile(p) ?? '',
        async (files) => (await diagnosticsByOwner(state, files)).diagnostics,
      );
    },
  ],
]);
```

- [ ] **Step 6: Rewrite `src/worker/handlers.ts`** to lifecycle kinds + registry dispatch

```ts
import { normalizePath } from '../core/paths.js';
import {
  diagnosticsByOwner,
  initState,
  ownerOf,
  projectsOf,
  type Handler,
  type WorkerRequest,
  type WorkerState,
} from './context.js';
import { EDITS_HANDLERS } from './handlers/edits.js';
import { NAVIGATION_HANDLERS } from './handlers/navigation.js';

export { initState };
export type { WorkerRequest, WorkerState };

const REGISTRY = new Map<string, Handler>();
for (const group of [NAVIGATION_HANDLERS, EDITS_HANDLERS]) {
  for (const [kind, handler] of group) {
    if (REGISTRY.has(kind)) throw new Error(`duplicate worker handler registered for kind ${kind}`);
    REGISTRY.set(kind, handler);
  }
}

/** Every kind served by a group module (lifecycle kinds live in `handle` itself). */
export function registeredKinds(): string[] {
  return [...REGISTRY.keys()].sort();
}

export async function handle(state: WorkerState, req: WorkerRequest): Promise<unknown> {
  switch (req.kind) {
    case 'ping':
      return { ok: true };
    case 'info':
      return { version: state.version, resolvedFrom: state.resolvedFrom, tsconfigPath: state.tsconfigPath };
    case 'scriptVersion':
      return { version: ownerOf(state, String(req.file)).versions.version(normalizePath(String(req.file))) };
    case 'invalidate': {
      // Amendment A2: every apply/revert tells the worker which files it wrote so
      // mtime+size versioning cannot serve pre-edit text for a same-size, same-tick write.
      const files = req.fileNames;
      if (!Array.isArray(files)) throw new Error('invalidate requires fileNames: string[]');
      // A file may belong to several projects (or none yet): bump it in all of them.
      for (const p of projectsOf(state)) for (const f of files) p.versions.bump(normalizePath(String(f)));
      return { invalidated: files.length };
    }
    case 'reload':
      // Graph-shape change (e.g. a newly referenced project): discard everything; rebuilt lazily.
      state.projects = undefined;
      return { reloaded: true };
    case 'projects':
      // What the workspace resolved to: one entry per file-bearing project (solution roots contribute none).
      return {
        projects: projectsOf(state).map((p) => ({ path: p.node.path, fileCount: p.node.fileNames.length })),
      };
    case 'diagnostics': {
      // Diagnostics of files an apply just wrote (the "after" half of diagnosticsDelta).
      const files = req.fileNames;
      if (!Array.isArray(files)) throw new Error('diagnostics requires fileNames: string[]');
      return await diagnosticsByOwner(state, files.map((x) => normalizePath(String(x))));
    }
    case 'boom':
      throw new Error('Debug Failure. Simulated compiler assertion.');
    case 'crash':
      process.exit(7); // simulates an OOM / hard death
    // eslint-disable-next-line no-fallthrough
    default: {
      const handler = REGISTRY.get(req.kind);
      if (!handler) throw new Error(`unknown request kind: ${req.kind}`);
      return handler(state, req);
    }
  }
}
```

- [ ] **Step 7: Run typecheck and the whole suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS everywhere (34+ files, including the new `handler-registry` test). No behavior changed: same error messages, same results.

- [ ] **Step 8: Commit**

```bash
git add src/worker test/handler-registry.test.ts
git commit -m "refactor(worker): split handlers into a registry over shared context"
```

---

### Task 2: Named request errors (prerequisite row `handlers-ad-hoc-error-class`)

**Files:**
- Create: `src/core/request-errors.ts`
- Modify: `src/core/error-codes.ts`, `src/worker/context.ts`, `src/worker/handlers.ts`, `src/core/caps.ts`
- Test: `test/request-errors.test.ts`

**Interfaces:**
- Consumes: `errorCodeOf` from Task pre-existing `core/error-codes.ts`.
- Produces:
  - `class InvalidArgumentError extends Error` (`name = 'InvalidArgumentError'`)
  - `class UnknownRequestKindError extends Error { readonly kind: string }`
  - `class SourceUnreadableError extends Error`
  - `WorkerErrorCode` gains `'InvalidArgument' | 'UnknownRequest' | 'SourceUnreadable'` (later tasks add more)

- [ ] **Step 1: Write the failing tests**

`test/request-errors.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { errorCodeOf } from '../src/core/error-codes.js';
import { InvalidArgumentError, SourceUnreadableError, UnknownRequestKindError } from '../src/core/request-errors.js';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';
import { capList } from '../src/core/caps.js';

const flat = resolve('test/fixtures/flat/tsconfig.json');
let sup: Supervisor;
afterEach(() => sup?.killAll());

describe('request error classes', () => {
  it('map to their stable codes', () => {
    expect(errorCodeOf(new InvalidArgumentError('x'))).toBe('InvalidArgument');
    expect(errorCodeOf(new UnknownRequestKindError('nope'))).toBe('UnknownRequest');
    expect(errorCodeOf(new SourceUnreadableError('x'))).toBe('SourceUnreadable');
  });

  it('a bad cap is an InvalidArgument, with the message callers already match', () => {
    expect(() => capList([1], 0)).toThrowError(InvalidArgumentError);
    expect(() => capList([1], 0)).toThrowError(/cap must be a positive integer/);
  });
});

describe('worker-origin argument failures carry a real code across the IPC', () => {
  it('invalidate without fileNames is InvalidArgument', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const err = await sup.request('ws_1', { kind: 'invalidate' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WorkerRemoteError);
    expect((err as WorkerRemoteError).code).toBe('InvalidArgument');
  });

  it('an unknown request kind is UnknownRequest', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const err = await sup.request('ws_1', { kind: 'definitelyNotAKind' }).catch((e: unknown) => e);
    expect((err as WorkerRemoteError).code).toBe('UnknownRequest');
    expect((err as WorkerRemoteError).message).toMatch(/unknown request kind: definitelyNotAKind/);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/request-errors.test.ts`
Expected: FAIL — cannot resolve `../src/core/request-errors.js`.

- [ ] **Step 3: Create `src/core/request-errors.ts`**

```ts
// Named request/argument failures. Worker errors cross the IPC as (name, code, message)
// (core/error-codes.ts): a bare `Error` always resolves to 'Unknown', so every handler-local
// failure gets a class here and a code in error-codes.ts.

/** A caller-supplied value is malformed or out of range. */
export class InvalidArgumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidArgumentError';
  }
}

/** The worker was sent a request kind it does not serve. */
export class UnknownRequestKindError extends Error {
  constructor(readonly kind: string) {
    super(`unknown request kind: ${kind}`);
    this.name = 'UnknownRequestKindError';
  }
}

/** A project lists a file but no source text is available for it. */
export class SourceUnreadableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SourceUnreadableError';
  }
}
```

- [ ] **Step 4: Register the codes in `src/core/error-codes.ts`**

Change the union and the map (keep everything else):

```ts
export type WorkerErrorCode =
  | 'NotRenameable'
  | 'InvalidIdentifier'
  | 'NoOwner'
  | 'AmbiguousOwner'
  | 'OverlappingChange'
  | 'TsResolution'
  | 'TsconfigCycle'
  | 'InvalidArgument'
  | 'UnknownRequest'
  | 'SourceUnreadable'
  | 'TsInternal'
  | 'Unknown';
```

and add to `CODE_BY_ERROR_NAME`:

```ts
  InvalidArgumentError: 'InvalidArgument', // core/request-errors.ts
  UnknownRequestKindError: 'UnknownRequest', // core/request-errors.ts
  SourceUnreadableError: 'SourceUnreadable', // core/request-errors.ts
```

- [ ] **Step 5: Throw the named classes**

In `src/core/caps.ts` replace the throw:

```ts
import { InvalidArgumentError } from './request-errors.js';
// ...
  if (!Number.isInteger(cap) || cap < 1) throw new InvalidArgumentError('cap must be a positive integer');
```

In `src/worker/context.ts` (`checkedPosition`): import `{ InvalidArgumentError, SourceUnreadableError } from '../core/request-errors.js'` and replace the two throws (messages unchanged):

```ts
    throw new SourceUnreadableError(`cannot read ${file}: project ${owner.node.path} lists it but no source text is available`);
  ...
    throw new InvalidArgumentError(`position must be an integer offset in [0, ${len}] for ${file}; got ${String(raw)}`);
```

In `src/worker/handlers.ts` import `{ InvalidArgumentError, UnknownRequestKindError } from '../core/request-errors.js'` and replace:

```ts
      if (!Array.isArray(files)) throw new InvalidArgumentError('invalidate requires fileNames: string[]');
      ...
      if (!Array.isArray(files)) throw new InvalidArgumentError('diagnostics requires fileNames: string[]');
      ...
      if (!handler) throw new UnknownRequestKindError(req.kind);
```

(The `boom` case stays: it simulates a compiler assertion, which is `TsInternal` by its `Debug Failure.` prefix. The module-load duplicate-registration `throw` in `handlers.ts` is a build-time invariant, not a request path.)

- [ ] **Step 6: Update the existing test that pinned the old code, then run the suite**

`test/supervisor.test.ts` sends `{ kind: 'nope' }` and pins `code 'Unknown'` / `name 'Error'`; that request is now a named error. Change those two expectations to `expect(unknown.code).toBe('UnknownRequest'); expect(unknown.name).toBe('UnknownRequestKindError');`. To keep the bare-`Error` fallback covered, add `expect(errorCodeOf(new Error('anything unclassified'))).toBe('Unknown');` to the first test in `test/request-errors.test.ts` (its test count stays 4).

Run: `npm run typecheck && npx vitest run`
Expected: PASS, including `test/request-errors.test.ts` (4 tests) and every other existing message-matching test.

- [ ] **Step 7: Commit**

```bash
git add src/core src/worker test/request-errors.test.ts
git commit -m "feat(worker): give handler-local failures named error classes and codes"
```

---

### Task 3: One broken-tsconfig policy (prerequisite row `broken-tsconfig-policy`)

**Policy (documented in Task 23):** a config that fails to read is attributed as `InvalidTsconfigError` (`Invalid tsconfig <path>: <detail>`, code `InvalidTsconfig`). A refresh never throws for one broken project: that project keeps its last-good node, is recorded in `state.broken`, and is reported in `failed` by every fan-out result. A request whose **owner** is the broken project throws `InvalidTsconfigError`. Cheap owner reads do not refresh (they answer from the last good set) until a project-wide request, a `NoOwner` retry, or `workspace_status` refreshes and detects the breakage.

**Files:**
- Modify: `src/core/request-errors.ts`, `src/core/error-codes.ts`, `src/compiler/project.ts`, `src/worker/context.ts`, `src/worker/handlers/navigation.ts`, `src/worker/handlers/edits.ts`, `src/worker/handlers.ts`, `src/host/runtime.ts`
- Test: `test/broken-tsconfig.test.ts`

**Interfaces:**
- Consumes: `refreshProjects`, `ownerOf` (Task 1).
- Produces:
  - `class InvalidTsconfigError extends Error { readonly configPath: string; readonly detail: string }`
  - `WorkerErrorCode` gains `'InvalidTsconfig'`
  - `type FailedProject = { project: string; code: 'InvalidTsconfig'; message: string }`
  - `refreshProjects(state): { projects: ProjectHost[]; failed: FailedProject[] }` (signature change)
  - `healthy(state, ps): ProjectHost[]` (projects not currently broken); `assertOwnerHealthy(state, owner): void`
  - worker `projects` kind returns `{ projects, failed? }` after refreshing; `Runtime.status` returns `failed?`

- [ ] **Step 1: Write the failing test**

`test/broken-tsconfig.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';

// Same three-sibling layout as cross-project-refs.test.ts: A owns lib.ts, B imports it, C is unrelated.
let root: string;
let rt: Runtime;
let ws: string;

function layout(): void {
  const opts = '{ "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }';
  for (const d of ['a', 'b', 'c']) mkdirSync(join(root, 'src', d), { recursive: true });
  writeFileSync(
    join(root, 'tsconfig.json'),
    '{ "files": [], "references": [{ "path": "./tsconfig.a.json" }, { "path": "./tsconfig.b.json" }, { "path": "./tsconfig.c.json" }] }',
  );
  for (const d of ['a', 'b', 'c']) writeFileSync(join(root, `tsconfig.${d}.json`), `{ "compilerOptions": ${opts}, "include": ["src/${d}"] }`);
  writeFileSync(join(root, 'src/a/lib.ts'), "export function shared(): string {\n  return 'a';\n}\n");
  writeFileSync(join(root, 'src/b/consumer.ts'), "import { shared } from '../a/lib';\nexport const label = shared();\n");
  writeFileSync(join(root, 'src/c/other.ts'), 'export const other = 1;\n');
}

beforeEach(async () => {
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-broken-'));
  layout();
  rt = new Runtime(createApplyIo);
  ws = (await rt.load(join(root, 'tsconfig.json'))).workspaceId;
});
afterEach(() => {
  rt.dispose();
  rmSync(root, { recursive: true, force: true });
});

const libPos = () => readFileSync(join(root, 'src/a/lib.ts'), 'utf8').indexOf('shared');

describe('a tsconfig that stops parsing after load', () => {
  it('a fan-out request still answers from the healthy projects and reports the broken one in `failed`', async () => {
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    const r = await rt.read<{ items: { file: string }[]; failed?: { project: string; code: string; message: string }[] }>(
      'findReferences',
      { workspaceId: ws, file: join(root, 'src/a/lib.ts'), position: libPos() },
    );
    expect(r.items.length).toBeGreaterThanOrEqual(2); // declaration in A + the import/use in B
    expect(r.failed).toHaveLength(1);
    expect(r.failed![0]!.code).toBe('InvalidTsconfig');
    expect(r.failed![0]!.project).toMatch(/tsconfig\.c\.json$/);
    expect(r.failed![0]!.message).toMatch(/Invalid tsconfig .*tsconfig\.c\.json/);
  });

  it('a request owned by the broken project fails with an attributed error naming the path', async () => {
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    // a project-wide request refreshes and detects the breakage...
    await rt.read('findReferences', { workspaceId: ws, file: join(root, 'src/a/lib.ts'), position: libPos() });
    // ...after which the broken project's own files are refused with the attributed error
    await expect(rt.read('documentSymbols', { workspaceId: ws, file: join(root, 'src/c/other.ts') })).rejects.toThrowError(
      /Invalid tsconfig .*tsconfig\.c\.json/,
    );
  });

  it('repairing the file clears the failure', async () => {
    const good = readFileSync(join(root, 'tsconfig.c.json'), 'utf8');
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    await rt.read('findReferences', { workspaceId: ws, file: join(root, 'src/a/lib.ts'), position: libPos() });
    writeFileSync(join(root, 'tsconfig.c.json'), good);
    const r = await rt.read<{ failed?: unknown[] }>('findReferences', {
      workspaceId: ws,
      file: join(root, 'src/a/lib.ts'),
      position: libPos(),
    });
    expect(r.failed).toBeUndefined();
  });

  it('workspace_status refreshes: fileCount reflects a new file and a broken project is listed in `failed`', async () => {
    writeFileSync(join(root, 'src/a/extra.ts'), 'export const extra = 1;\n');
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    const s = await rt.status(ws);
    const a = s.projects!.find((p) => p.path.endsWith('tsconfig.a.json'))!;
    expect(a.fileCount).toBe(2);
    expect(s.failed).toHaveLength(1);
    expect(s.failed![0]!.project).toMatch(/tsconfig\.c\.json$/);
  });

  it('a workspace whose ROOT config is broken at load fails with the attributed error', async () => {
    const bad = mkdtempSync(join(resolve('test/fixtures'), '.tmp-broken-root-'));
    try {
      writeFileSync(join(bad, 'tsconfig.json'), '{ nope');
      await expect(rt.load(join(bad, 'tsconfig.json'))).rejects.toThrowError(/Invalid tsconfig .*tsconfig\.json/);
    } finally {
      rmSync(bad, { recursive: true, force: true });
    }
  });

  it('a repeat workspace_load after repairing the config clears the remembered breakage', async () => {
    const good = readFileSync(join(root, 'tsconfig.c.json'), 'utf8');
    writeFileSync(join(root, 'tsconfig.c.json'), '{ this is not json');
    await rt.status(ws); // a refresh detects and remembers the breakage
    writeFileSync(join(root, 'tsconfig.c.json'), good);
    await rt.load(join(root, 'tsconfig.json')); // same path: the worker reloads its project table
    const r = await rt.read<{ symbols: unknown[] }>('documentSymbols', { workspaceId: ws, file: join(root, 'src/c/other.ts') });
    expect(r.symbols).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/broken-tsconfig.test.ts`
Expected: FAIL — the fan-out request throws a bare compiler message instead of returning `failed`; `s.failed` is undefined.

- [ ] **Step 3: Add the error and code**

Append to `src/core/request-errors.ts`:

```ts
/** A tsconfig cannot be read or parsed. `message` names the path; `detail` is the compiler's own text. */
export class InvalidTsconfigError extends Error {
  constructor(
    readonly configPath: string,
    readonly detail: string,
  ) {
    super(`Invalid tsconfig ${configPath}: ${detail}`);
    this.name = 'InvalidTsconfigError';
  }
}
```

In `src/core/error-codes.ts` add `| 'InvalidTsconfig'` to the union (before `'TsInternal'`) and `InvalidTsconfigError: 'InvalidTsconfig', // core/request-errors.ts` to the map.

- [ ] **Step 4: Attribute the read failure in `src/compiler/project.ts`**

Add `import { InvalidTsconfigError } from '../core/request-errors.js';` and change the throw in `readConfigWith`:

```ts
    if (read.error) {
      throw new InvalidTsconfigError(normalizePath(p), ts.flattenDiagnosticMessageText(read.error.messageText, '\n'));
    }
```

- [ ] **Step 5: Make refresh tolerant in `src/worker/context.ts`**

Extend the existing `../core/request-errors.js` import (added in Task 2) to `{ InvalidArgumentError, InvalidTsconfigError, SourceUnreadableError }`. Extend `WorkerState` with `broken?: Map<string, string>;` (config path → compiler detail). Replace `refreshProjects` and add the helpers:

```ts
export type FailedProject = { project: string; code: 'InvalidTsconfig'; message: string };

// A project whose config cannot be read keeps its last-good node (its program stays queryable),
// is remembered in `state.broken`, and is reported by every fan-out via `failed`. The entry
// clears the next time the config reads cleanly.
export function refreshProjects(state: WorkerState): { projects: ProjectHost[]; failed: FailedProject[] } {
  if (!state.projects) return { projects: projectsOf(state), failed: [] }; // the build itself reads current disk state
  const read = readConfigWith(state.ts);
  const broken = (state.broken ??= new Map<string, string>());
  for (const p of state.projects) {
    try {
      p.refresh(read(p.node.path));
      broken.delete(p.node.path);
    } catch (e) {
      if (!(e instanceof InvalidTsconfigError)) throw e;
      broken.set(p.node.path, e.detail);
    }
  }
  return { projects: state.projects, failed: failedOf(state) };
}

export function failedOf(state: WorkerState): FailedProject[] {
  return [...(state.broken ?? new Map<string, string>())].map(([project, detail]) => ({
    project,
    code: 'InvalidTsconfig' as const,
    message: new InvalidTsconfigError(project, detail).message,
  }));
}

/** Projects that are not currently broken: what a fan-out may consult. */
export function healthy(state: WorkerState, ps: ProjectHost[]): ProjectHost[] {
  return ps.filter((p) => !state.broken?.has(p.node.path));
}

/** A request whose owner is the broken project cannot be answered honestly. */
export function assertOwnerHealthy(state: WorkerState, owner: ProjectHost): void {
  const detail = state.broken?.get(owner.node.path);
  if (detail !== undefined) throw new InvalidTsconfigError(owner.node.path, detail);
}
```

Update `ownerOf` (the NoOwner retry uses the new return shape, and the owner is asserted healthy):

```ts
export function ownerOf(state: WorkerState, file: string): ProjectHost {
  let owner: ProjectHost;
  try {
    owner = resolveIn(projectsOf(state), file);
  } catch (e) {
    if (!(e instanceof NoOwnerError)) throw e;
    owner = resolveIn(refreshProjects(state).projects, file);
  }
  assertOwnerHealthy(state, owner);
  return owner;
}
```

- [ ] **Step 6: Use the new shape in the handlers**

In `src/worker/handlers/navigation.ts` import `assertOwnerHealthy, failedOf, healthy` from `../context.js` and change `findReferences`:

```ts
    (state, req) => {
      const file = normalizePath(String(req.file));
      const { projects: all } = refreshProjects(state);
      const owner = resolveIn(all, file); // NoOwnerError if no registered project owns `file`
      assertOwnerHealthy(state, owner);
      const position = checkedPosition(owner, file, req.position);
      const seeing = projectsSeeing(healthy(state, all), file);
      const seen = new Map<string, { file: string; start: number; length: number }>();
      for (const p of seeing) {
        const raw = (p.getLanguageService().getReferencesAtPosition(file, position) ?? []) as {
          fileName: string;
          textSpan: { start: number; length: number };
        }[];
        for (const r of raw) {
          const rf = normalizePath(r.fileName);
          const key = `${rf}:${r.textSpan.start}:${r.textSpan.length}`;
          if (!seen.has(key)) seen.set(key, { file: rf, start: r.textSpan.start, length: r.textSpan.length });
        }
      }
      const failed = failedOf(state);
      return {
        ...capList([...seen.values()], req.cap as number | undefined),
        projects: seeing.map((p) => p.node.path),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
```

(`documentSymbols` and `gotoDefinition` already go through `ownerOf`, which now asserts health.)

In `src/worker/handlers/edits.ts` import `assertOwnerHealthy, healthy` and change the start of `renamePreview`:

```ts
      const { projects: all } = refreshProjects(state);
      const owner = resolveIn(all, file);
      assertOwnerHealthy(state, owner);
      const position = checkedPosition(owner, file, req.position);
      const seeing = projectsSeeing(healthy(state, all), file);
```

In `src/worker/handlers.ts` change the `projects` kind to refresh and report failures (import `refreshProjects, failedOf`):

```ts
    case 'projects': {
      // What the workspace resolved to: one entry per file-bearing project (solution roots contribute none).
      // Refreshes first so fileCount is current and a project whose config stopped parsing is reported.
      const { projects, failed } = refreshProjects(state);
      return {
        projects: projects.map((p) => ({ path: p.node.path, fileCount: p.node.fileNames.length })),
        ...(failed.length > 0 ? { failed } : {}),
      };
    }
```

(and the `failedOf` import is used by navigation only; remove it from `handlers.ts` if unused.)

Also in `src/worker/handlers.ts`, a `reload` must forget remembered breakage along with the project table, otherwise a repaired config keeps failing after `workspace_load`:

```ts
    case 'reload':
      // Graph-shape change (e.g. a newly referenced project): discard everything; rebuilt lazily.
      state.projects = undefined;
      state.broken = undefined;
      return { reloaded: true };
```

In `src/host/runtime.ts` extend the `status` return type and pass `failed` through:

```ts
import type { FailedProject } from '../worker/context.js';
// ...
  async status(workspaceId?: string): Promise<
    WorkspaceSummary & { version?: string; resolvedFrom?: string; projects?: ProjectInfo[]; failed?: FailedProject[] }
  > {
    const entry = this.registry.resolve(workspaceId, { mutating: false });
    const base = this.#summary(entry);
    if (!base.running) return base;
    const info = await this.supervisor.request<{ version: string; resolvedFrom: string }>(entry.id, { kind: 'info' });
    const listed = await this.supervisor.request<{ projects: ProjectInfo[]; failed?: FailedProject[] }>(entry.id, { kind: 'projects' });
    return {
      ...base,
      version: info.version,
      resolvedFrom: info.resolvedFrom,
      projects: listed.projects,
      ...(listed.failed ? { failed: listed.failed } : {}),
    };
  }
```

- [ ] **Step 7: Run typecheck and the full suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS, including the 6 new tests (the sixth is in Step 1's file: see the addition below). If an existing test regex anchored on the old raw TypeScript message fails, loosen it to match the tail of the message (the compiler text is still contained after `Invalid tsconfig <path>: `).

- [ ] **Step 8: Commit**

```bash
git add src test/broken-tsconfig.test.ts
git commit -m "feat(worker): attribute a broken tsconfig and report it in fan-out results"
```

---
### Task 4: `core/position.ts` — line index and token resolution (RED-FIRST)

**RED-FIRST.** Branchy parsing (comment/string/template state machine), boundary cases, and the input every position tool depends on: a wrong answer silently retargets a rename.

**Files:**
- Create: `src/core/position.ts`
- Modify: `src/core/request-errors.ts`, `src/core/error-codes.ts`
- Test: `test/position.test.ts`

**Interfaces:**
- Consumes: `InvalidArgumentError` (Task 2).
- Produces:
  - `type Token = { start: number; end: number; text: string }`
  - `class LineIndex { constructor(text: string); readonly text: string; get lineCount(): number; lineStart(line): number; lineEnd(line): number; lineText(line): string; positionAt(offset): { line: number; character: number } }`
  - `codeIdentifiers(text: string): Token[]` (identifiers, keywords, `#private` names; comments, string contents and template-literal text excluded)
  - `resolveToken(index: LineIndex, q: { line: number; text: string; occurrence?: number }, tokens?: Token[]): { offset: number; line: number; character: number; occurrences: number }`
  - `describeSpan(index, tokens, start, length): { line: number; character: number; text: string; occ: number }`
  - `class SymbolNotOnLineError extends Error { line; text; candidates: string[]; found: number }` (code `SymbolNotOnLine`)
  - `class LineOutOfRangeError extends Error { line; lineCount }` (code `LineOutOfRange`)

- [ ] **Step 1: Write the failing tests**

`test/position.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { LineIndex, codeIdentifiers, describeSpan, resolveToken } from '../src/core/position.js';
import { InvalidArgumentError, LineOutOfRangeError, SymbolNotOnLineError } from '../src/core/request-errors.js';

const names = (src: string) => codeIdentifiers(src).map((t) => t.text);

describe('LineIndex', () => {
  it('breaks lines on \\n and \\r\\n only, and excludes the break from the line text', () => {
    const ix = new LineIndex('a\nbb\r\nccc');
    expect(ix.lineCount).toBe(3);
    expect([1, 2, 3].map((n) => ix.lineText(n))).toEqual(['a', 'bb', 'ccc']);
    expect([1, 2, 3].map((n) => ix.lineStart(n))).toEqual([0, 2, 6]);
  });

  it('does NOT break on a lone \\r or U+2028: agents count lines the way Read/rg do, TypeScript does not', () => {
    expect(new LineIndex('a\rb').lineCount).toBe(1);
    expect(new LineIndex('a\u2028b').lineCount).toBe(1);
  });

  it('an empty file has one empty line; a trailing newline opens a final empty line', () => {
    const empty = new LineIndex('');
    expect(empty.lineCount).toBe(1);
    expect(empty.lineText(1)).toBe('');
    const trailing = new LineIndex('a\n');
    expect(trailing.lineCount).toBe(2);
    expect(trailing.lineText(2)).toBe('');
  });

  it('a CRLF blank line is empty, not "\\r"', () => {
    const ix = new LineIndex('x\r\n\r\ny');
    expect(ix.lineCount).toBe(3);
    expect(ix.lineText(2)).toBe('');
  });

  it('positionAt is 1-based and inverts lineStart', () => {
    const ix = new LineIndex('a\nbb\r\nccc');
    expect(ix.positionAt(0)).toEqual({ line: 1, character: 1 });
    expect(ix.positionAt(2)).toEqual({ line: 2, character: 1 });
    expect(ix.positionAt(6)).toEqual({ line: 3, character: 1 });
    expect(ix.positionAt(8)).toEqual({ line: 3, character: 3 });
  });
});

describe('codeIdentifiers', () => {
  it('finds identifiers and keywords in code', () => {
    expect(names('const a = f(b);')).toEqual(['const', 'a', 'f', 'b']);
  });

  it('excludes line comments and block comments, including a block comment spanning lines', () => {
    expect(names('const a = 1; // b c')).toEqual(['const', 'a']);
    expect(names('/* x\n y */ z')).toEqual(['z']);
    expect(names('/* never closed foo')).toEqual([]);
  });

  it('excludes string contents (either quote) and honours escapes', () => {
    expect(names(`"a b" + 'c d' + e`)).toEqual(['e']);
    expect(names("'it\\'s' + q")).toEqual(['q']);
  });

  it('an unterminated string ends at the newline, not at end of file', () => {
    expect(names('"abc\nfoo')).toEqual(['foo']);
  });

  it('excludes template text but includes identifiers inside ${} substitutions, at any nesting', () => {
    expect(names('x = `t ${y} u ${`n ${z}`}` ; w')).toEqual(['x', 'y', 'z', 'w']);
  });

  it('includes #private names as one token', () => {
    expect(names('class #p { #p = 1 }')).toEqual(['class', '#p', '#p']);
  });

  it('does not read numeric literals as identifiers', () => {
    expect(names('const n = 0xFF + 1e5 + 2.5;')).toEqual(['const', 'n']);
    expect(names('obj.method(1).x')).toEqual(['obj', 'method', 'x']);
  });

  it('treats non-ASCII letters as identifier characters', () => {
    expect(names('const é = 1')).toEqual(['const', 'é']);
  });

  it('DOCUMENTED LIMIT: regex literals are not recognised, so their letters read as code', () => {
    expect(names('x = /ab/.test(y)')).toEqual(['x', 'ab', 'test', 'y']);
  });
});

const SRC = [
  'const greeting = "hi";',
  'function greet(who: string) { return greet(who) + greeting; }',
  'foo(); // foo again',
  "const s = 'greet';",
  '\tconst tabbed = 1;',
  '',
].join('\n');

describe('resolveToken', () => {
  const ix = new LineIndex(SRC);

  it('resolves the first whole-token match and reports 1-based line/character and the occurrence count', () => {
    const r = resolveToken(ix, { line: 2, text: 'greet' });
    expect(r).toEqual({ offset: ix.lineStart(2) + 9, line: 2, character: 10, occurrences: 2 });
  });

  it('occurrence selects the nth match left to right', () => {
    const l2 = ix.lineText(2);
    const second = l2.indexOf('greet', l2.indexOf('greet') + 1);
    const r = resolveToken(ix, { line: 2, text: 'greet', occurrence: 2 });
    expect(r.character).toBe(second + 1);
    expect(r.offset).toBe(ix.lineStart(2) + second);
  });

  it('matches whole tokens only: `greet` is not found inside `greeting`, and the error lists what IS on the line', () => {
    const err = (() => {
      try {
        resolveToken(ix, { line: 1, text: 'greet' });
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(SymbolNotOnLineError);
    expect((err as SymbolNotOnLineError).candidates).toEqual(['const', 'greeting']);
    expect((err as SymbolNotOnLineError).found).toBe(0);
  });

  it('text inside a line comment does not count', () => {
    const err = (() => {
      try {
        resolveToken(ix, { line: 3, text: 'foo', occurrence: 2 });
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(SymbolNotOnLineError);
    expect((err as SymbolNotOnLineError).found).toBe(1);
  });

  it('text inside a string literal does not count', () => {
    expect(() => resolveToken(ix, { line: 4, text: 'greet' })).toThrowError(SymbolNotOnLineError);
  });

  it('a tab counts as one character', () => {
    expect(resolveToken(ix, { line: 5, text: 'tabbed' }).character).toBe(8);
  });

  it('character counts UTF-16 code units (a surrogate pair is two)', () => {
    const src = '/* \u{1F600} */ const value = 1;';
    const r = resolveToken(new LineIndex(src), { line: 1, text: 'value' });
    expect(r.character).toBe(src.indexOf('value') + 1);
  });

  it('works on CRLF files', () => {
    expect(resolveToken(new LineIndex('a\r\nb c'), { line: 2, text: 'c' }).character).toBe(3);
  });

  it('a line outside the file is LineOutOfRange, with the line count', () => {
    for (const line of [0, 7, 1.5, -3]) {
      const err = (() => {
        try {
          resolveToken(ix, { line, text: 'x' });
        } catch (e) {
          return e;
        }
      })();
      expect(err, String(line)).toBeInstanceOf(LineOutOfRangeError);
      expect((err as LineOutOfRangeError).lineCount).toBe(6);
    }
  });

  it('a non-positive or fractional occurrence is an InvalidArgument, not a silent first match', () => {
    for (const occurrence of [0, -1, 1.5]) {
      expect(() => resolveToken(ix, { line: 2, text: 'greet', occurrence }), String(occurrence)).toThrowError(
        InvalidArgumentError,
      );
    }
  });

  it('lists at most 10 distinct candidate tokens', () => {
    const line = Array.from({ length: 12 }, (_, i) => `a${i}`).join(' ');
    const err = (() => {
      try {
        resolveToken(new LineIndex(line), { line: 1, text: 'zz' });
      } catch (e) {
        return e;
      }
    })() as SymbolNotOnLineError;
    expect(err.candidates).toHaveLength(10);
    expect(err.candidates[0]).toBe('a0');
  });
});

describe('describeSpan', () => {
  it('reports which occurrence of the token on its line a span is, so a hit can be re-addressed', () => {
    const src = 'x(a, a, a);';
    const ix = new LineIndex(src);
    const toks = codeIdentifiers(src);
    const third = src.lastIndexOf('a');
    expect(describeSpan(ix, toks, third, 1)).toEqual({ line: 1, character: third + 1, text: 'a', occ: 3 });
    expect(describeSpan(ix, toks, src.indexOf('a'), 1).occ).toBe(1);
  });

  it('a span that is not the start of a code token reports occ 1 and the sliced text', () => {
    const src = 'a.b;';
    const d = describeSpan(new LineIndex(src), codeIdentifiers(src), 1, 2);
    expect(d).toEqual({ line: 1, character: 2, text: '.b', occ: 1 });
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/position.test.ts`
Expected: FAIL — cannot resolve `../src/core/position.js`.

- [ ] **Step 3: Add the two error classes and codes**

Append to `src/core/request-errors.ts`:

```ts
/** `text` does not occur (that many times) as a code token on the line. `candidates` are the tokens that do. */
export class SymbolNotOnLineError extends Error {
  constructor(
    readonly line: number,
    readonly text: string,
    readonly candidates: string[],
    readonly found: number,
    occurrence: number,
  ) {
    super(
      found > 0
        ? `only ${found} occurrence(s) of "${text}" on line ${line}, but occurrence ${occurrence} was requested`
        : `"${text}" is not a code token on line ${line}; tokens on that line: ${candidates.join(', ') || '(none)'}`,
    );
    this.name = 'SymbolNotOnLineError';
  }
}

/** `line` is not a line of the file. */
export class LineOutOfRangeError extends Error {
  constructor(
    readonly line: number,
    readonly lineCount: number,
  ) {
    super(`line ${String(line)} is outside the file (it has ${lineCount} line(s); lines are 1-based)`);
    this.name = 'LineOutOfRangeError';
  }
}
```

In `src/core/error-codes.ts` add `| 'SymbolNotOnLine' | 'LineOutOfRange'` to the union (before `'TsInternal'`) and, in the map:

```ts
  SymbolNotOnLineError: 'SymbolNotOnLine', // core/request-errors.ts
  LineOutOfRangeError: 'LineOutOfRange', // core/request-errors.ts
```

- [ ] **Step 4: Implement `src/core/position.ts`**

```ts
import { InvalidArgumentError, LineOutOfRangeError, SymbolNotOnLineError } from './request-errors.js';

// Pure: no compiler, no fs. The worker feeds it the program's own BOM-stripped source text.

export type Token = { start: number; end: number; text: string };

/**
 * Line numbering as an AGENT sees it: Read/rg/grep output breaks lines on `\n` (and `\r\n`) only.
 * TypeScript's own line map also breaks on a lone `\r` and on U+2028/U+2029, which would silently
 * misalign every line number in a file containing them — so it is deliberately not used here.
 * Lines and characters are 1-based; characters are UTF-16 code units.
 */
export class LineIndex {
  readonly #starts: number[] = [0];

  constructor(readonly text: string) {
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) this.#starts.push(i + 1);
  }

  get lineCount(): number {
    return this.#starts.length;
  }

  lineStart(line: number): number {
    return this.#starts[line - 1]!;
  }

  /** Exclusive end of the line's text: before the `\n`, and before a `\r` that precedes it. */
  lineEnd(line: number): number {
    if (line >= this.#starts.length) return this.text.length;
    const nl = this.#starts[line]! - 1;
    return nl > this.lineStart(line) && this.text.charCodeAt(nl - 1) === 13 ? nl - 1 : nl;
  }

  lineText(line: number): string {
    return this.text.slice(this.lineStart(line), this.lineEnd(line));
  }

  positionAt(offset: number): { line: number; character: number } {
    let lo = 0;
    let hi = this.#starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.#starts[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, character: offset - this.#starts[lo]! + 1 };
  }
}

const isIdStart = (c: string): boolean => /[A-Za-z_$\u0080-\uffff]/.test(c);
const isIdPart = (c: string): boolean => /[A-Za-z0-9_$\u0080-\uffff]/.test(c);

/**
 * Every identifier, keyword and `#private` name that appears as CODE, in source order. Comments,
 * string contents and template-literal text are skipped; identifiers inside `${...}` are code.
 * Non-ASCII characters count as identifier characters (an approximation). Regex literals are NOT
 * recognised: their letters read as code (documented limit).
 */
export function codeIdentifiers(text: string): Token[] {
  const out: Token[] = [];
  const n = text.length;
  let i = 0;

  function template(): void {
    // `i` is just past an opening backtick or the `}` that closed a substitution
    while (i < n) {
      const c = text[i]!;
      if (c === '\\') {
        i += 2;
        continue;
      }
      if (c === '`') {
        i++;
        return;
      }
      if (c === '$' && text[i + 1] === '{') {
        i += 2;
        code(true);
        continue;
      }
      i++;
    }
  }

  function code(inSubstitution: boolean): void {
    let depth = 0;
    while (i < n) {
      const c = text[i]!;
      if (c === '/' && text[i + 1] === '/') {
        while (i < n && text[i] !== '\n') i++;
        continue;
      }
      if (c === '/' && text[i + 1] === '*') {
        const end = text.indexOf('*/', i + 2);
        i = end < 0 ? n : end + 2;
        continue;
      }
      if (c === '"' || c === "'") {
        i++;
        while (i < n && text[i] !== c && text[i] !== '\n') {
          if (text[i] === '\\') i++;
          i++;
        }
        if (text[i] === c) i++;
        continue;
      }
      if (c === '`') {
        i++;
        template();
        continue;
      }
      if (inSubstitution) {
        if (c === '{') depth++;
        else if (c === '}') {
          if (depth === 0) {
            i++;
            return;
          }
          depth--;
        }
      }
      if (isIdStart(c) || (c === '#' && i + 1 < n && isIdStart(text[i + 1]!))) {
        const start = i;
        i += c === '#' ? 2 : 1;
        while (i < n && isIdPart(text[i]!)) i++;
        out.push({ start, end: i, text: text.slice(start, i) });
        continue;
      }
      if (c >= '0' && c <= '9') {
        while (i < n) {
          const d = text[i]!;
          if (/[0-9A-Za-z_]/.test(d)) i++;
          else if (d === '.' && /[0-9]/.test(text[i + 1] ?? '')) i++;
          else break;
        }
        continue;
      }
      i++;
    }
  }

  code(false);
  return out;
}

/** Index of the first token whose start is >= `offset` (tokens are in source order). */
function lowerBound(tokens: Token[], offset: number): number {
  let lo = 0;
  let hi = tokens.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tokens[mid]!.start < offset) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export type TokenQuery = { line: number; text: string; occurrence?: number };
export type ResolvedToken = { offset: number; line: number; character: number; occurrences: number };

/** Resolve `file:line` + `text` (+ `occurrence`) to an offset. Pass `tokens` to reuse a lex across calls. */
export function resolveToken(index: LineIndex, q: TokenQuery, tokens: Token[] = codeIdentifiers(index.text)): ResolvedToken {
  if (!Number.isInteger(q.line) || q.line < 1 || q.line > index.lineCount) {
    throw new LineOutOfRangeError(q.line, index.lineCount);
  }
  const occurrence = q.occurrence ?? 1;
  if (!Number.isInteger(occurrence) || occurrence < 1) {
    throw new InvalidArgumentError(`occurrence must be a positive integer; got ${String(occurrence)}`);
  }
  const lineStart = index.lineStart(q.line);
  const lineEnd = index.lineEnd(q.line);
  const onLine: Token[] = [];
  for (let i = lowerBound(tokens, lineStart); i < tokens.length && tokens[i]!.start < lineEnd; i++) onLine.push(tokens[i]!);
  const matches = onLine.filter((t) => t.text === q.text);
  const hit = matches[occurrence - 1];
  if (!hit) {
    const candidates = [...new Set(onLine.map((t) => t.text))].slice(0, 10);
    throw new SymbolNotOnLineError(q.line, q.text, candidates, matches.length, occurrence);
  }
  return { offset: hit.start, line: q.line, character: hit.start - lineStart + 1, occurrences: matches.length };
}

/**
 * Describe a compiler span so it can be fed back as the next call's input: its line/character, the
 * text, and `occ` = which occurrence of that token on its line it is. A span that is not the start
 * of a code token (or whose text differs from the token) reports occ 1.
 */
export function describeSpan(
  index: LineIndex,
  tokens: Token[],
  start: number,
  length: number,
): { line: number; character: number; text: string; occ: number } {
  const { line, character } = index.positionAt(start);
  const text = index.text.slice(start, start + length);
  const at = lowerBound(tokens, start);
  const isToken = tokens[at]?.start === start && tokens[at]?.text === text;
  let occ = 1;
  if (isToken) {
    occ = 0;
    for (let i = lowerBound(tokens, index.lineStart(line)); i <= at; i++) if (tokens[i]!.text === text) occ++;
  }
  return { line, character, text, occ };
}
```

- [ ] **Step 5: Run and confirm pass**

Run: `npx vitest run test/position.test.ts && npm run typecheck`
Expected: PASS (all `LineIndex`, `codeIdentifiers`, `resolveToken`, `describeSpan` tests); typecheck clean.

- [ ] **Step 6: Commit**

```bash
git add src/core test/position.test.ts
git commit -m "feat(core): line index and comment/string-aware token resolution"
```

---

### Task 5: `core/results.ts` — dedup, group, relativize, cap (RED-FIRST)

**RED-FIRST.** Branchy merge/dedup and boundary behavior (cap, cap+1, empty). Cross-project merge and dedup are algorithmic and shared by every usage tool.

**Files:**
- Create: `src/core/results.ts`
- Modify: `src/worker/context.ts` (import `FailedProject` instead of defining it)
- Test: `test/results.test.ts`

**Interfaces:**
- Consumes: `capList` (`core/caps.ts`), `pathKey` (`core/paths.ts`).
- Produces:
  - `USAGE_DEFAULT_CAP = 100`
  - `type RawHit = { file: string; start: number; length: number; line: number; character: number; text: string; src: string; occ?: number; w?: true }`
  - `type Hit = { line: number; text: string; src: string; occ?: number; w?: true }`
  - `type FailedProject = { project: string; code: string; message: string }`
  - `type Relativizer = (file: string) => { path: string; external: boolean }`
  - `type UsageEnvelope = { results: Record<string, Hit[]>; total: number; omitted: number; truncated: boolean; projects?: string[]; failed?: FailedProject[]; external?: string[] }`
  - `mergeHits(...lists: RawHit[][]): RawHit[]` (dedup on file+start+length, sorted by file then start)
  - `type Capped<T> = { items: T[]; total: number; omitted: number; truncated: boolean }`
  - `capHits(hits: RawHit[], cap?: number): Capped<RawHit>` — the WORKER's step: merge/dedup, then cap (default 100), so `total` is the true post-dedup count
  - `groupUsage(capped: Capped<RawHit>, opts: { rel: Relativizer; projects?: string[]; failed?: FailedProject[] }): UsageEnvelope` — the HOST's step: group by relative path, trusting the worker's totals (never re-caps)
  - `shapeUsage(hits: RawHit[], opts: { cap?: number; rel: Relativizer; projects?: string[]; failed?: FailedProject[] }): UsageEnvelope` (= `groupUsage(capHits(...))`)
  - `dedupSymbols<T extends { file: string; start: number }>(items: T[]): T[]` (dedup on file+start, first wins, order kept)
  - `pickDirections<T>(direction: 'callers' | 'callees' | 'both', callers: T, callees: T): { callers?: T; callees?: T }`

- [ ] **Step 1: Write the failing tests**

`test/results.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  capHits,
  dedupSymbols,
  groupUsage,
  mergeHits,
  pickDirections,
  shapeUsage,
  USAGE_DEFAULT_CAP,
  type RawHit,
} from '../src/core/results.js';

const hit = (file: string, start: number, over: Partial<RawHit> = {}): RawHit => ({
  file,
  start,
  length: 3,
  line: 1,
  character: start + 1,
  text: 'foo',
  src: 'foo();',
  ...over,
});
const rel = (f: string) => (f.startsWith('/r/') ? { path: f.slice(3), external: false } : { path: f, external: true });

describe('mergeHits', () => {
  it('drops a hit reported by two projects (same file, start and length) and keeps the first', () => {
    const a = hit('/r/a.ts', 5, { src: 'from A' });
    const b = hit('/r/a.ts', 5, { src: 'from B' });
    expect(mergeHits([a], [b])).toEqual([a]);
  });

  it('keeps hits that differ only in length, and sorts by file then start for a stable answer', () => {
    const merged = mergeHits([hit('/r/b.ts', 1), hit('/r/a.ts', 9), hit('/r/a.ts', 2), hit('/r/a.ts', 2, { length: 5 })]);
    expect(merged.map((h) => `${h.file}:${h.start}:${h.length}`)).toEqual([
      '/r/a.ts:2:3',
      '/r/a.ts:2:5',
      '/r/a.ts:9:3',
      '/r/b.ts:1:3',
    ]);
  });
});

describe('shapeUsage', () => {
  it('groups by relative path with the path stated once', () => {
    const env = shapeUsage([hit('/r/a.ts', 1), hit('/r/a.ts', 8, { line: 3 }), hit('/r/b/c.ts', 2)], { rel });
    expect(Object.keys(env.results)).toEqual(['a.ts', 'b/c.ts']);
    expect(env.results['a.ts']).toEqual([
      { line: 1, text: 'foo', src: 'foo();' },
      { line: 3, text: 'foo', src: 'foo();' },
    ]);
    expect(env).toMatchObject({ total: 3, omitted: 0, truncated: false });
  });

  it('counts total AFTER dedup, so two projects reporting one hit is one hit', () => {
    const env = shapeUsage([hit('/r/a.ts', 1), hit('/r/a.ts', 1)], { rel });
    expect(env.total).toBe(1);
  });

  it('caps at 100 by default and reports the true total, omitted and truncated (cap and cap+1)', () => {
    const many = Array.from({ length: USAGE_DEFAULT_CAP + 1 }, (_, i) => hit('/r/a.ts', i));
    const over = shapeUsage(many, { rel });
    expect(over.total).toBe(USAGE_DEFAULT_CAP + 1);
    expect(over.omitted).toBe(1);
    expect(over.truncated).toBe(true);
    expect(over.results['a.ts']).toHaveLength(USAGE_DEFAULT_CAP);
    const exact = shapeUsage(many.slice(0, USAGE_DEFAULT_CAP), { rel });
    expect(exact).toMatchObject({ total: USAGE_DEFAULT_CAP, omitted: 0, truncated: false });
  });

  it('honours an explicit cap', () => {
    const env = shapeUsage([hit('/r/a.ts', 1), hit('/r/a.ts', 2), hit('/r/a.ts', 3)], { rel, cap: 2 });
    expect(env).toMatchObject({ total: 3, omitted: 1, truncated: true });
  });

  it('rejects a non-positive cap instead of returning nothing', () => {
    expect(() => shapeUsage([hit('/r/a.ts', 1)], { rel, cap: 0 })).toThrowError(/cap must be a positive integer/);
  });

  it('lists files outside the root by their absolute path in `external`', () => {
    const env = shapeUsage([hit('/r/a.ts', 1), hit('/elsewhere/x.ts', 1)], { rel });
    expect(Object.keys(env.results)).toEqual(['a.ts', '/elsewhere/x.ts']);
    expect(env.external).toEqual(['/elsewhere/x.ts']);
  });

  it('emits occ only when it is 2 or more, and w only when true', () => {
    const env = shapeUsage([hit('/r/a.ts', 1, { occ: 1 }), hit('/r/a.ts', 5, { occ: 2, w: true })], { rel });
    expect(env.results['a.ts']![0]).not.toHaveProperty('occ');
    expect(env.results['a.ts']![0]).not.toHaveProperty('w');
    expect(env.results['a.ts']![1]).toMatchObject({ occ: 2, w: true });
  });

  it('carries projects and failed only when given (failed only when non-empty), keeping the envelope small otherwise', () => {
    const bare = shapeUsage([hit('/r/a.ts', 1)], { rel, failed: [] });
    expect(bare).not.toHaveProperty('projects');
    expect(bare).not.toHaveProperty('failed');
    expect(bare).not.toHaveProperty('external');
    const full = shapeUsage([hit('/r/a.ts', 1)], {
      rel,
      projects: ['/r/tsconfig.json'],
      failed: [{ project: '/r/c.json', code: 'InvalidTsconfig', message: 'bad' }],
    });
    expect(full.projects).toEqual(['/r/tsconfig.json']);
    expect(full.failed).toHaveLength(1);
  });

  it('an empty result is a well-formed envelope', () => {
    expect(shapeUsage([], { rel })).toEqual({ results: {}, total: 0, omitted: 0, truncated: false });
  });
});

describe('capHits + groupUsage (worker caps, host groups)', () => {
  it('capHits dedups first, so total is the true post-dedup count, then caps at 100 by default', () => {
    const hits = [...Array.from({ length: 150 }, (_, i) => hit('/r/a.ts', i)), hit('/r/a.ts', 3)];
    const c = capHits(hits);
    expect(c.total).toBe(150);
    expect(c.items).toHaveLength(100);
    expect(c).toMatchObject({ omitted: 50, truncated: true });
  });

  it('groupUsage groups but never re-caps: it trusts the worker totals even when items < total', () => {
    const env = groupUsage({ items: [hit('/r/a.ts', 1)], total: 500, omitted: 499, truncated: true }, { rel });
    expect(env).toMatchObject({ total: 500, omitted: 499, truncated: true });
    expect(env.results['a.ts']).toHaveLength(1);
  });
});

describe('dedupSymbols', () => {
  it('dedups on file+start, first wins, and preserves the compiler ranking order', () => {
    const items = [
      { name: 'b', file: '/r/a.ts', start: 4 },
      { name: 'a', file: '/r/a.ts', start: 1 },
      { name: 'b-dup', file: '/r/a.ts', start: 4 },
    ];
    expect(dedupSymbols(items).map((i) => i.name)).toEqual(['b', 'a']);
  });
});

describe('pickDirections', () => {
  it('returns only the requested side, or both', () => {
    expect(pickDirections('callers', ['c'], ['e'])).toEqual({ callers: ['c'] });
    expect(pickDirections('callees', ['c'], ['e'])).toEqual({ callees: ['e'] });
    expect(pickDirections('both', ['c'], ['e'])).toEqual({ callers: ['c'], callees: ['e'] });
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/results.test.ts`
Expected: FAIL — cannot resolve `../src/core/results.js`.

- [ ] **Step 3: Implement `src/core/results.ts`**

```ts
import { capList } from './caps.js';
import { pathKey } from './paths.js';

// Pure result shaping shared by every usage-style tool. The worker returns flat absolute `RawHit`s
// (it holds the source text); the host relativizes and groups them into the agent-facing envelope.

export const USAGE_DEFAULT_CAP = 100;

export type RawHit = {
  file: string;
  start: number;
  length: number;
  line: number;
  character: number;
  text: string;
  src: string;
  /** Which occurrence of `text` on its line this is; present only when it is 2 or more. */
  occ?: number;
  /** A write access; present only when true. */
  w?: true;
};

export type Hit = { line: number; text: string; src: string; occ?: number; w?: true };
export type FailedProject = { project: string; code: string; message: string };
export type Relativizer = (file: string) => { path: string; external: boolean };

export type UsageEnvelope = {
  results: Record<string, Hit[]>;
  total: number;
  omitted: number;
  truncated: boolean;
  projects?: string[];
  failed?: FailedProject[];
  external?: string[];
};

/** Concatenate, drop duplicates (same file, start and length; first wins), sort by file then start. */
export function mergeHits(...lists: RawHit[][]): RawHit[] {
  const seen = new Map<string, RawHit>();
  for (const list of lists) {
    for (const h of list) {
      const key = `${pathKey(h.file)}:${h.start}:${h.length}`;
      if (!seen.has(key)) seen.set(key, h);
    }
  }
  return [...seen.values()].sort((a, b) => {
    const ka = pathKey(a.file);
    const kb = pathKey(b.file);
    return ka < kb ? -1 : ka > kb ? 1 : a.start - b.start;
  });
}

function toHit(h: RawHit): Hit {
  return {
    line: h.line,
    text: h.text,
    src: h.src,
    ...(h.occ !== undefined && h.occ > 1 ? { occ: h.occ } : {}),
    ...(h.w ? { w: true as const } : {}),
  };
}

export type Capped<T> = { items: T[]; total: number; omitted: number; truncated: boolean };

/** The worker's step: dedup across projects, THEN cap, so `total` is the true post-dedup count. */
export function capHits(hits: RawHit[], cap?: number): Capped<RawHit> {
  const c = capList(mergeHits(hits), cap ?? USAGE_DEFAULT_CAP);
  return { items: c.items, total: c.total, omitted: c.omitted, truncated: c.truncated };
}

export function shapeUsage(
  hits: RawHit[],
  opts: { cap?: number; rel: Relativizer; projects?: string[]; failed?: FailedProject[] },
): UsageEnvelope {
  return groupUsage(capHits(hits, opts.cap), opts);
}

/** The host's step: group by relative path. Trusts the worker's totals; never re-caps. */
export function groupUsage(
  capped: Capped<RawHit>,
  opts: { rel: Relativizer; projects?: string[]; failed?: FailedProject[] },
): UsageEnvelope {
  // Two ordered buckets, in-root groups first and out-of-root (absolute-path) groups last: hits
  // arrive sorted by ABSOLUTE path, so an external file could otherwise sort ahead of the workspace's own.
  const inRoot = new Map<string, Hit[]>();
  const outside = new Map<string, Hit[]>();
  for (const h of capped.items) {
    const { path, external: isExternal } = opts.rel(h.file);
    const bucket = isExternal ? outside : inRoot;
    const list = bucket.get(path);
    if (list) list.push(toHit(h));
    else bucket.set(path, [toHit(h)]);
  }
  // null-prototype: a path segment can never collide with Object.prototype members
  const results = Object.create(null) as Record<string, Hit[]>;
  for (const [path, list] of [...inRoot, ...outside]) results[path] = list;
  const external = [...outside.keys()];
  return {
    results,
    total: capped.total,
    omitted: capped.omitted,
    truncated: capped.truncated,
    ...(opts.projects ? { projects: opts.projects } : {}),
    ...(opts.failed && opts.failed.length > 0 ? { failed: opts.failed } : {}),
    ...(external.length > 0 ? { external } : {}),
  };
}

/** Dedup symbols on file+start (first wins). Order is the compiler's own ranking and is preserved. */
export function dedupSymbols<T extends { file: string; start: number }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const it of items) {
    const key = `${pathKey(it.file)}:${it.start}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(it);
  }
  return out;
}

export function pickDirections<T>(
  direction: 'callers' | 'callees' | 'both',
  callers: T,
  callees: T,
): { callers?: T; callees?: T } {
  return {
    ...(direction !== 'callees' ? { callers } : {}),
    ...(direction !== 'callers' ? { callees } : {}),
  };
}
```

- [ ] **Step 4: Use the shared `FailedProject` type**

In `src/worker/context.ts` delete the local `export type FailedProject = …` and add `import type { FailedProject } from '../core/results.js';` plus `export type { FailedProject };` (so `host/runtime.ts`'s existing import keeps working). `failedOf` keeps returning objects whose `code` is `'InvalidTsconfig'`, which satisfies `code: string`. In `src/host/runtime.ts` import `FailedProject` from `../core/results.js` instead of `../worker/context.js` (a host module should not import from the worker).

- [ ] **Step 5: Run and confirm pass**

Run: `npx vitest run test/results.test.ts && npm run typecheck`
Expected: PASS (15 tests); typecheck clean. (`toEqual` treats the null-prototype `results` object as equal to a plain object.)

- [ ] **Step 6: Commit**

```bash
git add src test/results.test.ts
git commit -m "feat(core): dedup, group and cap usage hits into the agent-facing envelope"
```

---

### Task 6: Worker `locate` (line+text) and hit factory; `oop` fixture; `at()` test helper

**Files:**
- Create: `test/helpers/at.ts`, `test/fixtures/oop/tsconfig.json`, `test/fixtures/oop/src/shapes.ts`, `test/fixtures/oop/src/use.ts`, `test/fixtures/oop/src/bad.ts`, `test/fixtures/oop/src/view.tsx`
- Modify: `src/worker/context.ts`, `src/worker/handlers/navigation.ts`, `src/worker/handlers/edits.ts`
- Test: `test/locate.test.ts`

**Interfaces:**
- Consumes: `LineIndex`, `codeIdentifiers`, `resolveToken`, `describeSpan` (Task 4), `RawHit` (Task 5), `checkedPosition` (Task 1).
- Produces:
  - `sourceOf(owner: ProjectHost, file: string): string` (program source text; `SourceUnreadableError` when absent)
  - `type Located = { position: number; at: { line: number; character: number }; occurrences?: number }`
  - `locate(owner: ProjectHost, file: string, req: WorkerRequest): Located` — accepts `line`+`text`(+`occurrence`) **or** the worker-internal `position` offset
  - `hitFactory(): (p: ProjectHost, fileName: string, start: number, length: number, w?: boolean) => RawHit`
  - test helper `at(file, needle, nth?) : { file: string; line: number; text: string; occurrence?: number }` and `offsetOf(file, needle, nth?)`
  - worker kinds `documentSymbols`, `findReferences`, `gotoDefinition`, `renamePreview` accept `line`+`text`; `findReferences`/`gotoDefinition` return `items` as `RawHit`s plus `at`

- [ ] **Step 1: Create the `oop` fixture**

`test/fixtures/oop/tsconfig.json`:

```json
{
  "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true, "jsx": "preserve" },
  "include": ["src"]
}
```

`test/fixtures/oop/src/shapes.ts`:

```ts
export interface Shape {
  area(): number;
}

export class Base implements Shape {
  name = 'base';
  bare: string | undefined;
  area(): number {
    return 1;
  }
  greet(): string {
    return 'base';
  }
}

export class Derived extends Base {
  greet(): string {
    return 'derived';
  }
}

export class Leaf extends Derived {}

export abstract class Abs {
  abstract run(): void;
}

export class Impl extends Abs {
  run(): void {}
}
```

`test/fixtures/oop/src/use.ts`:

```ts
import { Base, Derived, type Shape } from './shapes';

export function use(b: Base): string {
  b.name = 'renamed';
  const n: string = b.name;
  return b.greet() + n;
}

export function outer(): string {
  return use(new Derived());
}

export const shapes: Shape[] = [new Base()];
```

`test/fixtures/oop/src/bad.ts`:

```ts
export const wrong: number = 'not a number';
```

`test/fixtures/oop/src/view.tsx`:

```tsx
// @ts-nocheck
export const el = <div>{'hi'}</div>;
```

- [ ] **Step 2: Verify the fixture compiles with exactly one error**

Run: `npx tsc -p test/fixtures/oop/tsconfig.json --noEmit`
Expected: exit 1 (`--noEmit` with diagnostics) with exactly one diagnostic, `src/bad.ts(1,14): error TS2322: Type 'string' is not assignable to type 'number'.` (the build compiler is TS 7; the fixture is later analysed by TS 5.9.3).

- [ ] **Step 3: Create the test helper**

`test/helpers/at.ts`:

```ts
import { readFileSync } from 'node:fs';
import { LineIndex, codeIdentifiers } from '../../src/core/position.js';

export type At = { file: string; line: number; text: string; occurrence?: number };

/**
 * The agent-facing position input for the `nth` appearance of `needle` in `file`. `needle` must
 * START at a code identifier (e.g. "greet('world')" addresses `greet`). `occurrence` is included
 * only when the token is not the first of its text on its line, exactly as a tool result would.
 */
export function at(file: string, needle: string, nth = 1): At {
  const text = readFileSync(file, 'utf8');
  const start = offsetOf(file, needle, nth);
  const index = new LineIndex(text);
  const tokens = codeIdentifiers(text);
  const tok = tokens.find((t) => t.start === start);
  if (!tok) throw new Error(`needle ${JSON.stringify(needle)} #${nth} does not start at a code identifier in ${file}`);
  const { line } = index.positionAt(start);
  const lineStart = index.lineStart(line);
  const occurrence = tokens.filter((t) => t.text === tok.text && t.start >= lineStart && t.start <= start).length;
  return { file, line, text: tok.text, ...(occurrence > 1 ? { occurrence } : {}) };
}

/** The 0-based offset of the `nth` appearance of `needle` in `file`. */
export function offsetOf(file: string, needle: string, nth = 1): number {
  const text = readFileSync(file, 'utf8');
  let from = -1;
  for (let i = 0; i < nth; i++) {
    from = text.indexOf(needle, from + 1);
    if (from < 0) throw new Error(`needle ${JSON.stringify(needle)} #${nth} not found in ${file}`);
  }
  return from;
}
```

- [ ] **Step 4: Write the failing tests**

`test/locate.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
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
    const preview = (await sup.request('ws_1', { kind: 'renamePreview', ...at(idx, 'greet'), newName: 'salute' })) as {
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
});
```

- [ ] **Step 5: Run and confirm failure**

Run: `npx vitest run test/locate.test.ts`
Expected: FAIL — `at` is undefined on results, items lack `line`/`character`/`src`, `SymbolNotOnLine` is not raised.

- [ ] **Step 6: Extend `src/worker/context.ts`**

Add imports:

```ts
import { LineIndex, codeIdentifiers, describeSpan, resolveToken, type Token } from '../core/position.js';
import type { RawHit } from '../core/results.js';
import { pathKey } from '../core/paths.js';
```

(`normalizePath` is already imported; extend that import to `{ normalizePath, pathKey }`.) Then add, and change `checkedPosition` to use `sourceOf`:

```ts
export function sourceOf(owner: ProjectHost, file: string): string {
  const sf = owner.getProgram().getSourceFile(file) as { text: string } | undefined;
  if (sf === undefined) {
    throw new SourceUnreadableError(`cannot read ${file}: project ${owner.node.path} lists it but no source text is available`);
  }
  return sf.text;
}

export function checkedPosition(owner: ProjectHost, file: string, raw: unknown): number {
  const len = sourceOf(owner, file).length;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > len) {
    throw new InvalidArgumentError(`position must be an integer offset in [0, ${len}] for ${file}; got ${String(raw)}`);
  }
  return raw;
}

export type Located = { position: number; at: { line: number; character: number }; occurrences?: number };

/**
 * Resolve the request's position against the OWNER's program text (one snapshot for the whole
 * request). Agents send `line` + `text` (+ `occurrence`); the worker-internal offset form
 * (`position`) stays for raw worker callers. `occurrences` is reported only when the agent did not
 * choose one and the token repeats on the line.
 */
export function locate(owner: ProjectHost, file: string, req: WorkerRequest): Located {
  const text = sourceOf(owner, file);
  const index = new LineIndex(text);
  if (req.line !== undefined) {
    if (typeof req.text !== 'string' || req.text.length === 0) {
      throw new InvalidArgumentError('`text` is required with `line`: the identifier on that line');
    }
    const r = resolveToken(index, {
      line: Number(req.line),
      text: req.text,
      occurrence: req.occurrence === undefined ? undefined : Number(req.occurrence),
    });
    return {
      position: r.offset,
      at: { line: r.line, character: r.character },
      ...(req.occurrence === undefined && r.occurrences > 1 ? { occurrences: r.occurrences } : {}),
    };
  }
  const position = checkedPosition(owner, file, req.position);
  return { position, at: index.positionAt(position) };
}

/**
 * One factory per request: builds `RawHit`s from compiler spans, caching each file's line index and
 * token list so a 500-hit answer lexes each file once.
 */
export function hitFactory(): (p: ProjectHost, fileName: string, start: number, length: number, w?: boolean) => RawHit {
  const cache = new Map<string, { index: LineIndex; tokens: Token[] }>();
  return (p, fileName, start, length, w) => {
    const file = normalizePath(fileName);
    const key = pathKey(file);
    let entry = cache.get(key);
    if (!entry) {
      const text = sourceOf(p, fileName);
      entry = { index: new LineIndex(text), tokens: codeIdentifiers(text) };
      cache.set(key, entry);
    }
    const d = describeSpan(entry.index, entry.tokens, start, length);
    return {
      file,
      start,
      length,
      line: d.line,
      character: d.character,
      text: d.text,
      src: entry.index.lineText(d.line).trim().slice(0, 160),
      ...(d.occ > 1 ? { occ: d.occ } : {}),
      ...(w ? { w: true as const } : {}),
    };
  };
}
```

Add `InvalidArgumentError, SourceUnreadableError` to the `request-errors` import if not already there.

- [ ] **Step 7: Use them in the handlers**

In `src/worker/handlers/navigation.ts`, import `hitFactory, locate, sourceOf` from `../context.js` and `LineIndex, codeIdentifiers, describeSpan` from `../../core/position.js`. Replace the three kinds:

```ts
  [
    'documentSymbols',
    (state, req) => {
      const file = normalizePath(String(req.file));
      const owner = ownerOf(state, file);
      const tree = owner.getLanguageService().getNavigationTree(file);
      const text = sourceOf(owner, file);
      const index = new LineIndex(text);
      const tokens = codeIdentifiers(text);
      const children = (tree?.childItems ?? []) as {
        text: string;
        kind: string;
        nameSpan?: { start: number; length: number };
        spans?: { start: number; length: number }[];
      }[];
      const symbols: { name: string; kind: string; start: number; line: number; text: string; occ?: number }[] = [];
      let importsOmitted = 0;
      for (const child of children) {
        // `alias` is the navigation tree's kind for an import/re-export BINDING (verified on 5.9.3),
        // not a declaration of this file: drop and count it once.
        if (child.kind === 'alias') {
          importsOmitted++;
          continue;
        }
        // nameSpan is the identifier itself; some items (e.g. `export default`) have none.
        const span = child.nameSpan ?? child.spans?.[0];
        const start = span?.start ?? 0;
        if (child.nameSpan) {
          const d = describeSpan(index, tokens, start, child.nameSpan.length);
          symbols.push({ name: child.text, kind: child.kind, start, line: d.line, text: d.text, ...(d.occ > 1 ? { occ: d.occ } : {}) });
        } else {
          symbols.push({ name: child.text, kind: child.kind, start, line: index.positionAt(start).line, text: child.text });
        }
      }
      // Cap AFTER filtering, so `total` is the true count of real declarations.
      const { items, ...capped } = capList(symbols, (req.cap as number | undefined) ?? USAGE_DEFAULT_CAP);
      return { symbols: items, importsOmitted, ...capped };
    },
  ],
  [
    'findReferences',
    (state, req) => {
      const file = normalizePath(String(req.file));
      const { projects: all } = refreshProjects(state);
      const owner = resolveIn(all, file);
      assertOwnerHealthy(state, owner);
      const loc = locate(owner, file, req);
      const seeing = projectsSeeing(healthy(state, all), file);
      const mk = hitFactory();
      const hits: RawHit[] = [];
      for (const p of seeing) {
        const raw = (p.getLanguageService().getReferencesAtPosition(file, loc.position) ?? []) as {
          fileName: string;
          textSpan: { start: number; length: number };
        }[];
        for (const r of raw) hits.push(mk(p, r.fileName, r.textSpan.start, r.textSpan.length));
      }
      const failed = failedOf(state);
      return {
        ...capHits(hits, req.cap as number | undefined),
        at: loc.at,
        ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
        projects: seeing.map((p) => p.node.path),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
  [
    'gotoDefinition',
    (state, req) => {
      const file = normalizePath(String(req.file));
      const owner = ownerOf(state, file);
      const loc = locate(owner, file, req);
      const mk = hitFactory();
      const hits = (owner.getLanguageService().getDefinitionAtPosition(file, loc.position) ?? []).map(
        (d: { fileName: string; textSpan: { start: number; length: number } }) =>
          mk(owner, d.fileName, d.textSpan.start, d.textSpan.length),
      );
      return {
        ...capHits(hits, req.cap as number | undefined),
        at: loc.at,
        ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
        project: owner.node.path,
      };
    },
  ],
```

Add `import { USAGE_DEFAULT_CAP, capHits, type RawHit } from '../../core/results.js';` and drop the now-unused `checkedPosition` import from `navigation.ts` (documentSymbols now defaults its cap to 100 too; the `capList` import stays for it). In `src/worker/handlers/edits.ts` replace `checkedPosition` with `locate`:

```ts
      const loc = locate(owner, file, req);
      const seeing = projectsSeeing(healthy(state, all), file);
      return await buildRenamePreview(
        mergedRenameLs(owner, seeing),
        state.ts,
        state.workspaceId,
        file,
        loc.position,
        // ...unchanged remaining arguments
```

(import `locate` instead of `checkedPosition`).

- [ ] **Step 8: Run typecheck and the full suite**

Run: `npm run typecheck && npx vitest run`
One existing assertion must change first: `capHits` returns `{items, total, omitted, truncated}` with no `cap`, so in `test/read-tools.test.ts` (`'find_references honours an explicit cap and reports the true total'`) delete the line `expect(r.cap).toBe(1);` (the other assertions there still hold).

Expected: PASS — the 7 new `locate` tests plus every existing test (offset requests still work; `items` still carry `file`/`start`/`length`).

- [ ] **Step 9: Commit**

```bash
git add src test
git commit -m "feat(worker): resolve line+text positions and return re-addressable hits"
```

---
### Task 7: Tool-layer shaping, `Runtime.query`, and the `document_symbols` / `goto_definition` migration

**Files:**
- Create: `src/tools/schema.ts`, `src/tools/shape.ts`
- Modify: `src/host/runtime.ts`, `src/tools/document-symbols.ts`, `src/tools/goto-definition.ts`, `test/mcp-e2e.test.ts`
- Test: `test/tool-shape.test.ts`, `test/tools-read.test.ts`

**Interfaces:**
- Consumes: `groupUsage`, `Capped`, `RawHit`, `FailedProject`, `Relativizer`, `UsageEnvelope` (Task 5); worker kinds from Task 6.
- Produces:
  - `Runtime.query<T>(kind, args: { workspaceId?: string; file?: string } & Record<string, unknown>): Promise<{ result: T; rootDir: string; file?: string }>` — resolves the workspace, turns a workspace-relative `file` into an absolute normalized one, calls the worker
  - `relativizer(rootDir): Relativizer`
  - `type RawUsage`, `type UsageResult`, `usageResult(raw: RawUsage, rootDir: string, queriedFile?: string): UsageResult`
  - `type RawSymbols`, `symbolsResult(raw, rootDir, queriedFile?)`
  - `tools/schema.ts`: `workspaceIdField`, `fileField`, `capField`, `positionFields` (zod fragments shared by every position tool)

- [ ] **Step 1: Write the failing unit tests for the shaping helpers**

`test/tool-shape.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { normalizePath } from '../src/core/paths.js';
import { relativizer, symbolsResult, usageResult } from '../src/tools/shape.js';
import type { RawHit } from '../src/core/results.js';

const root = resolve('test/fixtures/flat');
const inside = normalizePath(resolve('test/fixtures/flat/src/index.ts'));
const outside = normalizePath(resolve('test/fixtures/solution/src/app.ts'));

const rawHit = (file: string): RawHit => ({ file, start: 0, length: 5, line: 1, character: 1, text: 'greet', src: 'x' });

describe('relativizer', () => {
  it('turns an in-root file into a workspace-relative /-separated path', () => {
    expect(relativizer(root)(inside)).toEqual({ path: 'src/index.ts', external: false });
  });

  it('keeps an out-of-root file absolute and flags it external', () => {
    expect(relativizer(root)(outside)).toEqual({ path: outside, external: true });
  });

  it('accepts a backslash spelling of the same file', () => {
    expect(relativizer(root)(inside.replace(/\//g, '\\')).path).toBe('src/index.ts');
  });
});

describe('usageResult', () => {
  const raw = {
    items: [rawHit(inside), rawHit(outside)],
    total: 2,
    omitted: 0,
    truncated: false,
    at: { line: 1, character: 17 },
    projects: [normalizePath(resolve('test/fixtures/flat/tsconfig.json'))],
    failed: [{ project: normalizePath(resolve('test/fixtures/flat/tsconfig.c.json')), code: 'InvalidTsconfig', message: 'bad' }],
  };

  it('groups by relative path, lists external files, echoes `at`, and relativizes project paths', () => {
    const r = usageResult(raw, root);
    expect(Object.keys(r.results)).toEqual(['src/index.ts', outside]);
    expect(r.external).toEqual([outside]);
    expect(r.at).toEqual({ line: 1, character: 17 });
    expect(r.projects).toEqual(['tsconfig.json']);
    expect(r.failed![0]!.project).toBe('tsconfig.c.json');
  });

  it('flags a queried file that lies outside the workspace root, and only then', () => {
    expect(usageResult(raw, root, outside).queriedFileExternal).toBe(true);
    expect(usageResult(raw, root, inside)).not.toHaveProperty('queriedFileExternal');
  });

  it('a single-project answer (`project`) becomes a one-element `projects`', () => {
    const r = usageResult({ items: [rawHit(inside)], total: 1, omitted: 0, truncated: false, project: raw.projects[0]! }, root);
    expect(r.projects).toEqual(['tsconfig.json']);
  });
});

describe('symbolsResult', () => {
  it('drops the internal offset and keeps line/text/occ, flagging an external queried file', () => {
    const r = symbolsResult(
      {
        symbols: [{ name: 'greet', kind: 'function', start: 16, line: 1, text: 'greet' }, { name: 'a', kind: 'const', start: 40, line: 2, text: 'a', occ: 2 }],
        importsOmitted: 1,
        total: 2,
        omitted: 0,
        truncated: false,
      },
      root,
      outside,
    );
    expect(r.symbols).toEqual([
      { name: 'greet', kind: 'function', line: 1, text: 'greet' },
      { name: 'a', kind: 'const', line: 2, text: 'a', occ: 2 },
    ]);
    expect(r).toMatchObject({ importsOmitted: 1, total: 2, queriedFileExternal: true });
  });
});
```

- [ ] **Step 2: Write the failing tool-level tests**

`test/tools-read.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { WorkerRemoteError } from '../src/host/supervisor.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { documentSymbolsTool } from '../src/tools/document-symbols.js';
import { gotoDefinitionTool } from '../src/tools/goto-definition.js';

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
      'src/index.ts': [{ line: 1, text: 'greet', src: 'export function greet(who: string): string {' }],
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

  it('a workspace-relative file that no project owns is an attributed NoOwner error', async () => {
    const err = (await gotoDefinitionTool.run(rt, { file: 'src/missing.ts', line: 1, text: 'x' }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('NoOwner');
  });
});
```

- [ ] **Step 3: Run and confirm failure**

Run: `npx vitest run test/tool-shape.test.ts test/tools-read.test.ts`
Expected: FAIL — `../src/tools/shape.js` does not exist; the descriptors still take absolute `file` + `position`.

- [ ] **Step 4: Create `src/tools/schema.ts`**

```ts
import { z } from 'zod';

// zod fragments shared by every agent-facing position tool, so the schema an agent pays for in
// tools/list is stated once and identically.

export const workspaceIdField = z.string().optional().describe('Omit only when exactly one workspace is loaded.');

export const fileField = z.string().describe('Workspace-relative or absolute path of a source file owned by a loaded project.');

export const capField = z.number().int().min(1).optional().describe('Maximum hits returned (default 100). `total` is always the true count.');

export const positionFields = {
  file: fileField,
  line: z.number().int().min(1).describe('1-based line, as shown by Read/grep.'),
  text: z.string().min(1).describe('The identifier on that line (whole token; comments and strings are ignored).'),
  occurrence: z.number().int().min(1).optional().describe('Which match when `text` repeats on the line (default 1).'),
};
```

- [ ] **Step 5: Create `src/tools/shape.ts`**

```ts
import { PathEscapeError, assertWithinRoot, normalizePath } from '../core/paths.js';
import {
  groupUsage,
  type Capped,
  type FailedProject,
  type RawHit,
  type Relativizer,
  type UsageEnvelope,
} from '../core/results.js';

// Host-side shaping: turns the worker's raw answers into the agent-facing envelope. The worker
// holds the source text and returns absolute paths; only here is the workspace root known.

export function relativizer(rootDir: string): Relativizer {
  const root = normalizePath(rootDir);
  return (file) => {
    const f = normalizePath(file);
    try {
      assertWithinRoot(f, root);
    } catch (e) {
      // Reads are ANSWERED for files outside the root (a sibling-include is legitimate) but flagged.
      if (e instanceof PathEscapeError) return { path: f, external: true };
      throw e;
    }
    return { path: f.slice(root.length).replace(/^\/+/, ''), external: false };
  };
}

export type At = { line: number; character: number };

export type RawUsage = Capped<RawHit> & {
  at?: At;
  occurrences?: number;
  projects?: string[];
  project?: string;
  failed?: FailedProject[];
};

export type UsageResult = UsageEnvelope & { at?: At; occurrences?: number; queriedFileExternal?: true };

export function usageResult(raw: RawUsage, rootDir: string, queriedFile?: string): UsageResult {
  const rel = relativizer(rootDir);
  const projects = (raw.projects ?? (raw.project ? [raw.project] : undefined))?.map((p) => rel(p).path);
  const failed = raw.failed?.map((f) => ({ ...f, project: rel(f.project).path }));
  return {
    ...groupUsage(raw, { rel, projects, failed }),
    ...(raw.at ? { at: raw.at } : {}),
    ...(raw.occurrences ? { occurrences: raw.occurrences } : {}),
    ...(queriedFile !== undefined && rel(queriedFile).external ? { queriedFileExternal: true as const } : {}),
  };
}

export type RawSymbol = { name: string; kind: string; start: number; line: number; text: string; occ?: number };
export type RawSymbols = { symbols: RawSymbol[]; importsOmitted: number; total: number; omitted: number; truncated: boolean };

export function symbolsResult(raw: RawSymbols, rootDir: string, queriedFile?: string) {
  return {
    symbols: raw.symbols.map((s) => ({
      name: s.name,
      kind: s.kind,
      line: s.line,
      text: s.text,
      ...(s.occ !== undefined && s.occ > 1 ? { occ: s.occ } : {}),
    })),
    importsOmitted: raw.importsOmitted,
    total: raw.total,
    omitted: raw.omitted,
    truncated: raw.truncated,
    ...(queriedFile !== undefined && relativizer(rootDir)(queriedFile).external ? { queriedFileExternal: true as const } : {}),
  };
}
```

- [ ] **Step 6: Add `Runtime.query`** (in `src/host/runtime.ts`)

Change the imports to `import { isAbsolute, resolve } from 'node:path';` and `import { PathEscapeError, assertWithinRoot, normalizePath } from '../core/paths.js';`, then add next to `read`:

```ts
  /**
   * A read-only compiler question by AGENT-facing arguments: `file` may be workspace-relative
   * (resolved against the workspace root). Returns the worker's raw answer plus what the tool layer
   * needs to shape it. `read` (raw pass-through) stays for internal callers and tests.
   */
  async query<T>(
    kind: string,
    args: { workspaceId?: string; file?: string } & Record<string, unknown>,
  ): Promise<{ result: T; rootDir: string; file?: string }> {
    const { workspaceId, ...rest } = args;
    const entry = this.registry.resolve(workspaceId, { mutating: false });
    this.#requireRunning(entry);
    const file =
      typeof rest.file === 'string'
        ? normalizePath(isAbsolute(rest.file) ? rest.file : resolve(entry.rootDir, rest.file))
        : undefined;
    const result = await this.supervisor.request<T>(entry.id, { kind, ...rest, ...(file !== undefined ? { file } : {}) });
    return { result, rootDir: entry.rootDir, ...(file !== undefined ? { file } : {}) };
  }
```

- [ ] **Step 7: Migrate `src/tools/document-symbols.ts`**

```ts
import { capField, fileField, workspaceIdField } from './schema.js';
import { symbolsResult, type RawSymbols } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const documentSymbolsTool = {
  name: 'document_symbols',
  readOnly: true,
  description:
    'Top-level declarations of a file as {name, kind, line, text}, in source order; each is directly usable as a line+text position. Imports and re-exports are omitted and counted in importsOmitted. Capped (default 100): total is the true count.',
  workerKind: 'documentSymbols',
  inputSchema: { workspaceId: workspaceIdField, file: fileField, cap: capField },
  run: async (rt, args: { workspaceId?: string; file: string; cap?: number }) => {
    const { result, rootDir, file } = await rt.query<RawSymbols>('documentSymbols', args);
    return symbolsResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };
```

- [ ] **Step 8: Migrate `src/tools/goto-definition.ts`**

```ts
import { capField, positionFields, workspaceIdField } from './schema.js';
import { usageResult, type RawUsage } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const gotoDefinitionTool = {
  name: 'goto_definition',
  readOnly: true,
  description:
    'Definition location(s) of the symbol at file:line, addressed by its identifier `text`. Results are grouped by file as {line, text, src}; `at` echoes the resolved position. Files outside the workspace root are answered and listed in `external`.',
  workerKind: 'gotoDefinition',
  inputSchema: { workspaceId: workspaceIdField, ...positionFields, cap: capField },
  run: async (rt, args: { workspaceId?: string; file: string; line: number; text: string; occurrence?: number; cap?: number }) => {
    const { result, rootDir, file } = await rt.query<RawUsage>('gotoDefinition', args);
    return usageResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };
```

- [ ] **Step 9: Migrate the two `goto_definition` calls in `test/mcp-e2e.test.ts`**

Run `grep -n "goto_definition\|document_symbols" test/mcp-e2e.test.ts`. `document_symbols` calls keep working unchanged (absolute `file`, `symbols[].name`). Replace the one `goto_definition` call:

```ts
    const def = await call(client, 'goto_definition', { file, line: 4, text: 'greet' });
    expect(def.isError, def.text).toBe(false);
    expect(def.json.total).toBe(1);
    expect(def.json.results['src/index.ts']).toHaveLength(1);
```

(and delete the old `expect(def.json.items).toHaveLength(1);` line). If the grep shows any other `goto_definition` call passing `position`, convert it the same way.

- [ ] **Step 10: Run typecheck and the full suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS — new `tool-shape` (7) and `tools-read` (5) tests, the migrated e2e, and every worker-level test unchanged.

- [ ] **Step 11: Commit**

```bash
git add src test
git commit -m "feat(tools): agent-facing document_symbols and goto_definition (relative paths, line+text, grouped results)"
```

---

### Task 8: `find_references` migration and the `only` filter (classifier RED-FIRST)

**RED-FIRST.** The type-position classifier is branchy syntactic logic with edge cases. Verified on TypeScript 5.9.3 (2026-09-23): `getReferencesAtPosition` entries carry `isWriteAccess` (function declaration and initialized property: true; bare property declaration: false; assignment: true; read: false).

**Files:**
- Create: `src/compiler/reference-roles.ts`
- Modify: `src/worker/handlers/navigation.ts`, `src/tools/find-references.ts`, `test/mcp-e2e.test.ts`
- Test: `test/reference-roles.test.ts`, `test/find-references-only.test.ts`, `test/tools-read.test.ts` (append)

**Interfaces:**
- Consumes: `hitFactory`, `locate` (Task 6), `usageResult` (Task 7).
- Produces:
  - `isTypePosition(ts: Ts, sf: Node, start: number): boolean` — true when the identifier at `start` is a type usage: type annotation (parameter, return, property, variable), heritage (`extends`/`implements`), type argument, `new` expression, `as`/`satisfies`. Everything else is false (declaration, value use, import specifier, `typeof`, property access).
  - worker `findReferences` accepts `only?: 'writes' | 'type-positions'`; hits carry `w: true` on every write access
  - tool `find_references` input `only`

- [ ] **Step 1: Write the failing classifier tests**

`test/reference-roles.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { resolveTypeScript } from '../src/compiler/resolve-typescript.js';
import { isTypePosition } from '../src/compiler/reference-roles.js';

// The analysed compiler is loaded dynamically, exactly as the worker does.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ts = resolveTypeScript(resolve('test/fixtures/flat')).ts as any;

function classify(code: string): boolean {
  const sf = ts.createSourceFile('a.ts', code, ts.ScriptTarget.ES2022, true);
  return isTypePosition(ts, sf, code.indexOf('Base'));
}

describe('isTypePosition: the closed list of type usages', () => {
  it.each([
    ['a variable annotation', 'let x: Base;'],
    ['a return type', 'function f(): Base { return null as any; }'],
    ['a type argument', 'type A = Array<Base>;'],
    ['a class `extends`', 'class D extends Base {}'],
    ['a class `implements`', 'class D implements Base {}'],
    ['a `new` expression', 'const b = new Base();'],
    ['an `as` assertion', 'const b = x as Base;'],
    ['a `satisfies` check', 'const b = x satisfies Base;'],
    ['the right side of a qualified type name', 'let x: ns.Base;'],
    ['a `new` through a namespace', 'const b = new ns.Base();'],
  ])('is a type position: %s', (_label, code) => {
    expect(classify(code)).toBe(true);
  });

  it.each([
    ['the declaration itself', 'class Base {}'],
    ['a value use', 'Base.make();'],
    ['an import specifier', "import { Base } from './x';"],
    ['a `typeof` query', 'let t: typeof Base;'],
    ['a property access', 'const v = obj.Base;'],
  ])('is NOT a type position: %s', (_label, code) => {
    expect(classify(code)).toBe(false);
  });

  it('a position that is not an identifier is not a type position', () => {
    const code = 'let x: Base;';
    const sf = ts.createSourceFile('a.ts', code, ts.ScriptTarget.ES2022, true);
    expect(isTypePosition(ts, sf, code.indexOf(':'))).toBe(false);
  });
});
```

- [ ] **Step 2: Write the failing worker-level `only` tests**

`test/find-references-only.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { basename, resolve } from 'node:path';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';
import { at } from './helpers/at.js';

const oop = resolve('test/fixtures/oop/tsconfig.json');
const shapes = resolve('test/fixtures/oop/src/shapes.ts');
const use = resolve('test/fixtures/oop/src/use.ts');

let sup: Supervisor;
afterEach(() => sup?.killAll());

type Refs = { items: { file: string; line: number; w?: true }[]; total: number };
const where = (r: Refs) => r.items.map((i) => `${basename(i.file)}:${i.line}`).sort();

describe('find_references `only`', () => {
  it('flags write accesses with w:true, and only:"writes" keeps exactly those (initializer and assignment, not the read)', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', oop);
    const all = (await sup.request('ws_1', { kind: 'findReferences', ...at(shapes, 'name') })) as Refs;
    expect(all.total).toBe(3); // `name = 'base'`, `b.name = 'renamed'`, `const n = b.name`
    expect(all.items.filter((i) => i.w).length).toBe(2);
    const writes = (await sup.request('ws_1', { kind: 'findReferences', ...at(shapes, 'name'), only: 'writes' })) as Refs;
    expect(where(writes)).toEqual([`shapes.ts:${at(shapes, 'name').line}`, `use.ts:${at(use, 'name').line}`].sort());
    expect(writes.total).toBe(2);
  });

  it('only:"type-positions" keeps annotations, heritage and `new`, and drops the declaration and the import', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', oop);
    const r = (await sup.request('ws_1', { kind: 'findReferences', ...at(shapes, 'Base'), only: 'type-positions' })) as Refs;
    expect(where(r)).toEqual(
      [
        `shapes.ts:${at(shapes, 'Base', 2).line}`, // class Derived extends Base
        `use.ts:${at(use, 'Base', 2).line}`, // use(b: Base)
        `use.ts:${at(use, 'Base', 3).line}`, // new Base()
      ].sort(),
    );
    expect(r.total).toBe(3);
  });

  it('an unknown `only` is an InvalidArgument, not a silent unfiltered answer', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', oop);
    const err = (await sup
      .request('ws_1', { kind: 'findReferences', ...at(shapes, 'Base'), only: 'everything' })
      .catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('InvalidArgument');
  });
});
```

- [ ] **Step 3: Append the tool-level test**

Append to `test/tools-read.test.ts` (add `import { findReferencesTool } from '../src/tools/find-references.js';` at the top):

```ts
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
```

- [ ] **Step 4: Run and confirm failure**

Run: `npx vitest run test/reference-roles.test.ts test/find-references-only.test.ts test/tools-read.test.ts`
Expected: FAIL — `reference-roles.js` does not exist; `only` is ignored; `find_references` still takes `position`.

- [ ] **Step 5: Implement `src/compiler/reference-roles.ts`**

```ts
// Syntactic role of a reference. Works on the dynamically loaded compiler instance passed in (`ts`),
// never an import (decision 3), and uses the instance's own predicates, so no numeric SyntaxKind.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ts = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** The deepest AST node containing `pos`. (`ts.forEachChild` stops when its callback returns a truthy value: keep the callback body braced.) */
export function nodeAt(ts: Ts, sf: Node, pos: number): Node | undefined {
  let found: Node | undefined;
  const visit = (n: Node): void => {
    if (pos >= n.getStart(sf) && pos < n.end) {
      found = n;
      ts.forEachChild(n, visit);
    }
  };
  ts.forEachChild(sf, visit);
  return found;
}

/**
 * True when the identifier at `start` is a type USAGE: a type annotation (parameter, return,
 * property, variable), heritage (`extends` / `implements`), a type argument, a `new` expression, or
 * an `as` / `satisfies` target. Declarations, value uses, import specifiers, `typeof` queries and
 * property accesses are not (closed list; see the S1 design spec).
 */
export function isTypePosition(ts: Ts, sf: Node, start: number): boolean {
  let cur = nodeAt(ts, sf, start);
  if (!cur || !ts.isIdentifier(cur)) return false;
  // climb `ns.Base` (a qualified type name) and `ns.Base` (a property access used with `new`)
  for (;;) {
    const p = cur.parent;
    if (p && ts.isQualifiedName(p) && p.right === cur) cur = p;
    else if (p && ts.isPropertyAccessExpression(p) && p.name === cur) cur = p;
    else break;
  }
  const p = cur.parent;
  if (!p) return false;
  return ts.isTypeReferenceNode(p) || ts.isExpressionWithTypeArguments(p) || (ts.isNewExpression(p) && p.expression === cur);
}
```

- [ ] **Step 6: Add `only` and `w` to the worker `findReferences`** (in `src/worker/handlers/navigation.ts`)

Add `import { isTypePosition } from '../../compiler/reference-roles.js';` and `import { InvalidArgumentError } from '../../core/request-errors.js';`, then replace the loop body of `findReferences`:

```ts
      const only = req.only;
      if (only !== undefined && only !== 'writes' && only !== 'type-positions') {
        throw new InvalidArgumentError(`only must be "writes" or "type-positions"; got ${JSON.stringify(only)}`);
      }
      const loc = locate(owner, file, req);
      const seeing = projectsSeeing(healthy(state, all), file);
      const mk = hitFactory();
      const hits: RawHit[] = [];
      for (const p of seeing) {
        const raw = (p.getLanguageService().getReferencesAtPosition(file, loc.position) ?? []) as {
          fileName: string;
          textSpan: { start: number; length: number };
          isWriteAccess?: boolean;
        }[];
        for (const r of raw) {
          if (only === 'writes' && r.isWriteAccess !== true) continue;
          if (only === 'type-positions') {
            const sf = p.getProgram().getSourceFile(r.fileName);
            if (!sf || !isTypePosition(state.ts, sf, r.textSpan.start)) continue;
          }
          hits.push(mk(p, r.fileName, r.textSpan.start, r.textSpan.length, r.isWriteAccess === true));
        }
      }
```

(the `failed` / `capHits` return that follows is unchanged; move the `const loc = locate(...)` line so it comes after the `only` check as shown, and keep `assertOwnerHealthy` before it.)

- [ ] **Step 7: Migrate `src/tools/find-references.ts`**

```ts
import { z } from 'zod';
import { capField, positionFields, workspaceIdField } from './schema.js';
import { usageResult, type RawUsage } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const findReferencesTool = {
  name: 'find_references',
  readOnly: true,
  description:
    'References to the symbol at file:line (identifier `text`), searched across every project that can see the file. Grouped by file as {line, text, src}; w:true marks writes. `only`: "writes" keeps write accesses, "type-positions" keeps type usages (annotation, extends/implements, type argument, new, as/satisfies). `projects` lists projects consulted.',
  workerKind: 'findReferences',
  inputSchema: {
    workspaceId: workspaceIdField,
    ...positionFields,
    only: z.enum(['writes', 'type-positions']).optional().describe('Filter the references.'),
    cap: capField,
  },
  run: async (
    rt,
    args: { workspaceId?: string; file: string; line: number; text: string; occurrence?: number; only?: 'writes' | 'type-positions'; cap?: number },
  ) => {
    const { result, rootDir, file } = await rt.query<RawUsage>('findReferences', args);
    return usageResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };
```

- [ ] **Step 8: Migrate the `find_references` calls in `test/mcp-e2e.test.ts`**

Replace the two calls (keep the surrounding lines):

```ts
    const refs = await call(client, 'find_references', { file, line: 1, text: 'greet' });
    expect(refs.json.total).toBe(2);
    const capped = await call(client, 'find_references', { file, line: 1, text: 'greet', cap: 1 });
    expect(capped.json).toMatchObject({ truncated: true, total: 2, omitted: 1 });
```

Run `grep -n "find_references" test/mcp-e2e.test.ts` and convert any other call passing `position` the same way.

- [ ] **Step 9: Run typecheck and the full suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS — 16 classifier tests, 3 `only` tests, the 2 new tool-level tests, migrated e2e; worker-level tests unchanged (offset form and `items` fields still present).

- [ ] **Step 10: Commit**

```bash
git add src test
git commit -m "feat(tools): agent-facing find_references with only:writes|type-positions"
```

---

### Task 9: `rename_preview` migration (line+text input, workspace-relative file lists)

**Files:**
- Modify: `src/host/runtime.ts`, `src/tools/rename.ts`, `test/mcp-e2e.test.ts`
- Test: `test/tools-read.test.ts` (append)

**Interfaces:**
- Consumes: `positionFields`, `relativizer` (Tasks 7), worker `renamePreview` accepting `line`+`text` (Task 6).
- Produces:
  - `Runtime.renamePreview(args: { workspaceId?: string; file: string; newName: string; position?: number; line?: number; text?: string; occurrence?: number })` — `file` may be workspace-relative
  - `summarizePreview(p, opts: { cap?: number; diffLimit?: number; rel?: Relativizer })` — `files[].fileName` relativized when `rel` is given
  - tool `rename_preview` input `file`+`line`+`text`(+`occurrence`)+`newName`+`cap`+`diffLimit`

- [ ] **Step 1: Append the failing test**

Add to `test/tools-read.test.ts` (with `import { renamePreviewTool } from '../src/tools/rename.js';`):

```ts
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
      .run(rt, { file: 'src/index.ts', line: 2, text: 'return', newName: 'x' })
      .catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('NotRenameable');
  });
});
```

and add `import { readFileSync } from 'node:fs';` to the imports of that file.

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/tools-read.test.ts`
Expected: FAIL — `rename_preview` still requires `position`; file names are absolute.

- [ ] **Step 3: Update `Runtime.renamePreview`** (in `src/host/runtime.ts`)

```ts
  async renamePreview(args: {
    workspaceId?: string;
    file: string;
    newName: string;
    position?: number;
    line?: number;
    text?: string;
    occurrence?: number;
  }): Promise<EditPreview> {
    const { workspaceId, ...rest } = args;
    const entry = this.registry.resolve(workspaceId, { mutating: false });
    this.#requireRunning(entry);
    // `file` may be workspace-relative (agent input); the worker only ever sees absolute paths.
    const file = normalizePath(isAbsolute(rest.file) ? rest.file : resolve(entry.rootDir, rest.file));
    const preview = await this.supervisor.request<EditPreview>(entry.id, { kind: 'renamePreview', ...rest, file });
```

(the rest of the method — the outside-root check and `stagePreview` — is unchanged.)

- [ ] **Step 4: Migrate `src/tools/rename.ts`**

Replace `RenameArgs`, extend `summarizePreview`, and replace `renamePreviewTool`:

```ts
import { z } from 'zod';
import { capList } from '../core/caps.js';
import type { Relativizer } from '../core/results.js';
import type { EditPreview } from '../core/types.js';
import { positionFields, workspaceIdField } from './schema.js';
import { relativizer } from './shape.js';
import type { ToolDescriptor } from './types.js';

export type RenameArgs = { file: string; line: number; text: string; occurrence?: number; newName: string };
```

In `summarizePreview` change the signature and the per-file mapping:

```ts
export function summarizePreview(
  p: EditPreview,
  opts: { cap?: number; diffLimit?: number; rel?: Relativizer } = {},
): RenamePreviewSummary {
  const limit = opts.diffLimit ?? DEFAULT_DIFF_LIMIT;
  if (!Number.isInteger(limit) || limit < 0) throw new Error('diffLimit must be a non-negative integer');
  const perFile = p.fileChanges.map((fc) => ({
    fileName: opts.rel ? opts.rel(fc.fileName).path : fc.fileName,
    changes: fc.textChanges.length,
  }));
```

(the remainder of the function is unchanged.) Replace the tool:

```ts
export const renamePreviewTool = {
  name: 'rename_preview',
  readOnly: true,
  description:
    'Compute a rename of the identifier at file:line (`text`) without writing. Returns an editId plus a SUMMARY: true file/location totals, the first files (workspace-relative, cap default 50), the start of the unified diff (diffLimit chars, default 20000) and the pre-existing diagnostic count. The full edit stays staged: rename_apply applies every file regardless of the caps.',
  workerKind: 'renamePreview',
  inputSchema: {
    workspaceId: workspaceIdField,
    ...positionFields,
    newName: z.string().describe('The new identifier.'),
    cap: z.number().int().min(1).optional().describe('Maximum files listed in the summary (default 50). Does not limit what apply writes.'),
    diffLimit: z.number().int().min(0).optional().describe('Maximum diff characters returned (default 20000). Does not limit what apply writes.'),
  },
  run: async (rt, args: { workspaceId?: string; cap?: number; diffLimit?: number } & RenameArgs) => {
    const { cap, diffLimit, ...rename } = args;
    const preview = await rt.renamePreview(rename);
    return summarizePreview(preview, { cap, diffLimit, rel: relativizer(rt.registry.resolve(args.workspaceId, { mutating: false }).rootDir) });
  },
} satisfies ToolDescriptor & { workerKind: string };
```

- [ ] **Step 5: Migrate the `rename_preview` call in `test/mcp-e2e.test.ts`**

```ts
    const preview = await call(client, 'rename_preview', { file, line: 1, text: 'greet', newName: 'salute' });
```

and change the file-list assertion to the relative name:

```ts
    expect(preview.json.files).toEqual([{ fileName: 'src/index.ts', changes: 2 }]);
```

Delete the now-unused `const text = original.toString('utf8');` line if nothing else in that test reads `text`.

`test/mcp-e2e.test.ts` has a SECOND `rename_preview` call, in the `TS_MCP_READONLY=1` test (near line 206), passing `position: readFileSync(file, 'utf8').indexOf('greet')`; it now fails input validation. Convert it to `{ file, line: 1, text: 'greet', newName: 'salute' }`. Run `grep -n "rename_preview" test/mcp-e2e.test.ts` to confirm no call still passes `position`.

- [ ] **Step 6: Migrate `test/rename-summary.test.ts`, then run typecheck and the full suite**

That file drives `renamePreviewTool.run` directly and breaks in three places:
- its `preview()` helper passes `position: pos()`; change it to `line: 1, text: 'greet'` (with the new `RenameArgs` this is a compile error otherwise);
- the test asserting the descriptor's input keys expects `'position'`; change that expectation to `['workspaceId', 'file', 'line', 'text', 'newName', 'cap', 'diffLimit']` (add `'occurrence'` if the assertion lists the full key set, since `positionFields` includes it);
- the test comparing the tool's `files[].fileName` to `full.affectedFiles` now sees workspace-relative names: replace the comparison with `const relative = (f: string) => normalizePath(f).slice(normalizePath(root).length + 1);` and `expect(files.sort()).toEqual(full.affectedFiles.map(relative).sort())`.

Run: `npm run typecheck && npx vitest run`
Expected: PASS — `rename.test.ts`, `rename-containment.test.ts` and `cross-project-refs.test.ts` (which use `Runtime.renamePreview` with absolute `file` + `position`) are unchanged; the 2 new tests, the migrated `rename-summary` and the migrated e2e pass.

- [ ] **Step 7: Commit**

```bash
git add src test
git commit -m "feat(tools): agent-facing rename_preview (line+text input, relative file lists)"
```

---
### Task 10: Shared query helpers and `find_implementations`

Verified on TypeScript 5.6.3, 5.9.3 and 6.0.3 (2026-09-23): `getImplementationAtPosition` on a class returns the class itself plus all transitive subclasses; on an interface it returns implementing classes, extending interfaces **and** contextually-typed `new` expressions (e.g. `[new Base()]`, which is not a declaration); on an overridden method it returns the base and the overrides; on a keyword inside a body (e.g. `return`) it returns `undefined`. NOTE: a declaration-level modifier keyword such as `export` resolves to its declaration (rehearsal: `export`/`interface`/`class`/`implements` return the declaration's results), so tests below use `return` as the "nothing here" position.

**Files:**
- Create: `src/worker/handlers/queries.ts`, `src/tools/find-implementations.ts`, `test/helpers/tool-names.ts`, `test/navigation-tools.test.ts`, `test/tools-navigation.test.ts`
- Modify: `src/core/position.ts`, `src/core/results.ts`, `src/worker/handlers/navigation.ts`, `src/tools/catalog.ts`, `test/position.test.ts`, `test/results.test.ts`, `test/registration.test.ts`, `test/mcp-e2e.test.ts`, `test/handler-registry.test.ts`, `test/tools-read.test.ts`
- Test: as above

**Interfaces:**
- Consumes: `locate`, `hitFactory`, `ownerOf`, `refreshProjects`, `healthy`, `assertOwnerHealthy`, `failedOf` (Tasks 3, 6); `capHits` (Task 5).
- Produces:
  - `type Span = { fileName: string; textSpan: { start: number; length: number }; isWriteAccess?: boolean; kind?: string }`
  - `usageQuery(state, req, ask: (p: ProjectHost, file: string, position: number) => Span[], opts?: { keep?: (span, hit, p) => boolean; skipSelf?: boolean }): UsageRaw` — answered by every healthy project that sees the file
  - `ownerQuery(state, req, ask: (owner: ProjectHost, file: string, position: number) => Span[], opts?: { keep?; skipSelf? }): UsageRaw` — owner only
  - `isIdentifierText(s: string): boolean` (`core/position.ts`)
  - `RawHit.kind?: string` and `Hit.kind?: string` (present only when the compiler reports one)
  - worker kind `findImplementations`; tool `find_implementations`
  - `test/helpers/tool-names.ts`: `EXPECTED_TOOLS` (sorted) and `WRITERS`

- [ ] **Step 1: Write the failing pure tests**

Append to `test/position.test.ts` (add `isIdentifierText` to its import from `../src/core/position.js`):

```ts
describe('isIdentifierText', () => {
  it('accepts identifiers, $ and _ names and #private names', () => {
    for (const s of ['greet', '$x', '_y', '#p', 'a1', 'é']) expect(isIdentifierText(s), s).toBe(true);
  });

  it('rejects anything that is not a single identifier (an expression span, punctuation, empty)', () => {
    for (const s of ['', 'new Base()', '.b', 'a b', '1a', 'a-b']) expect(isIdentifierText(s), s).toBe(false);
  });
});
```

Append to `test/results.test.ts`:

```ts
describe('kind', () => {
  it('is emitted on a hit only when the compiler reported one', () => {
    const env = shapeUsage([hit('/r/a.ts', 1, { kind: 'class' }), hit('/r/a.ts', 9)], { rel });
    expect(env.results['a.ts']![0]).toMatchObject({ kind: 'class' });
    expect(env.results['a.ts']![1]).not.toHaveProperty('kind');
  });
});
```

- [ ] **Step 2: Write the failing worker-level tests**

`test/navigation-tools.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { basename, resolve } from 'node:path';
import { Supervisor } from '../src/host/supervisor.js';
import { at } from './helpers/at.js';

const oop = resolve('test/fixtures/oop/tsconfig.json');
const shapes = resolve('test/fixtures/oop/src/shapes.ts');

let sup: Supervisor;
afterEach(() => sup?.killAll());

type Item = { file: string; line: number; text: string; kind?: string };
type Hits = { items: Item[]; total: number };
const where = (h: Hits) => h.items.map((i) => `${basename(i.file)}:${i.line}`).sort();
async function ask(kind: string, extra: Record<string, unknown>): Promise<Hits> {
  sup ??= new Supervisor();
  if (!sup.has('ws_1')) await sup.spawn('ws_1', oop);
  return (await sup.request('ws_1', { kind, ...extra })) as Hits;
}

describe('findImplementations', () => {
  it('an interface: implementing classes, transitively, and NOT the contextually-typed `new` expression', async () => {
    const r = await ask('findImplementations', at(shapes, 'Shape'));
    expect(where(r)).toEqual(
      [`shapes.ts:${at(shapes, 'Base').line}`, `shapes.ts:${at(shapes, 'Derived').line}`, `shapes.ts:${at(shapes, 'Leaf').line}`].sort(),
    );
    expect(r.total).toBe(3);
    expect(r.items.every((i) => i.kind === 'class')).toBe(true);
  });

  it('an overridden method: the overrides, without the queried declaration itself', async () => {
    const r = await ask('findImplementations', at(shapes, 'greet'));
    expect(where(r)).toEqual([`shapes.ts:${at(shapes, 'greet', 2).line}`]);
  });

  it('a class: its transitive subclasses, not itself', async () => {
    const r = await ask('findImplementations', at(shapes, 'Base'));
    expect(where(r)).toEqual([`shapes.ts:${at(shapes, 'Derived').line}`, `shapes.ts:${at(shapes, 'Leaf').line}`].sort());
  });

  it('an abstract class: the concrete subclass', async () => {
    const r = await ask('findImplementations', at(shapes, 'Abs'));
    expect(where(r)).toEqual([`shapes.ts:${at(shapes, 'Impl').line}`]);
  });

  it('a keyword has nothing to implement: an empty answer, not an error', async () => {
    const r = await ask('findImplementations', at(shapes, 'return'));
    expect(r.total).toBe(0);
    expect(r.items).toEqual([]);
  });
});
```

`test/tools-navigation.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { findImplementationsTool } from '../src/tools/find-implementations.js';
import { at } from './helpers/at.js';

// The oop fixture is read in place (read tools write nothing), through the registered descriptors.
const oopTsconfig = resolve('test/fixtures/oop/tsconfig.json');
const shapes = resolve('test/fixtures/oop/src/shapes.ts');

let rt: Runtime;
beforeEach(async () => {
  rt = new Runtime(createApplyIo);
  await rt.load(oopTsconfig);
});
afterEach(() => rt.dispose());

type Grouped = {
  results: Record<string, { line: number; text: string; src: string; kind?: string }[]>;
  total: number;
  projects?: string[];
};

describe('find_implementations (agent-facing)', () => {
  it('answers grouped by relative file with the compiler kind on each hit, and the projects consulted', async () => {
    const a = at(shapes, 'Shape');
    const r = (await findImplementationsTool.run(rt, { file: 'src/shapes.ts', line: a.line, text: a.text })) as Grouped;
    expect(Object.keys(r.results)).toEqual(['src/shapes.ts']);
    expect(r.results['src/shapes.ts']!.map((h) => h.text)).toEqual(['Base', 'Derived', 'Leaf']);
    expect(r.results['src/shapes.ts']![0]).toMatchObject({ kind: 'class', src: 'export class Base implements Shape {' });
    expect(r.total).toBe(3);
    expect(r.projects).toEqual(['tsconfig.json']);
  });
});
```

- [ ] **Step 3: Run and confirm failure**

Run: `npx vitest run test/position.test.ts test/results.test.ts test/navigation-tools.test.ts test/tools-navigation.test.ts`
Expected: FAIL — `isIdentifierText` and `kind` do not exist; `findImplementations` is an unknown request kind; the tool module does not exist.

- [ ] **Step 4: Add `isIdentifierText` to `src/core/position.ts`**

```ts
/** True when `s` is exactly one identifier, keyword or `#private` name (no spaces, punctuation or expression). */
export function isIdentifierText(s: string): boolean {
  return /^#?[A-Za-z_$\u0080-\uffff][A-Za-z0-9_$\u0080-\uffff]*$/.test(s);
}
```

- [ ] **Step 5: Carry `kind` through `src/core/results.ts`**

Add `kind?: string;` to `RawHit` (after `occ`) and to `Hit`, and change `toHit`:

```ts
function toHit(h: RawHit): Hit {
  return {
    line: h.line,
    text: h.text,
    src: h.src,
    ...(h.kind ? { kind: h.kind } : {}),
    ...(h.occ !== undefined && h.occ > 1 ? { occ: h.occ } : {}),
    ...(h.w ? { w: true as const } : {}),
  };
}
```

- [ ] **Step 6: Create `src/worker/handlers/queries.ts`**

```ts
import type { ProjectHost } from '../../compiler/project.js';
import { projectsSeeing } from '../../compiler/project.js';
import { normalizePath, pathKey } from '../../core/paths.js';
import { capHits, type FailedProject, type RawHit } from '../../core/results.js';
import {
  assertOwnerHealthy,
  failedOf,
  healthy,
  hitFactory,
  locate,
  ownerOf,
  refreshProjects,
  resolveIn,
  type WorkerRequest,
  type WorkerState,
} from '../context.js';

/** A compiler span. `kind` is the ScriptElementKind, present on definition/implementation locations. */
export type Span = {
  fileName: string;
  textSpan: { start: number; length: number };
  isWriteAccess?: boolean;
  kind?: string;
};

type Keep = (span: Span, hit: RawHit, p: ProjectHost) => boolean;
export type QueryOpts = { keep?: Keep; skipSelf?: boolean };

export type UsageRaw = ReturnType<typeof capHits> & {
  at: { line: number; character: number };
  occurrences?: number;
  projects?: string[];
  project?: string;
  failed?: FailedProject[];
};

function isSelf(file: string, position: number, span: Span): boolean {
  return (
    pathKey(normalizePath(span.fileName)) === pathKey(file) &&
    position >= span.textSpan.start &&
    position <= span.textSpan.start + span.textSpan.length
  );
}

function collect(
  p: ProjectHost,
  spans: Span[],
  file: string,
  position: number,
  mk: ReturnType<typeof hitFactory>,
  opts: QueryOpts,
  into: RawHit[],
): void {
  for (const span of spans) {
    if (opts.skipSelf && isSelf(file, position, span)) continue;
    const hit: RawHit = {
      ...mk(p, span.fileName, span.textSpan.start, span.textSpan.length, span.isWriteAccess === true),
      ...(span.kind ? { kind: span.kind } : {}),
    };
    if (opts.keep && !opts.keep(span, hit, p)) continue;
    into.push(hit);
  }
}

/**
 * A USAGE-style question ("who uses / implements / derives from this?"): answered by EVERY healthy
 * project that can see the file, deduped and capped (`capHits`). A broken sibling is reported in
 * `failed`; a broken OWNER is an error (Task 3 policy).
 */
export function usageQuery(
  state: WorkerState,
  req: WorkerRequest,
  ask: (p: ProjectHost, file: string, position: number) => Span[],
  opts: QueryOpts = {},
): UsageRaw {
  const file = normalizePath(String(req.file));
  const { projects: all } = refreshProjects(state);
  const owner = resolveIn(all, file);
  assertOwnerHealthy(state, owner);
  const loc = locate(owner, file, req);
  const seeing = projectsSeeing(healthy(state, all), file);
  const mk = hitFactory();
  const hits: RawHit[] = [];
  for (const p of seeing) collect(p, ask(p, file, loc.position), file, loc.position, mk, opts, hits);
  const failed = failedOf(state);
  return {
    ...capHits(hits, req.cap as number | undefined),
    at: loc.at,
    ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
    projects: seeing.map((p) => p.node.path),
    ...(failed.length > 0 ? { failed } : {}),
  };
}

/** A symbol-PROPERTY question ("where is this defined? what type is it?"): answered by the OWNER only. */
export function ownerQuery(
  state: WorkerState,
  req: WorkerRequest,
  ask: (owner: ProjectHost, file: string, position: number) => Span[],
  opts: QueryOpts = {},
): UsageRaw {
  const file = normalizePath(String(req.file));
  const owner = ownerOf(state, file);
  const loc = locate(owner, file, req);
  const mk = hitFactory();
  const hits: RawHit[] = [];
  collect(owner, ask(owner, file, loc.position), file, loc.position, mk, opts, hits);
  return {
    ...capHits(hits, req.cap as number | undefined),
    at: loc.at,
    ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
    project: owner.node.path,
  };
}
```

- [ ] **Step 7: Put the shipped kinds on the helpers and add `findImplementations`** (`src/worker/handlers/navigation.ts`)

Replace the imports with what remains needed and rewrite `findReferences` and `gotoDefinition`; keep `documentSymbols` exactly as it is after Task 6. The imports become:

```ts
import { isTypePosition } from '../../compiler/reference-roles.js';
import { capList } from '../../core/caps.js';
import { normalizePath } from '../../core/paths.js';
import { LineIndex, codeIdentifiers, describeSpan, isIdentifierText } from '../../core/position.js';
import { InvalidArgumentError } from '../../core/request-errors.js';
import { USAGE_DEFAULT_CAP } from '../../core/results.js';
import { ownerOf, sourceOf, type Handler } from '../context.js';
import { ownerQuery, usageQuery } from './queries.js';
```

and the two kinds plus the new one:

```ts
  [
    'findReferences',
    (state, req) => {
      const only = req.only;
      if (only !== undefined && only !== 'writes' && only !== 'type-positions') {
        throw new InvalidArgumentError(`only must be "writes" or "type-positions"; got ${JSON.stringify(only)}`);
      }
      return usageQuery(state, req, (p, file, position) => p.getLanguageService().getReferencesAtPosition(file, position) ?? [], {
        keep: (span, _hit, p) => {
          if (only === 'writes') return span.isWriteAccess === true;
          if (only === 'type-positions') {
            const sf = p.getProgram().getSourceFile(span.fileName);
            return !!sf && isTypePosition(state.ts, sf, span.textSpan.start);
          }
          return true;
        },
      });
    },
  ],
  [
    'gotoDefinition',
    (state, req) => ownerQuery(state, req, (owner, file, position) => owner.getLanguageService().getDefinitionAtPosition(file, position) ?? []),
  ],
  [
    'findImplementations',
    (state, req) =>
      usageQuery(state, req, (p, file, position) => p.getLanguageService().getImplementationAtPosition(file, position) ?? [], {
        skipSelf: true,
        // an interface also yields contextually-typed expressions (`[new Base()]`): keep declarations only
        keep: (_span, hit) => isIdentifierText(hit.text),
      }),
  ],
```

(`ownerOf`, `sourceOf`, `capList`, `LineIndex`, `codeIdentifiers`, `describeSpan`, `USAGE_DEFAULT_CAP` stay because `documentSymbols` uses them; drop any import that typecheck reports unused.) Because definition locations carry `kind`, `goto_definition` hits now include it: in `test/tools-read.test.ts` change the expected definition hit to `{ line: 1, text: 'greet', src: 'export function greet(who: string): string {', kind: 'function' }`.

- [ ] **Step 8: Create `src/tools/find-implementations.ts`**

```ts
import { capField, positionFields, workspaceIdField } from './schema.js';
import { usageResult, type RawUsage } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const findImplementationsTool = {
  name: 'find_implementations',
  readOnly: true,
  description:
    'Implementations of the interface, abstract member, class or method at file:line (`text`): implementing/extending classes, extending interfaces and overriding members, searched across every project that sees the file. The queried declaration and non-declaration hits are excluded. Grouped by file as {line, text, src, kind}.',
  workerKind: 'findImplementations',
  inputSchema: { workspaceId: workspaceIdField, ...positionFields, cap: capField },
  run: async (rt, args: { workspaceId?: string; file: string; line: number; text: string; occurrence?: number; cap?: number }) => {
    const { result, rootDir, file } = await rt.query<RawUsage>('findImplementations', args);
    return usageResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };
```

- [ ] **Step 9: Register the tool and centralize the expected tool list**

In `src/tools/catalog.ts` import `findImplementationsTool` and add it to `SPINE_TOOLS` (after `gotoDefinitionTool`). Create `test/helpers/tool-names.ts`:

```ts
// The exact registered surface. Every task that adds a tool appends its name here (alphabetical);
// registration.test.ts and mcp-e2e.test.ts both assert against this one list.
export const EXPECTED_TOOLS = [
  'apply_with_verify',
  'document_symbols',
  'find_implementations',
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
].sort();

export const WRITERS = ['apply_with_verify', 'rename_apply', 'revert_apply_by_sequence', 'revert_last_apply'];
```

In `test/registration.test.ts` replace the inline expected array in `'registers exactly the spine surface'` with `expect(listTools().map((t) => t.name).sort()).toEqual(EXPECTED_TOOLS);`, replace its local `WRITERS` constant with the import (`import { EXPECTED_TOOLS, WRITERS } from './helpers/tool-names.js';`). In `test/mcp-e2e.test.ts` replace the inline list in the first test with `expect(Object.keys(byName).sort()).toEqual(EXPECTED_TOOLS);` (same import) and use `WRITERS` for the writer check there.

In `test/handler-registry.test.ts` change the expectation to:

```ts
    expect(registeredKinds()).toEqual(['documentSymbols', 'findImplementations', 'findReferences', 'gotoDefinition', 'renamePreview']);
```

- [ ] **Step 10: Run typecheck and the full suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS — 5 new worker tests, 1 tool-level test, the pure tests, and every existing test (references and definitions behave as before, definition hits gain `kind`).

- [ ] **Step 11: Commit**

```bash
git add src test
git commit -m "feat(tools): find_implementations, and shared owner/usage query helpers"
```

---

### Task 11: `goto_type_definition` and `symbol_info`

Verified on all three TypeScript versions (2026-09-23): the type checker gives every call signature of a symbol's type (`getSignaturesOfType(type, ts.SignatureKind.Call)`, overloads included) and, for a class, its construct signatures; `getQuickInfoAtPosition` returns `undefined` on a keyword. `getSignatureHelpItems` only answers inside call parentheses, so signatures come from the checker instead.

**Files:**
- Create: `src/worker/handlers/symbols.ts`, `src/tools/goto-type-definition.ts`, `src/tools/symbol-info.ts`
- Modify: `src/core/request-errors.ts`, `src/core/error-codes.ts`, `src/compiler/reference-roles.ts` (export `nodeAt`), `src/worker/handlers/navigation.ts`, `src/worker/handlers.ts`, `src/tools/shape.ts`, `src/tools/catalog.ts`, `test/helpers/tool-names.ts`, `test/handler-registry.test.ts`
- Test: `test/navigation-tools.test.ts` (append), `test/tools-navigation.test.ts` (append)

**Interfaces:**
- Consumes: `ownerQuery` (Task 10), `locate`, `hitFactory`, `ownerOf` (Tasks 3, 6).
- Produces:
  - `class NoSymbolError extends Error` (code `NoSymbol`): quick info found nothing at the position
  - `nodeAt(ts, sf, pos): Node | undefined` from `compiler/reference-roles.ts` (exported since Task 8)
  - worker kinds `gotoTypeDefinition` (usage-shaped, owner only) and `symbolInfo` → `{ at, occurrences?, name, kind, type, signatures: string[], doc: string, declaredAt?: RawHit, project }`
  - `symbolInfoResult(raw, rootDir, queriedFile?)` in `tools/shape.ts`
  - tools `goto_type_definition`, `symbol_info`

- [ ] **Step 1: Append the failing worker-level tests**

Append to `test/navigation-tools.test.ts` (add `import { WorkerRemoteError } from '../src/host/supervisor.js';` if not present, and `const use = resolve('test/fixtures/oop/src/use.ts');`):

```ts
type Info = {
  at: { line: number; character: number };
  name: string;
  kind: string;
  type: string;
  signatures: string[];
  doc: string;
  declaredAt?: { file: string; line: number; text: string };
};
const info = async (extra: Record<string, unknown>) => (await ask('symbolInfo', extra)) as unknown as Info;

describe('gotoTypeDefinition', () => {
  it('goes from a value to the declaration of its TYPE (a parameter `b: Base` → class Base)', async () => {
    const r = await ask('gotoTypeDefinition', at(use, 'b: Base'));
    expect(where(r)).toEqual([`shapes.ts:${at(shapes, 'Base').line}`]);
  });

  it('a keyword has no type definition: an empty answer', async () => {
    const r = await ask('gotoTypeDefinition', at(shapes, 'return'));
    expect(r.total).toBe(0);
  });
});

describe('symbolInfo', () => {
  it('a method: kind, type, call signatures, and where it is declared', async () => {
    const r = await info(at(use, 'greet'));
    expect(r).toMatchObject({ name: 'greet', kind: 'method', type: '() => string', signatures: ['(): string'], doc: '' });
    expect(r.declaredAt).toMatchObject({ text: 'greet', line: at(shapes, 'greet').line });
    expect(r.declaredAt!.file.replace(/\\/g, '/')).toMatch(/oop\/src\/shapes\.ts$/);
  });

  it('a class: its construct signatures stand in for call signatures', async () => {
    const r = await info(at(shapes, 'Base')); // the class declaration itself (in use.ts every `Base` is an import alias)
    expect(r).toMatchObject({ name: 'Base', kind: 'class', type: 'typeof Base', signatures: ['(): Base'] });
  });

  it('a plain value has a type and no signatures', async () => {
    const r = await info(at(use, 'n: string'));
    expect(r).toMatchObject({ name: 'n', kind: 'const', type: 'string', signatures: [] });
  });

  it('echoes where the position landed', async () => {
    const r = await info(at(use, 'greet'));
    expect(r.at.line).toBe(at(use, 'greet').line);
  });

  it('a keyword is a NoSymbol error with a hint, not an empty object', async () => {
    const err = (await ask('symbolInfo', at(shapes, 'export')).catch((e: unknown) => e)) as unknown as WorkerRemoteError;
    expect(err.code).toBe('NoSymbol');
    expect(err.message).toMatch(/no symbol/i);
  });
});
```

- [ ] **Step 2: Append the failing tool-level tests**

Append to `test/tools-navigation.test.ts` (add imports `gotoTypeDefinitionTool` from `../src/tools/goto-type-definition.js` and `symbolInfoTool` from `../src/tools/symbol-info.js`, and `const use = resolve('test/fixtures/oop/src/use.ts');`):

```ts
describe('goto_type_definition (agent-facing)', () => {
  it('answers grouped by relative file, like goto_definition', async () => {
    const a = at(use, 'b: Base');
    const r = (await gotoTypeDefinitionTool.run(rt, { file: 'src/use.ts', line: a.line, text: a.text })) as Grouped;
    expect(Object.keys(r.results)).toEqual(['src/shapes.ts']);
    expect(r.results['src/shapes.ts']![0]).toMatchObject({ text: 'Base', kind: 'class' });
  });
});

describe('symbol_info (agent-facing)', () => {
  it('one call answers "what is this": relative declaredAt, compact, no empty fields', async () => {
    const a = at(use, 'greet');
    const r = (await symbolInfoTool.run(rt, { file: 'src/use.ts', line: a.line, text: a.text })) as Record<string, unknown>;
    expect(r).toMatchObject({
      name: 'greet',
      kind: 'method',
      type: '() => string',
      signatures: ['(): string'],
      declaredAt: { file: 'src/shapes.ts', text: 'greet' },
    });
    expect(r).not.toHaveProperty('doc'); // empty documentation is omitted
    expect(r).not.toHaveProperty('queriedFileExternal');
  });

  it('a value without signatures omits the field', async () => {
    const a = at(use, 'n: string');
    const r = (await symbolInfoTool.run(rt, { file: 'src/use.ts', line: a.line, text: a.text })) as Record<string, unknown>;
    expect(r).not.toHaveProperty('signatures');
  });
});
```

- [ ] **Step 3: Run and confirm failure**

Run: `npx vitest run test/navigation-tools.test.ts test/tools-navigation.test.ts`
Expected: FAIL — unknown request kinds `gotoTypeDefinition` / `symbolInfo`; the tool modules do not exist.

- [ ] **Step 4: Add `NoSymbolError` and its code**

Append to `src/core/request-errors.ts`:

```ts
/** The compiler has nothing to say about the position (a keyword, punctuation, whitespace). */
export class NoSymbolError extends Error {
  constructor(file: string, line: number, text: string) {
    super(`no symbol at ${file}:${line} "${text}": it is a keyword or has no declaration; address an identifier`);
    this.name = 'NoSymbolError';
  }
}
```

In `src/core/error-codes.ts` add `| 'NoSymbol'` to the union and `NoSymbolError: 'NoSymbol', // core/request-errors.ts` to the map.

- [ ] **Step 5: Add `gotoTypeDefinition` to `navigation.ts`**

```ts
  [
    'gotoTypeDefinition',
    (state, req) =>
      ownerQuery(state, req, (owner, file, position) => owner.getLanguageService().getTypeDefinitionAtPosition(file, position) ?? []),
  ],
```

- [ ] **Step 6: Create `src/worker/handlers/symbols.ts`**

```ts
import { nodeAt } from '../../compiler/reference-roles.js';
import { normalizePath } from '../../core/paths.js';
import { NoSymbolError } from '../../core/request-errors.js';
import { hitFactory, locate, ownerOf, type Handler } from '../context.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ts = any;

export const SYMBOLS_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'symbolInfo',
    (state, req) => {
      const ts = state.ts as Ts;
      const file = normalizePath(String(req.file));
      const owner = ownerOf(state, file);
      const loc = locate(owner, file, req);
      const ls = owner.getLanguageService();
      const quick = ls.getQuickInfoAtPosition(file, loc.position);
      if (!quick) throw new NoSymbolError(file, loc.at.line, String(req.text ?? ''));
      const program = owner.getProgram();
      const checker = program.getTypeChecker();
      const sf = program.getSourceFile(file);
      const node = sf ? nodeAt(ts, sf, loc.position) : undefined;
      const sym = node ? checker.getSymbolAtLocation(node) : undefined;
      const type = sym && node ? checker.getTypeOfSymbolAtLocation(sym, node) : node ? checker.getTypeAtLocation(node) : undefined;
      const sig = (kind: unknown): string[] =>
        type ? (checker.getSignaturesOfType(type, kind) as unknown[]).map((s) => checker.signatureToString(s)) : [];
      const calls = sig(ts.SignatureKind.Call);
      const defs = (ls.getDefinitionAtPosition(file, loc.position) ?? []) as { fileName: string; textSpan: { start: number; length: number } }[];
      const mk = hitFactory();
      const first = defs[0];
      return {
        at: loc.at,
        ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
        name: sym?.name ?? String(req.text ?? ''),
        kind: quick.kind as string,
        type: type ? (checker.typeToString(type) as string) : '',
        signatures: calls.length > 0 ? calls : sig(ts.SignatureKind.Construct),
        doc: ts.displayPartsToString(quick.documentation) as string,
        ...(first ? { declaredAt: mk(owner, first.fileName, first.textSpan.start, first.textSpan.length) } : {}),
        project: owner.node.path,
      };
    },
  ],
]);
```

Register the group in `src/worker/handlers.ts` (`import { SYMBOLS_HANDLERS } from './handlers/symbols.js';` and add it to the `for (const group of [...])` array).

- [ ] **Step 7: Add `symbolInfoResult` to `src/tools/shape.ts`**

```ts
export type RawSymbolInfo = {
  at: At;
  occurrences?: number;
  name: string;
  kind: string;
  type: string;
  signatures: string[];
  doc: string;
  declaredAt?: RawHit;
  project: string;
};

export function symbolInfoResult(raw: RawSymbolInfo, rootDir: string, queriedFile?: string) {
  const rel = relativizer(rootDir);
  const declared = raw.declaredAt
    ? (() => {
        const r = rel(raw.declaredAt.file);
        return {
          file: r.path,
          line: raw.declaredAt.line,
          text: raw.declaredAt.text,
          ...(raw.declaredAt.occ !== undefined && raw.declaredAt.occ > 1 ? { occ: raw.declaredAt.occ } : {}),
          ...(r.external ? { external: true as const } : {}),
        };
      })()
    : undefined;
  return {
    name: raw.name,
    kind: raw.kind,
    type: raw.type,
    ...(raw.signatures.length > 0 ? { signatures: raw.signatures } : {}),
    ...(raw.doc ? { doc: raw.doc } : {}),
    ...(declared ? { declaredAt: declared } : {}),
    at: raw.at,
    ...(raw.occurrences ? { occurrences: raw.occurrences } : {}),
    ...(queriedFile !== undefined && rel(queriedFile).external ? { queriedFileExternal: true as const } : {}),
  };
}
```

- [ ] **Step 8: Create the two tool descriptors**

`src/tools/goto-type-definition.ts`:

```ts
import { capField, positionFields, workspaceIdField } from './schema.js';
import { usageResult, type RawUsage } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const gotoTypeDefinitionTool = {
  name: 'goto_type_definition',
  readOnly: true,
  description:
    'Declaration of the TYPE of the value at file:line (`text`): from a variable, parameter or property to its class/interface/alias. Grouped by file as {line, text, src, kind}; `at` echoes the resolved position.',
  workerKind: 'gotoTypeDefinition',
  inputSchema: { workspaceId: workspaceIdField, ...positionFields, cap: capField },
  run: async (rt, args: { workspaceId?: string; file: string; line: number; text: string; occurrence?: number; cap?: number }) => {
    const { result, rootDir, file } = await rt.query<RawUsage>('gotoTypeDefinition', args);
    return usageResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };
```

`src/tools/symbol-info.ts`:

```ts
import { positionFields, workspaceIdField } from './schema.js';
import { symbolInfoResult, type RawSymbolInfo } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const symbolInfoTool = {
  name: 'symbol_info',
  readOnly: true,
  description:
    'What the symbol at file:line (`text`) is, in one call: {name, kind, type, signatures (call, or construct for a class), doc, declaredAt {file, line, text}}. Empty fields are omitted. A keyword or non-symbol is a NoSymbol error.',
  workerKind: 'symbolInfo',
  inputSchema: { workspaceId: workspaceIdField, ...positionFields },
  run: async (rt, args: { workspaceId?: string; file: string; line: number; text: string; occurrence?: number }) => {
    const { result, rootDir, file } = await rt.query<RawSymbolInfo>('symbolInfo', args);
    return symbolInfoResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };
```

- [ ] **Step 9: Register the tools and update the lists**

In `src/tools/catalog.ts` import both and add them to `SPINE_TOOLS`. Append `'goto_type_definition'` and `'symbol_info'` to `EXPECTED_TOOLS` in `test/helpers/tool-names.ts` (keeps it sorted). In `test/handler-registry.test.ts` extend the expected array with `'gotoTypeDefinition'` and `'symbolInfo'` (sorted).

- [ ] **Step 10: Run typecheck and the full suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS.

- [ ] **Step 11: Commit**

```bash
git add src test
git commit -m "feat(tools): goto_type_definition and symbol_info (checker-based signatures)"
```

---

### Task 12: `type_hierarchy` (heritage walk RED-FIRST)

**RED-FIRST.** A graph walk with cycle, generic, and multiple-`implements` cases. Verified on 5.6.3 and 6.0.3 (2026-09-23): the walk below yields, for `Deep`, `Multi(extends,d1) Generic(extends,d2) A(implements,d2) B(implements,d2)`; for a cyclic `X extends Y` / `Y extends X` it yields only `Y`; `getImplementationAtPosition` on `A` yields `C`, `Multi`, `Deep`.

**Files:**
- Create: `src/worker/handlers/hierarchy.ts`, `src/tools/type-hierarchy.ts`, `test/fixtures/oop/src/hier.ts`, `test/type-hierarchy.test.ts`
- Modify: `src/worker/handlers.ts`, `src/tools/shape.ts`, `src/tools/catalog.ts`, `test/helpers/tool-names.ts`, `test/handler-registry.test.ts`, `test/tools-navigation.test.ts`

**Interfaces:**
- Consumes: `usageQuery`, `Span` (Task 10), `nodeAt` (Task 11), `hitFactory`, `locate`, `ownerOf` (Tasks 3, 6).
- Produces:
  - worker kind `typeHierarchy` → `{ at, occurrences?, supers: SuperRef[], subs: Capped<RawHit>-shaped, project, projects, failed? }` where `type SuperRef = RawHit & { kind: 'class' | 'interface'; rel: 'extends' | 'implements'; depth: number }` (transitive, nearest first, each declaration once)
  - `typeHierarchyResult(raw, rootDir)` in `tools/shape.ts`
  - tool `type_hierarchy`

- [ ] **Step 1: Add the fixture file**

`test/fixtures/oop/src/hier.ts`:

```ts
export interface A {
  a(): void;
}
export interface B {
  b(): void;
}
export interface C extends A, B {}
export class Generic<T> {
  value!: T;
}
export class Multi extends Generic<string> implements A, B {
  a(): void {}
  b(): void {}
}
export class Deep extends Multi {}
```

(It adds no diagnostics; the fixture still has exactly one error, in `bad.ts`.)

- [ ] **Step 2: Write the failing tests**

`test/type-hierarchy.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { Supervisor } from '../src/host/supervisor.js';
import { at } from './helpers/at.js';

const oop = resolve('test/fixtures/oop/tsconfig.json');
const hier = resolve('test/fixtures/oop/src/hier.ts');

let sup: Supervisor;
const scratch: string[] = [];
afterEach(() => {
  sup?.killAll();
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

type Ref = { name?: string; text: string; kind: string; file: string; line: number; rel?: string; depth?: number };
type Hier = { supers: Ref[]; subs: { items: Ref[]; total: number } };

async function hierarchy(tsconfig: string, extra: Record<string, unknown>): Promise<Hier> {
  sup = new Supervisor();
  await sup.spawn('ws_1', tsconfig);
  return (await sup.request('ws_1', { kind: 'typeHierarchy', ...extra })) as Hier;
}
const supers = (h: Hier) => h.supers.map((s) => `${s.text}(${s.kind},${s.rel},d${s.depth})`);
const subs = (h: Hier) => h.subs.items.map((s) => s.text).sort();

describe('typeHierarchy', () => {
  it('a class: generic base and multiple implemented interfaces, nearest first, each once', async () => {
    const h = await hierarchy(oop, at(hier, 'Multi'));
    expect(supers(h)).toEqual(['Generic(class,extends,d1)', 'A(interface,implements,d1)', 'B(interface,implements,d1)']);
    expect(subs(h)).toEqual(['Deep']);
  });

  it('supers are transitive with depth, and implements/extends are told apart', async () => {
    const h = await hierarchy(oop, at(hier, 'Deep'));
    expect(supers(h)).toEqual([
      'Multi(class,extends,d1)',
      'Generic(class,extends,d2)',
      'A(interface,implements,d2)',
      'B(interface,implements,d2)',
    ]);
    expect(subs(h)).toEqual([]);
  });

  it('an interface: its extended interfaces as supers; extending interfaces AND implementing classes as subs', async () => {
    const c = await hierarchy(oop, at(hier, 'C'));
    expect(supers(c)).toEqual(['A(interface,extends,d1)', 'B(interface,extends,d1)']);
    expect(subs(c)).toEqual([]);
    const a = await hierarchy(oop, at(hier, 'A'));
    expect(supers(a)).toEqual([]);
    expect(subs(a)).toEqual(['C', 'Deep', 'Multi']);
  });

  it('the queried type is never its own sub, and a class with nothing above it has no supers', async () => {
    const g = await hierarchy(oop, at(hier, 'Generic'));
    expect(supers(g)).toEqual([]);
    expect(subs(g)).toEqual(['Deep', 'Multi']);
  });

  it('a reference cycle terminates: each declaration appears once and the walk ends', async () => {
    const dir = mkdtempSync(join(resolve('test/fixtures'), '.tmp-hier-'));
    scratch.push(dir);
    cpSync(resolve('test/fixtures/flat/tsconfig.json'), join(dir, 'tsconfig.json'));
    writeFileSync(join(dir, 'tsconfig.json'), '{ "compilerOptions": { "strict": false, "noEmit": true }, "include": ["src"] }');
    const src = join(dir, 'src');
    cpSync(resolve('test/fixtures/flat/src'), src, { recursive: true });
    writeFileSync(join(src, 'cyc.ts'), 'export interface X extends Y {}\nexport interface Y extends X {}\n');
    const h = await hierarchy(join(dir, 'tsconfig.json'), { ...at(join(src, 'cyc.ts'), 'X'), file: join(src, 'cyc.ts') });
    expect(supers(h)).toEqual(['Y(interface,extends,d1)']);
    expect(basename(h.supers[0]!.file)).toBe('cyc.ts');
  });
});
```

Append to `test/tools-navigation.test.ts` (import `typeHierarchyTool` from `../src/tools/type-hierarchy.js`, `const hier = resolve('test/fixtures/oop/src/hier.ts');`):

```ts
describe('type_hierarchy (agent-facing)', () => {
  it('returns compact supers and subs with relative files, chainable as line+text', async () => {
    const a = at(hier, 'Deep');
    const r = (await typeHierarchyTool.run(rt, { file: 'src/hier.ts', line: a.line, text: a.text })) as {
      supers: { name: string; kind: string; file: string; line: number; rel: string; depth: number }[];
      subs: { name: string; file: string }[];
    };
    expect(r.supers.map((s) => `${s.name}:${s.rel}:${s.depth}`)).toEqual(['Multi:extends:1', 'Generic:extends:2', 'A:implements:2', 'B:implements:2']);
    expect(r.supers[0]).toMatchObject({ kind: 'class', file: 'src/hier.ts', line: at(hier, 'Multi').line });
    expect(r.subs).toEqual([]);
  });
});
```

- [ ] **Step 3: Run and confirm failure**

Run: `npx vitest run test/type-hierarchy.test.ts test/tools-navigation.test.ts`
Expected: FAIL — unknown request kind `typeHierarchy`; the tool module does not exist.

- [ ] **Step 4: Implement `src/worker/handlers/hierarchy.ts`**

```ts
import { projectsSeeing } from '../../compiler/project.js';
import { nodeAt } from '../../compiler/reference-roles.js';
import { normalizePath } from '../../core/paths.js';
import { isIdentifierText } from '../../core/position.js';
import { capHits, type RawHit } from '../../core/results.js';
import {
  assertOwnerHealthy,
  failedOf,
  healthy,
  hitFactory,
  locate,
  refreshProjects,
  resolveIn,
  type Handler,
} from '../context.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ts = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

export type SuperRef = RawHit & { kind: 'class' | 'interface'; rel: 'extends' | 'implements'; depth: number };

const isTypeDecl = (ts: Ts, d: Node): boolean => ts.isClassDeclaration(d) || ts.isInterfaceDeclaration(d);

// Depth-first over heritage clauses: every class/interface declaration reached appears ONCE
// (`seen` also breaks reference cycles), nearest ancestors before their own ancestors' siblings.
// Expressions that do not resolve to a named class/interface (mixins) are skipped.
function walkSupers(ts: Ts, checker: Node, decl: Node, depth: number, seen: Set<Node>, out: { decl: Node; rel: 'extends' | 'implements'; depth: number }[]): void {
  for (const clause of decl.heritageClauses ?? []) {
    const rel = clause.token === ts.SyntaxKind.ImplementsKeyword ? 'implements' : 'extends';
    for (const typeNode of clause.types) {
      const type = checker.getTypeAtLocation(typeNode);
      for (const d of (type.symbol?.declarations ?? []).filter((x: Node) => isTypeDecl(ts, x))) {
        if (seen.has(d)) continue;
        seen.add(d);
        out.push({ decl: d, rel, depth });
        walkSupers(ts, checker, d, depth + 1, seen, out);
      }
    }
  }
}

export const HIERARCHY_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'typeHierarchy',
    (state, req) => {
      const ts = state.ts as Ts;
      const file = normalizePath(String(req.file));
      const { projects: all } = refreshProjects(state);
      const owner = resolveIn(all, file);
      assertOwnerHealthy(state, owner);
      const loc = locate(owner, file, req);
      const program = owner.getProgram();
      const checker = program.getTypeChecker();
      const sf = program.getSourceFile(file);
      const node = sf ? nodeAt(ts, sf, loc.position) : undefined;
      const sym = node ? checker.getSymbolAtLocation(node) : undefined;
      const roots = ((sym?.declarations ?? []) as Node[]).filter((d) => isTypeDecl(ts, d));
      const mk = hitFactory();

      // supers: transitive heritage walk, owner-scoped (the answer does not depend on who asks)
      const seen = new Set<Node>(roots);
      const found: { decl: Node; rel: 'extends' | 'implements'; depth: number }[] = [];
      for (const r of roots) walkSupers(ts, checker, r, 1, seen, found);
      const supers: SuperRef[] = found.map(({ decl, rel, depth }) => {
        const name = decl.name;
        const start = name.getStart(decl.getSourceFile());
        return {
          ...mk(owner, decl.getSourceFile().fileName, start, name.end - start),
          kind: ts.isClassDeclaration(decl) ? ('class' as const) : ('interface' as const),
          rel,
          depth,
        };
      });

      // subs: everything that derives from / implements it, across every project that sees the file
      const seeing = projectsSeeing(healthy(state, all), file);
      const subHits: RawHit[] = [];
      for (const p of seeing) {
        const impls = (p.getLanguageService().getImplementationAtPosition(file, loc.position) ?? []) as {
          fileName: string;
          textSpan: { start: number; length: number };
          kind?: string;
        }[];
        for (const i of impls) {
          const self =
            normalizePath(i.fileName) === file && loc.position >= i.textSpan.start && loc.position <= i.textSpan.start + i.textSpan.length;
          if (self) continue;
          const hit = { ...mk(p, i.fileName, i.textSpan.start, i.textSpan.length), ...(i.kind ? { kind: i.kind } : {}) };
          if (isIdentifierText(hit.text)) subHits.push(hit);
        }
      }
      const failed = failedOf(state);
      return {
        at: loc.at,
        ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
        supers,
        subs: capHits(subHits, req.cap as number | undefined),
        project: owner.node.path,
        projects: seeing.map((p) => p.node.path),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
]);
```

Register `HIERARCHY_HANDLERS` in `src/worker/handlers.ts`.

- [ ] **Step 5: Add `typeHierarchyResult` to `src/tools/shape.ts`**

```ts
import type { SuperRef } from '../worker/handlers/hierarchy.js';

export type RawHierarchy = {
  at: At;
  occurrences?: number;
  supers: SuperRef[];
  subs: Capped<RawHit>;
  projects: string[];
  failed?: FailedProject[];
};

export function typeHierarchyResult(raw: RawHierarchy, rootDir: string, queriedFile?: string) {
  const rel = relativizer(rootDir);
  const ref = (h: RawHit) => {
    const r = rel(h.file);
    return {
      name: h.text,
      kind: h.kind ?? '',
      file: r.path,
      line: h.line,
      ...(h.occ !== undefined && h.occ > 1 ? { occ: h.occ } : {}),
      ...(r.external ? { external: true as const } : {}),
    };
  };
  return {
    supers: raw.supers.map((s) => ({ ...ref(s), rel: s.rel, depth: s.depth })),
    subs: raw.subs.items.map(ref),
    ...(raw.subs.truncated ? { subsTotal: raw.subs.total, subsOmitted: raw.subs.omitted, truncated: true as const } : {}),
    at: raw.at,
    ...(raw.occurrences ? { occurrences: raw.occurrences } : {}),
    projects: raw.projects.map((p) => rel(p).path),
    ...(raw.failed && raw.failed.length > 0 ? { failed: raw.failed.map((f) => ({ ...f, project: rel(f.project).path })) } : {}),
    ...(queriedFile !== undefined && rel(queriedFile).external ? { queriedFileExternal: true as const } : {}),
  };
}
```

(add `Capped`, `RawHit`, `FailedProject` to the existing `../core/results.js` import if not already imported; `type_hierarchy` reports `kind` from `SuperRef.kind` — set `kind: h.kind ?? ''` reads the `kind` that the handler put on supers and subs.)

- [ ] **Step 6: Create `src/tools/type-hierarchy.ts`**

```ts
import { capField, positionFields, workspaceIdField } from './schema.js';
import { typeHierarchyResult, type RawHierarchy } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const typeHierarchyTool = {
  name: 'type_hierarchy',
  readOnly: true,
  description:
    'Ancestors and descendants of the class/interface at file:line (`text`). supers: transitive extends/implements chain, nearest first, each once, with rel and depth. subs: every derived/implementing type across projects that see the file (queried type excluded); `cap` bounds subs.',
  workerKind: 'typeHierarchy',
  inputSchema: { workspaceId: workspaceIdField, ...positionFields, cap: capField },
  run: async (rt, args: { workspaceId?: string; file: string; line: number; text: string; occurrence?: number; cap?: number }) => {
    const { result, rootDir, file } = await rt.query<RawHierarchy>('typeHierarchy', args);
    return typeHierarchyResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };
```

- [ ] **Step 7: Register and update the lists**

`src/tools/catalog.ts`: import and add `typeHierarchyTool`. `test/helpers/tool-names.ts`: append `'type_hierarchy'`. `test/handler-registry.test.ts`: add `'typeHierarchy'` (sorted).

- [ ] **Step 8: Run typecheck and the full suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS — 5 hierarchy tests, the tool-level test, everything else unchanged (adding `hier.ts` does not change any earlier oop assertion).

- [ ] **Step 9: Commit**

```bash
git add src test
git commit -m "feat(tools): type_hierarchy with a cycle-safe transitive heritage walk"
```

---

### Task 13: `callers_callees`

Verified (2026-09-23): `prepareCallHierarchy` returns `undefined` for a non-callable position (e.g. a property) and an item for functions, methods and classes; `provideCallHierarchyIncomingCalls` on `use` yields `outer`; `provideCallHierarchyOutgoingCalls` on `outer` yields `use` and the constructed class `Derived`. Hits are the caller/callee **declaration name** spans, so each one chains straight into the next call.

**Files:**
- Modify: `src/core/request-errors.ts`, `src/core/error-codes.ts`, `src/worker/handlers/hierarchy.ts`, `src/tools/shape.ts`, `src/tools/catalog.ts`, `test/helpers/tool-names.ts`, `test/handler-registry.test.ts`
- Create: `src/tools/callers-callees.ts`
- Test: `test/callers-callees.test.ts`, `test/tools-navigation.test.ts` (append)

**Interfaces:**
- Consumes: `pickDirections`, `capHits` (Task 5), `hitFactory`, `locate` (Task 6).
- Produces:
  - `class NotCallableError extends Error` (code `NotCallable`)
  - worker kind `callersCallees` (`direction: 'callers' | 'callees' | 'both'`, default `both`) → `{ at, callers?: Capped<RawHit>, callees?: Capped<RawHit>, projects, failed? }`
  - `callsResult(raw, rootDir, queriedFile?)`
  - tool `callers_callees`

- [ ] **Step 1: Write the failing tests**

`test/callers-callees.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';
import { at } from './helpers/at.js';

const oop = resolve('test/fixtures/oop/tsconfig.json');
const shapes = resolve('test/fixtures/oop/src/shapes.ts');
const use = resolve('test/fixtures/oop/src/use.ts');

let sup: Supervisor;
const scratch: string[] = [];
afterEach(() => {
  sup?.killAll();
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

type Side = { items: { file: string; line: number; text: string }[]; total: number };
type Calls = { callers?: Side; callees?: Side; projects?: string[]; failed?: unknown[] };
async function calls(tsconfig: string, extra: Record<string, unknown>): Promise<Calls> {
  sup = new Supervisor();
  await sup.spawn('ws_1', tsconfig);
  return (await sup.request('ws_1', { kind: 'callersCallees', ...extra })) as Calls;
}
const names = (s: Side | undefined) => (s?.items ?? []).map((i) => i.text).sort();

describe('callersCallees', () => {
  it('callers of a function are the functions that call it, as declaration-name hits', async () => {
    const r = await calls(oop, { ...at(use, 'use'), direction: 'callers' });
    expect(names(r.callers)).toEqual(['outer']);
    expect(r).not.toHaveProperty('callees');
  });

  it('callees of a function include a constructed class', async () => {
    const r = await calls(oop, { ...at(use, 'outer'), direction: 'callees' });
    expect(names(r.callees)).toEqual(['Derived', 'use']);
    expect(r).not.toHaveProperty('callers');
  });

  it('direction defaults to both', async () => {
    const r = await calls(oop, at(use, 'use'));
    expect(names(r.callers)).toEqual(['outer']);
    expect(names(r.callees)).toEqual(['greet']); // `use` calls b.greet()
  });

  it('callers of a method: the function that calls it', async () => {
    const r = await calls(oop, { ...at(shapes, 'greet'), direction: 'callers' });
    expect(names(r.callers)).toEqual(['use']);
  });

  it('a non-callable position (a property) is a NotCallable error with a hint', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', oop);
    const err = (await sup.request('ws_1', { kind: 'callersCallees', ...at(shapes, 'name') }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('NotCallable');
    expect(err.message).toMatch(/function, method or class/);
  });

  it('an unknown direction is an InvalidArgument', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', oop);
    const err = (await sup.request('ws_1', { kind: 'callersCallees', ...at(use, 'use'), direction: 'sideways' }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('InvalidArgument');
  });

  it('callers are gathered across projects: a sibling that only IMPORTS the function still counts', async () => {
    const root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-calls-'));
    scratch.push(root);
    const opts = '{ "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }';
    mkdirSync(join(root, 'src/a'), { recursive: true });
    mkdirSync(join(root, 'src/b'), { recursive: true });
    writeFileSync(join(root, 'tsconfig.json'), '{ "files": [], "references": [{ "path": "./tsconfig.a.json" }, { "path": "./tsconfig.b.json" }] }');
    writeFileSync(join(root, 'tsconfig.a.json'), `{ "compilerOptions": ${opts}, "include": ["src/a"] }`);
    writeFileSync(join(root, 'tsconfig.b.json'), `{ "compilerOptions": ${opts}, "include": ["src/b"] }`);
    writeFileSync(join(root, 'src/a/lib.ts'), 'export function shared(): string {\n  return "a";\n}\n');
    writeFileSync(join(root, 'src/b/consumer.ts'), "import { shared } from '../a/lib';\nexport function run(): string {\n  return shared();\n}\n");
    const lib = join(root, 'src/a/lib.ts');
    const r = await calls(join(root, 'tsconfig.json'), { ...at(lib, 'shared'), direction: 'callers' });
    expect(r.callers!.items.map((i) => `${basename(i.file)}:${i.text}`)).toEqual(['consumer.ts:run']);
    expect(r.projects).toHaveLength(2);
  });
});
```

Append to `test/tools-navigation.test.ts` (import `callersCalleesTool` from `../src/tools/callers-callees.js`):

```ts
describe('callers_callees (agent-facing)', () => {
  it('answers each requested direction as a grouped envelope', async () => {
    const a = at(use, 'use');
    const r = (await callersCalleesTool.run(rt, { file: 'src/use.ts', line: a.line, text: a.text, direction: 'callers' })) as {
      callers: { results: Record<string, { text: string; src: string }[]>; total: number };
      callees?: unknown;
    };
    expect(r.callers.results['src/use.ts']!.map((h) => h.text)).toEqual(['outer']);
    expect(r.callers.total).toBe(1);
    expect(r).not.toHaveProperty('callees');
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/callers-callees.test.ts test/tools-navigation.test.ts`
Expected: FAIL — unknown request kind `callersCallees`; tool module missing.

- [ ] **Step 3: Add `NotCallableError` and its code**

Append to `src/core/request-errors.ts`:

```ts
/** The position is not a function, method or class, so it has no call hierarchy. */
export class NotCallableError extends Error {
  constructor(file: string, line: number, text: string) {
    super(`"${text}" at ${file}:${line} is not a function, method or class, so it has no callers or callees`);
    this.name = 'NotCallableError';
  }
}
```

In `src/core/error-codes.ts` add `| 'NotCallable'` and `NotCallableError: 'NotCallable', // core/request-errors.ts`.

- [ ] **Step 4: Add the kind to `src/worker/handlers/hierarchy.ts`**

Add imports `InvalidArgumentError, NotCallableError` from `../../core/request-errors.js` and `pickDirections` from `../../core/results.js`, then add to the map:

```ts
  [
    'callersCallees',
    (state, req) => {
      const direction = req.direction ?? 'both';
      if (direction !== 'callers' && direction !== 'callees' && direction !== 'both') {
        throw new InvalidArgumentError(`direction must be "callers", "callees" or "both"; got ${JSON.stringify(direction)}`);
      }
      const file = normalizePath(String(req.file));
      const { projects: all } = refreshProjects(state);
      const owner = resolveIn(all, file);
      assertOwnerHealthy(state, owner);
      const loc = locate(owner, file, req);
      const prepared = owner.getLanguageService().prepareCallHierarchy(file, loc.position);
      if (!(Array.isArray(prepared) ? prepared[0] : prepared)) {
        throw new NotCallableError(file, loc.at.line, String(req.text ?? ''));
      }
      type CallItem = { file: string; selectionSpan: { start: number; length: number } };
      const mk = hitFactory();
      const seeing = projectsSeeing(healthy(state, all), file);
      const callerHits: RawHit[] = [];
      if (direction !== 'callees') {
        for (const p of seeing) {
          const incoming = (p.getLanguageService().provideCallHierarchyIncomingCalls(file, loc.position) ?? []) as { from: CallItem }[];
          for (const c of incoming) callerHits.push(mk(p, c.from.file, c.from.selectionSpan.start, c.from.selectionSpan.length));
        }
      }
      const calleeHits: RawHit[] = [];
      if (direction !== 'callers') {
        const outgoing = (owner.getLanguageService().provideCallHierarchyOutgoingCalls(file, loc.position) ?? []) as { to: CallItem }[];
        for (const c of outgoing) calleeHits.push(mk(owner, c.to.file, c.to.selectionSpan.start, c.to.selectionSpan.length));
      }
      const cap = req.cap as number | undefined;
      const sides = pickDirections(direction, capHits(callerHits, cap), capHits(calleeHits, cap));
      const failed = failedOf(state);
      return {
        at: loc.at,
        ...(loc.occurrences ? { occurrences: loc.occurrences } : {}),
        ...sides,
        projects: seeing.map((p) => p.node.path),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
```

- [ ] **Step 5: Add `callsResult` to `src/tools/shape.ts`**

```ts
export type RawCalls = {
  at: At;
  occurrences?: number;
  callers?: Capped<RawHit>;
  callees?: Capped<RawHit>;
  projects: string[];
  failed?: FailedProject[];
};

export function callsResult(raw: RawCalls, rootDir: string, queriedFile?: string) {
  const rel = relativizer(rootDir);
  const side = (s: Capped<RawHit>) => groupUsage(s, { rel });
  return {
    ...(raw.callers ? { callers: side(raw.callers) } : {}),
    ...(raw.callees ? { callees: side(raw.callees) } : {}),
    at: raw.at,
    ...(raw.occurrences ? { occurrences: raw.occurrences } : {}),
    projects: raw.projects.map((p) => rel(p).path),
    ...(raw.failed && raw.failed.length > 0 ? { failed: raw.failed.map((f) => ({ ...f, project: rel(f.project).path })) } : {}),
    ...(queriedFile !== undefined && rel(queriedFile).external ? { queriedFileExternal: true as const } : {}),
  };
}
```

- [ ] **Step 6: Create `src/tools/callers-callees.ts`**

```ts
import { z } from 'zod';
import { capField, positionFields, workspaceIdField } from './schema.js';
import { callsResult, type RawCalls } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const callersCalleesTool = {
  name: 'callers_callees',
  readOnly: true,
  description:
    'Call hierarchy of the function, method or class at file:line (`text`). callers: functions that call it (across projects that see the file); callees: what it calls (library targets appear as external). Each side is a grouped envelope of declaration-name hits. `direction` defaults to both.',
  workerKind: 'callersCallees',
  inputSchema: {
    workspaceId: workspaceIdField,
    ...positionFields,
    direction: z.enum(['callers', 'callees', 'both']).optional().describe('Which side to return (default both).'),
    cap: capField,
  },
  run: async (
    rt,
    args: { workspaceId?: string; file: string; line: number; text: string; occurrence?: number; direction?: 'callers' | 'callees' | 'both'; cap?: number },
  ) => {
    const { result, rootDir, file } = await rt.query<RawCalls>('callersCallees', args);
    return callsResult(result, rootDir, file);
  },
} satisfies ToolDescriptor & { workerKind: string };
```

- [ ] **Step 7: Register and update the lists**

`src/tools/catalog.ts`: import and add `callersCalleesTool`. `test/helpers/tool-names.ts`: append `'callers_callees'`. `test/handler-registry.test.ts`: add `'callersCallees'` (sorted). Add `'prepareCallHierarchy', 'provideCallHierarchyIncomingCalls', 'provideCallHierarchyOutgoingCalls'` to `TS_API_MEMBERS` in `src/compiler/ts-api.ts` (validated at load like the rest).

- [ ] **Step 8: Run typecheck and the full suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS — 7 worker tests, 1 tool-level test, and `resolve-typescript.test.ts` still green with the extended manifest on the fixture compiler.

- [ ] **Step 9: Commit**

```bash
git add src test
git commit -m "feat(tools): callers_callees over the compiler call hierarchy"
```

---

### Task 14: `symbol_search`

Verified on all three TypeScript versions (2026-09-23): `getNavigateToItems(query, maxResultCount, fileName, excludeDtsFiles, excludeLibFiles)` returns ~60 `lib.dom` symbols for a prefix like `Bas` unless declaration files are excluded, and exactly the workspace symbol (`Base`) with `excludeDtsFiles = true, excludeLibFiles = true`. Ranking (`exact`, `prefix`, `substring`, `camelCase`) is the compiler's and is preserved.

**Files:**
- Create: `src/tools/symbol-search.ts`
- Modify: `src/worker/handlers/symbols.ts`, `src/tools/shape.ts`, `src/tools/catalog.ts`, `test/helpers/tool-names.ts`, `test/handler-registry.test.ts`
- Test: `test/symbol-search.test.ts`, `test/tools-navigation.test.ts` (append)

**Interfaces:**
- Consumes: `dedupSymbols` (Task 5), `hitFactory` (Task 6), `healthy`, `failedOf` (Task 3).
- Produces:
  - worker kind `symbolSearch` (`query`, `kinds?: string[]`, `includeDeclarations?: boolean`, `cap?`) → `{ items: SymbolItem[], total, omitted, truncated, failed? }` with `type SymbolItem = { name: string; kind: string; container?: string; file: string; start: number; line: number; occ?: number }`
  - `symbolSearchResult(raw, rootDir)`
  - tool `symbol_search`

- [ ] **Step 1: Write the failing tests**

`test/symbol-search.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';

const oop = resolve('test/fixtures/oop/tsconfig.json');

let sup: Supervisor;
const scratch: string[] = [];
afterEach(() => {
  sup?.killAll();
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

type Item = { name: string; kind: string; container?: string; file: string; line: number };
type Found = { items: Item[]; total: number; truncated: boolean; failed?: unknown[] };
async function search(tsconfig: string, extra: Record<string, unknown>): Promise<Found> {
  sup = new Supervisor();
  await sup.spawn('ws_1', tsconfig);
  return (await sup.request('ws_1', { kind: 'symbolSearch', ...extra })) as Found;
}

describe('symbolSearch', () => {
  it('finds workspace symbols by name with kind and container, and never returns library declarations', async () => {
    const r = await search(oop, { query: 'greet' });
    expect(r.items.map((i) => `${i.container}.${i.name}:${i.kind}`).sort()).toEqual(['Base.greet:method', 'Derived.greet:method']);
    expect(r.items.every((i) => !i.file.includes('node_modules'))).toBe(true);
  });

  it('a prefix does not drag in lib.dom symbols', async () => {
    const r = await search(oop, { query: 'Bas' });
    expect(r.items.map((i) => i.name)).toEqual(['Base']);
  });

  it('kinds filters after the search, so a rare kind is not crowded out', async () => {
    const r = await search(oop, { query: 'Base', kinds: ['class'] });
    expect(r.items.map((i) => `${i.name}:${i.kind}`)).toEqual(['Base:class']);
  });

  it('reports the true total and truncates to cap', async () => {
    const r = await search(oop, { query: 'a', cap: 2 });
    expect(r.items).toHaveLength(2);
    expect(r.truncated).toBe(true);
    expect(r.total).toBeGreaterThan(2);
  });

  it('an empty query is an InvalidArgument, not a dump of the workspace', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', oop);
    const err = (await sup.request('ws_1', { kind: 'symbolSearch', query: '  ' }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('InvalidArgument');
  });

  it('a symbol seen by two projects (one imports the file of the other) is reported once', async () => {
    const root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-search-'));
    scratch.push(root);
    const opts = '{ "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }';
    for (const d of ['a', 'b', 'c']) mkdirSync(join(root, 'src', d), { recursive: true });
    writeFileSync(join(root, 'tsconfig.json'), '{ "files": [], "references": [{ "path": "./tsconfig.a.json" }, { "path": "./tsconfig.b.json" }, { "path": "./tsconfig.c.json" }] }');
    for (const d of ['a', 'b', 'c']) writeFileSync(join(root, `tsconfig.${d}.json`), `{ "compilerOptions": ${opts}, "include": ["src/${d}"] }`);
    writeFileSync(join(root, 'src/a/lib.ts'), 'export function shared(): string {\n  return "a";\n}\n');
    writeFileSync(join(root, 'src/b/consumer.ts'), "import { shared } from '../a/lib';\nexport const label = shared();\n");
    writeFileSync(join(root, 'src/c/other.ts'), 'export function shared(): string {\n  return "c";\n}\n');
    const r = await search(join(root, 'tsconfig.json'), { query: 'shared' });
    expect(r.items.map((i) => basename(i.file)).sort()).toEqual(['lib.ts', 'other.ts']); // lib.ts once, though A and B both see it
    expect(r.total).toBe(2);
  });
});
```

Append to `test/tools-navigation.test.ts` (import `symbolSearchTool` from `../src/tools/symbol-search.js`):

```ts
describe('symbol_search (agent-facing)', () => {
  it('returns a flat ranked list with relative files; the name doubles as the position text', async () => {
    const r = (await symbolSearchTool.run(rt, { query: 'greet' })) as {
      results: { name: string; kind: string; container?: string; file: string; line: number }[];
      total: number;
      omitted: number;
      truncated: boolean;
    };
    expect(r.results.map((x) => `${x.container}.${x.name}`).sort()).toEqual(['Base.greet', 'Derived.greet']);
    expect(r.results.every((x) => x.file === 'src/shapes.ts')).toBe(true);
    expect(r).toMatchObject({ total: 2, omitted: 0, truncated: false });
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/symbol-search.test.ts test/tools-navigation.test.ts`
Expected: FAIL — unknown request kind `symbolSearch`; tool module missing.

- [ ] **Step 3: Add the kind to `src/worker/handlers/symbols.ts`**

Add imports `capList` from `../../core/caps.js`, `InvalidArgumentError` from `../../core/request-errors.js`, `USAGE_DEFAULT_CAP, dedupSymbols` from `../../core/results.js`, and `failedOf, healthy, refreshProjects` from `../context.js`, then add:

```ts
export type SymbolItem = { name: string; kind: string; container?: string; file: string; start: number; line: number; occ?: number };

// Ask each project for plenty, then dedup/filter/cap once: the compiler's own cap would otherwise
// truncate BEFORE a `kinds` filter and dedup, silently losing valid hits.
const SEARCH_FETCH_LIMIT = 1000;

// added to the SYMBOLS_HANDLERS map:
  [
    'symbolSearch',
    (state, req) => {
      const query = req.query;
      if (typeof query !== 'string' || query.trim() === '') {
        throw new InvalidArgumentError('`query` is required: the symbol name or prefix to search for');
      }
      const kinds = Array.isArray(req.kinds) ? (req.kinds as unknown[]).map(String) : undefined;
      const includeDeclarations = req.includeDeclarations === true;
      const { projects: all } = refreshProjects(state);
      const mk = hitFactory();
      const items: SymbolItem[] = [];
      for (const p of healthy(state, all)) {
        const found = (p.getLanguageService().getNavigateToItems(query, SEARCH_FETCH_LIMIT, undefined, !includeDeclarations, true) ?? []) as {
          name: string;
          kind: string;
          containerName?: string;
          fileName: string;
          textSpan: { start: number; length: number };
        }[];
        for (const f of found) {
          if (kinds && !kinds.includes(f.kind)) continue;
          const h = mk(p, f.fileName, f.textSpan.start, f.textSpan.length);
          items.push({
            name: f.name,
            kind: f.kind,
            ...(f.containerName ? { container: f.containerName } : {}),
            file: h.file,
            start: h.start,
            line: h.line,
            ...(h.occ ? { occ: h.occ } : {}),
          });
        }
      }
      const capped = capList(dedupSymbols(items), (req.cap as number | undefined) ?? USAGE_DEFAULT_CAP);
      const failed = failedOf(state);
      return {
        items: capped.items,
        total: capped.total,
        omitted: capped.omitted,
        truncated: capped.truncated,
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
```

- [ ] **Step 4: Add `symbolSearchResult` to `src/tools/shape.ts`**

```ts
import type { SymbolItem } from '../worker/handlers/symbols.js';

export type RawSymbolSearch = {
  items: SymbolItem[];
  total: number;
  omitted: number;
  truncated: boolean;
  failed?: FailedProject[];
};

export function symbolSearchResult(raw: RawSymbolSearch, rootDir: string) {
  const rel = relativizer(rootDir);
  return {
    results: raw.items.map((i) => {
      const r = rel(i.file);
      return {
        name: i.name,
        kind: i.kind,
        ...(i.container ? { container: i.container } : {}),
        file: r.path,
        line: i.line,
        ...(i.occ !== undefined && i.occ > 1 ? { occ: i.occ } : {}),
        ...(r.external ? { external: true as const } : {}),
      };
    }),
    total: raw.total,
    omitted: raw.omitted,
    truncated: raw.truncated,
    ...(raw.failed && raw.failed.length > 0 ? { failed: raw.failed.map((f) => ({ ...f, project: rel(f.project).path })) } : {}),
  };
}
```

- [ ] **Step 5: Create `src/tools/symbol-search.ts`**

```ts
import { z } from 'zod';
import { capField, workspaceIdField } from './schema.js';
import { symbolSearchResult, type RawSymbolSearch } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const symbolSearchTool = {
  name: 'symbol_search',
  readOnly: true,
  description:
    'Find declarations by name across the whole workspace (all projects, deduped, compiler-ranked: exact, prefix, substring, camelCase). Returns {name, kind, container, file, line}; `name` is directly usable as the `text` of a position tool on that line. Library declarations are excluded unless includeDeclarations.',
  workerKind: 'symbolSearch',
  inputSchema: {
    workspaceId: workspaceIdField,
    query: z.string().min(1).describe('Symbol name or prefix (camelCase abbreviations work).'),
    kinds: z.array(z.string()).optional().describe('Keep only these kinds, e.g. ["class","method"].'),
    includeDeclarations: z.boolean().optional().describe('Also search .d.ts files (default false).'),
    cap: capField,
  },
  run: async (rt, args: { workspaceId?: string; query: string; kinds?: string[]; includeDeclarations?: boolean; cap?: number }) => {
    const { result, rootDir } = await rt.query<RawSymbolSearch>('symbolSearch', args);
    return symbolSearchResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };
```

- [ ] **Step 6: Register and update the lists**

`src/tools/catalog.ts`: import and add `symbolSearchTool`. `test/helpers/tool-names.ts`: append `'symbol_search'`. `test/handler-registry.test.ts`: add `'symbolSearch'` (sorted). Add `'getNavigateToItems', 'getQuickInfoAtPosition', 'getImplementationAtPosition'` to `TS_API_MEMBERS` in `src/compiler/ts-api.ts` if not already present.

- [ ] **Step 7: Run typecheck and the full suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS — 6 worker tests and 1 tool-level test. (`getNavigateToItems` is an instance member of the language service, which the resolver's eager validation now also probes.)

- [ ] **Step 8: Commit**

```bash
git add src test
git commit -m "feat(tools): symbol_search across all projects with dedup and kind filter"
```

---

### Task 15: `enclosing_symbol` (span walk RED-FIRST)

**RED-FIRST.** Boundary and multi-symbol-per-line logic. Verified (5.6.3, 6.0.3): on `class OneLiner { m() {} n() {} }` the navigation-tree walk yields `OneLiner` at the line's first non-whitespace column, and `OneLiner>m` / `OneLiner>n` at each member token.

**Files:**
- Create: `src/core/enclosing.ts`, `src/tools/enclosing-symbol.ts`, `test/enclosing.test.ts`
- Modify: `src/worker/handlers/symbols.ts`, `src/tools/catalog.ts`, `test/helpers/tool-names.ts`, `test/handler-registry.test.ts`, `test/navigation-tools.test.ts`, `test/tools-navigation.test.ts`

**Interfaces:**
- Consumes: `LineIndex`, `resolveToken` (Task 4), `locate` (Task 6).
- Produces:
  - `type NavNode = { text: string; kind: string; spans: { start: number; length: number }[]; childItems?: NavNode[] }`
  - `type ChainLink = { name: string; kind: string; line: number; endLine: number }`
  - `enclosingChain(tree: NavNode, offset: number, index: LineIndex): ChainLink[]` (outermost → innermost; the file-level root excluded)
  - worker kind `enclosingSymbol` (`file`, `line`, optional `text`/`occurrence`) → `{ at, chain: ChainLink[] }`
  - tool `enclosing_symbol`

- [ ] **Step 1: Write the failing pure tests**

`test/enclosing.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { enclosingChain, type NavNode } from '../src/core/enclosing.js';
import { LineIndex } from '../src/core/position.js';

// Source and a navigation tree shaped like the compiler's: a file-level root whose children are the
// declarations, each with `spans` covering the whole declaration.
const SRC = ['class A {', '  m() {', '    return 1;', '  }', '}', 'class One { p() {} q() {} }', ''].join('\n');
const off = (needle: string) => SRC.indexOf(needle);
const span = (start: number, end: number) => [{ start, length: end - start }];

const TREE: NavNode = {
  text: '<file>',
  kind: 'module',
  spans: span(0, SRC.length),
  childItems: [
    {
      text: 'A',
      kind: 'class',
      spans: span(off('class A'), off('}\nclass One') + 1),
      childItems: [{ text: 'm', kind: 'method', spans: span(off('m()'), off('  }') + 4) }],
    },
    {
      text: 'One',
      kind: 'class',
      spans: span(off('class One'), off('class One') + 'class One { p() {} q() {} }'.length),
      childItems: [
        { text: 'p', kind: 'method', spans: span(off('p()'), off('p() {}') + 6) },
        { text: 'q', kind: 'method', spans: span(off('q()'), off('q() {}') + 6) },
      ],
    },
  ],
};
const ix = new LineIndex(SRC);
const names = (o: number) => enclosingChain(TREE, o, ix).map((c) => c.name);

describe('enclosingChain', () => {
  it('returns the containing declarations outermost first, without the file-level root', () => {
    expect(names(off('return 1'))).toEqual(['A', 'm']);
  });

  it('a position outside every declaration has an empty chain', () => {
    expect(names(SRC.length)).toEqual([]);
  });

  it('reports 1-based line and endLine, where endLine is the line of the last character of the span', () => {
    const chain = enclosingChain(TREE, off('return 1'), ix);
    expect(chain[0]).toEqual({ name: 'A', kind: 'class', line: 1, endLine: 5 });
    expect(chain[1]).toEqual({ name: 'm', kind: 'method', line: 2, endLine: 4 });
  });

  it('a one-line class with two members: the chain follows the exact offset', () => {
    expect(names(off('class One'))).toEqual(['One']);
    expect(names(off('p()'))).toEqual(['One', 'p']);
    expect(names(off('q()'))).toEqual(['One', 'q']);
  });

  it('span ends are exclusive: the character just past a declaration is outside it', () => {
    const endOfA = off('}\nclass One') + 1;
    expect(names(endOfA - 1)).toEqual(['A']);
    expect(names(endOfA)).toEqual([]);
  });

  it('a declaration with several spans (merged declarations) contains any of them', () => {
    const tree: NavNode = {
      text: '<file>',
      kind: 'module',
      spans: span(0, 40),
      childItems: [{ text: 'M', kind: 'module', spans: [...span(0, 10), ...span(20, 30)] }],
    };
    const index = new LineIndex('x'.repeat(40));
    expect(enclosingChain(tree, 5, index).map((c) => c.name)).toEqual(['M']);
    expect(enclosingChain(tree, 25, index).map((c) => c.name)).toEqual(['M']);
    expect(enclosingChain(tree, 15, index).map((c) => c.name)).toEqual([]);
  });
});
```

- [ ] **Step 2: Write the failing worker-level and tool-level tests**

Append to `test/navigation-tools.test.ts`:

```ts
type Chain = { at: { line: number; character: number }; chain: { name: string; kind: string; line: number; endLine: number }[] };

describe('enclosingSymbol', () => {
  it('a line inside a class member: the class then the member', async () => {
    sup ??= new Supervisor();
    if (!sup.has('ws_1')) await sup.spawn('ws_1', oop);
    const r = (await sup.request('ws_1', { kind: 'enclosingSymbol', file: shapes, line: at(shapes, "name = 'base'").line })) as unknown as Chain;
    expect(r.chain.map((c) => c.name)).toEqual(['Base', 'name']);
  });

  it('with `text`, the chain is taken at that token, not at the start of the line', async () => {
    sup ??= new Supervisor();
    if (!sup.has('ws_1')) await sup.spawn('ws_1', oop);
    // `run(): void {}` sits inside class Impl; `Impl` itself is on the line above
    const a = at(shapes, 'run', 2);
    const r = (await sup.request('ws_1', { kind: 'enclosingSymbol', file: shapes, line: a.line, text: 'run' })) as unknown as Chain;
    expect(r.chain.map((c) => c.name)).toEqual(['Impl', 'run']);
  });

  it('a line beyond the file is LineOutOfRange', async () => {
    sup ??= new Supervisor();
    if (!sup.has('ws_1')) await sup.spawn('ws_1', oop);
    const err = (await sup.request('ws_1', { kind: 'enclosingSymbol', file: shapes, line: 999 }).catch((e: unknown) => e)) as { code: string };
    expect(err.code).toBe('LineOutOfRange');
  });
});
```

Append to `test/tools-navigation.test.ts` (import `enclosingSymbolTool` from `../src/tools/enclosing-symbol.js`):

```ts
describe('enclosing_symbol (agent-facing)', () => {
  it('answers with the containing chain, outermost first', async () => {
    const line = at(shapes, "name = 'base'").line;
    const r = (await enclosingSymbolTool.run(rt, { file: 'src/shapes.ts', line })) as { chain: { name: string; kind: string }[] };
    expect(r.chain).toEqual([
      expect.objectContaining({ name: 'Base', kind: 'class' }),
      expect.objectContaining({ name: 'name', kind: 'property' }),
    ]);
  });
});
```

- [ ] **Step 3: Run and confirm failure**

Run: `npx vitest run test/enclosing.test.ts test/navigation-tools.test.ts test/tools-navigation.test.ts`
Expected: FAIL — `../src/core/enclosing.js` does not exist; unknown request kind `enclosingSymbol`.

- [ ] **Step 4: Implement `src/core/enclosing.ts`**

```ts
import type { LineIndex } from './position.js';

// Pure: takes a navigation-tree-shaped value (the compiler's `getNavigationTree` output), so the
// span logic is testable without a compiler.

export type NavNode = {
  text: string;
  kind: string;
  spans: { start: number; length: number }[];
  childItems?: NavNode[];
};

export type ChainLink = { name: string; kind: string; line: number; endLine: number };

const contains = (n: NavNode, offset: number): boolean => n.spans.some((s) => s.start <= offset && offset < s.start + s.length);

/** Declarations containing `offset`, outermost first. The tree's file-level root is not part of the chain. */
export function enclosingChain(tree: NavNode, offset: number, index: LineIndex): ChainLink[] {
  const chain: ChainLink[] = [];
  let node: NavNode = tree;
  for (;;) {
    const child = (node.childItems ?? []).find((c) => contains(c, offset));
    if (!child) break;
    const first = child.spans[0]!;
    const last = child.spans[child.spans.length - 1]!;
    chain.push({
      name: child.text,
      kind: child.kind,
      line: index.positionAt(first.start).line,
      endLine: index.positionAt(Math.max(last.start, last.start + last.length - 1)).line,
    });
    node = child;
  }
  return chain;
}
```

- [ ] **Step 5: Add the kind to `src/worker/handlers/symbols.ts`**

Add imports `enclosingChain, type NavNode` from `../../core/enclosing.js` and `LineIndex, resolveToken` from `../../core/position.js`, `LineOutOfRangeError` from `../../core/request-errors.js`, `sourceOf` from `../context.js`, then add:

```ts
  [
    'enclosingSymbol',
    (state, req) => {
      const file = normalizePath(String(req.file));
      const owner = ownerOf(state, file);
      const index = new LineIndex(sourceOf(owner, file));
      let offset: number;
      let at: { line: number; character: number };
      if (req.text !== undefined) {
        // with `text`: the chain at that token
        const loc = locate(owner, file, req);
        offset = loc.position;
        at = loc.at;
      } else {
        const line = Number(req.line);
        if (!Number.isInteger(line) || line < 1 || line > index.lineCount) throw new LineOutOfRangeError(line, index.lineCount);
        // without: the chain at the line's first non-whitespace column
        const lineText = index.lineText(line);
        offset = index.lineStart(line) + (lineText.length - lineText.trimStart().length);
        at = index.positionAt(offset);
      }
      const tree = owner.getLanguageService().getNavigationTree(file) as NavNode;
      return { at, chain: enclosingChain(tree, offset, index) };
    },
  ],
```

(`resolveToken` is not needed here; drop it from the import if the typechecker reports it unused. `locate` requires `line`; the `text` branch relies on that.)

- [ ] **Step 6: Create `src/tools/enclosing-symbol.ts`**

```ts
import { z } from 'zod';
import { fileField, workspaceIdField } from './schema.js';
import { relativizer } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const enclosingSymbolTool = {
  name: 'enclosing_symbol',
  readOnly: true,
  description:
    'The declarations containing file:line, outermost first, as {name, kind, line, endLine}: which function/class/method a line is in. Without `text` the chain is taken at the line\'s first non-whitespace column; with `text` at that token (use it on one-line multi-symbol lines).',
  workerKind: 'enclosingSymbol',
  inputSchema: {
    workspaceId: workspaceIdField,
    file: fileField,
    line: z.number().int().min(1).describe('1-based line, as shown by Read/grep.'),
    text: z.string().min(1).optional().describe('Identifier on that line to take the chain at (optional).'),
    occurrence: z.number().int().min(1).optional().describe('Which match when `text` repeats on the line (default 1).'),
  },
  run: async (rt, args: { workspaceId?: string; file: string; line: number; text?: string; occurrence?: number }) => {
    const { result, rootDir, file } = await rt.query<{ at: { line: number; character: number }; chain: unknown[] }>('enclosingSymbol', args);
    return {
      chain: result.chain,
      at: result.at,
      ...(file !== undefined && relativizer(rootDir)(file).external ? { queriedFileExternal: true as const } : {}),
    };
  },
} satisfies ToolDescriptor & { workerKind: string };
```

- [ ] **Step 7: Register and update the lists**

`src/tools/catalog.ts`: import and add `enclosingSymbolTool`. `test/helpers/tool-names.ts`: append `'enclosing_symbol'`. `test/handler-registry.test.ts`: add `'enclosingSymbol'` (sorted).

- [ ] **Step 8: Run typecheck and the full suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS — 6 pure tests, 3 worker tests, 1 tool-level test.

- [ ] **Step 9: Commit**

```bash
git add src test
git commit -m "feat(tools): enclosing_symbol from the navigation-tree span walk"
```

---
### Task 16: `project_diagnostics` and `workspace_diagnostics` (summary logic RED-FIRST)

**RED-FIRST.** Dedup and aggregation are branchy (cross-project duplicates, tie-breaking, empty input). Verified (2026-09-23, all three versions): on the `oop` fixture the compiler reports exactly one diagnostic, `TS2322` at `bad.ts` line 1 column 14, category `Error`; `ts.DiagnosticCategory[category]` yields `Error | Warning | Suggestion | Message`.

**Files:**
- Create: `src/core/diagnostics-summary.ts`, `src/compiler/diagnostic-report.ts`, `src/worker/handlers/diagnostics.ts`, `src/tools/project-diagnostics.ts`, `src/tools/workspace-diagnostics.ts`, `test/diagnostics-summary.test.ts`, `test/diagnostics-tools.test.ts`, `test/tools-diagnostics.test.ts`
- Modify: `src/compiler/diagnostics.ts`, `src/host/runtime.ts`, `src/worker/handlers.ts`, `src/tools/shape.ts`, `src/tools/catalog.ts`, `test/helpers/tool-names.ts`, `test/handler-registry.test.ts`

**Interfaces:**
- Consumes: `LineIndex` (Task 4), `refreshProjects`, `healthy`, `failedOf`, `resolveIn`, `assertOwnerHealthy` (Tasks 1, 3), `capList`.
- Produces:
  - `type Severity = 'error' | 'warning' | 'suggestion' | 'message'`
  - `type DiagnosticReport = { file: string; line: number; character: number; code: number; severity: Severity; message: string; start: number }`
  - `type Summary = { total: number; bySeverity: Partial<Record<Severity, number>>; byCode: { code: number; count: number }[] }`
  - `mergeDiagnostics(...lists): DiagnosticReport[]` (dedup on file+start+code+message, sorted by file then start), `filterSeverity(list, severity?)`, `summarize(list, topCodes = 20): Summary`, `topFiles(list, n = 20): { file: string; count: number }[]`
  - `rawDiagnostics(ls, fileName): any[]` (syntactic + semantic) in `compiler/diagnostics.ts`, now shared by `collectDiagnostics`
  - `reportFile(ls, ts, fileName, indexes): DiagnosticReport[]` in `compiler/diagnostic-report.ts`
  - worker kinds `projectDiagnostics` (`project?`, `files?`, `severity?`, `cap?`) and `workspaceDiagnostics` (`severity?`)
  - `Runtime.query` also absolutizes `files` (string[]) and `project`
  - tools `project_diagnostics`, `workspace_diagnostics`

- [ ] **Step 1: Write the failing pure tests**

`test/diagnostics-summary.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  filterSeverity,
  mergeDiagnostics,
  summarize,
  topFiles,
  type DiagnosticReport,
} from '../src/core/diagnostics-summary.js';

const d = (file: string, start: number, code: number, over: Partial<DiagnosticReport> = {}): DiagnosticReport => ({
  file,
  start,
  code,
  line: 1,
  character: start + 1,
  severity: 'error',
  message: `m${code}`,
  ...over,
});

describe('mergeDiagnostics', () => {
  it('drops a diagnostic reported by two projects (same file, start, code, message)', () => {
    expect(mergeDiagnostics([d('/r/a.ts', 5, 1)], [d('/r/a.ts', 5, 1)])).toHaveLength(1);
  });

  it('keeps diagnostics that differ in code or message at the same position', () => {
    expect(mergeDiagnostics([d('/r/a.ts', 5, 1), d('/r/a.ts', 5, 2), d('/r/a.ts', 5, 1, { message: 'other' })])).toHaveLength(3);
  });

  it('sorts by file, then start, then code', () => {
    const merged = mergeDiagnostics([d('/r/b.ts', 1, 9), d('/r/a.ts', 8, 1), d('/r/a.ts', 2, 7), d('/r/a.ts', 2, 3)]);
    expect(merged.map((x) => `${x.file}:${x.start}:${x.code}`)).toEqual(['/r/a.ts:2:3', '/r/a.ts:2:7', '/r/a.ts:8:1', '/r/b.ts:1:9']);
  });
});

describe('filterSeverity', () => {
  it('keeps only the asked severity, or everything when none is asked', () => {
    const list = [d('/r/a.ts', 1, 1), d('/r/a.ts', 2, 2, { severity: 'warning' })];
    expect(filterSeverity(list, 'warning')).toHaveLength(1);
    expect(filterSeverity(list)).toHaveLength(2);
  });
});

describe('summarize', () => {
  it('counts by severity and by code, most frequent code first, ties broken by code', () => {
    const s = summarize([d('/r/a.ts', 1, 2322), d('/r/a.ts', 2, 2322), d('/r/b.ts', 1, 2304), d('/r/b.ts', 2, 7006, { severity: 'warning' })]);
    expect(s.total).toBe(4);
    expect(s.bySeverity).toEqual({ error: 3, warning: 1 });
    expect(s.byCode).toEqual([
      { code: 2322, count: 2 },
      { code: 2304, count: 1 },
      { code: 7006, count: 1 },
    ]);
  });

  it('limits byCode to the top N', () => {
    const list = Array.from({ length: 30 }, (_, i) => d('/r/a.ts', i, 1000 + i));
    expect(summarize(list, 5).byCode).toHaveLength(5);
    expect(summarize(list, 5).total).toBe(30);
  });

  it('an empty list is a zero summary, not an error', () => {
    expect(summarize([])).toEqual({ total: 0, bySeverity: {}, byCode: [] });
  });
});

describe('topFiles', () => {
  it('ranks files by diagnostic count, ties by path, limited to N', () => {
    const list = [d('/r/b.ts', 1, 1), d('/r/a.ts', 1, 1), d('/r/a.ts', 2, 1), d('/r/c.ts', 1, 1)];
    expect(topFiles(list, 2)).toEqual([
      { file: '/r/a.ts', count: 2 },
      { file: '/r/b.ts', count: 1 },
    ]);
  });
});
```

- [ ] **Step 2: Write the failing worker-level tests**

`test/diagnostics-tools.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { basename, resolve } from 'node:path';
import { normalizePath } from '../src/core/paths.js';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';

const oopTsconfig = resolve('test/fixtures/oop/tsconfig.json');
const bad = resolve('test/fixtures/oop/src/bad.ts');
const shapes = resolve('test/fixtures/oop/src/shapes.ts');

let sup: Supervisor;
afterEach(() => sup?.killAll());

type Diag = { file: string; line: number; character: number; code: number; severity: string; message: string };
type Project = {
  items: Diag[];
  total: number;
  truncated: boolean;
  summary: { total: number; bySeverity: Record<string, number>; byCode: { code: number; count: number }[] };
  unchecked?: string[];
};
async function ask(kind: string, extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  sup ??= new Supervisor();
  if (!sup.has('ws_1')) await sup.spawn('ws_1', oopTsconfig);
  return (await sup.request('ws_1', { kind, ...extra })) as Record<string, unknown>;
}

describe('projectDiagnostics', () => {
  it('reports the one known error with line, character, code, severity and message', async () => {
    const r = (await ask('projectDiagnostics')) as unknown as Project;
    expect(r.total).toBe(1);
    expect(r.items[0]).toMatchObject({ line: 1, character: 14, code: 2322, severity: 'error' });
    expect(basename(r.items[0]!.file)).toBe('bad.ts');
    expect(r.items[0]!.message).toMatch(/not assignable/);
    expect(r.summary).toEqual({ total: 1, bySeverity: { error: 1 }, byCode: [{ code: 2322, count: 1 }] });
  });

  it('files: checks exactly those files (compile_check), each by its owner', async () => {
    const hit = (await ask('projectDiagnostics', { files: [normalizePath(bad)] })) as unknown as Project;
    expect(hit.total).toBe(1);
    const clean = (await ask('projectDiagnostics', { files: [normalizePath(shapes)] })) as unknown as Project;
    expect(clean.total).toBe(0);
    expect(clean.summary.total).toBe(0);
  });

  it('a file no project owns is reported in `unchecked`, not treated as clean and not an error', async () => {
    const r = (await ask('projectDiagnostics', { files: [normalizePath(resolve('test/fixtures/oop/src/missing.ts'))] })) as unknown as Project;
    expect(r.total).toBe(0);
    expect(r.unchecked).toHaveLength(1);
  });

  it('severity filters both the details and the summary', async () => {
    const none = (await ask('projectDiagnostics', { severity: 'warning' })) as unknown as Project;
    expect(none.total).toBe(0);
    expect(none.summary.total).toBe(0);
    const errors = (await ask('projectDiagnostics', { severity: 'error' })) as unknown as Project;
    expect(errors.total).toBe(1);
  });

  it('project: restricts to one project by its tsconfig path; an unknown project lists the loaded ones', async () => {
    const ok = (await ask('projectDiagnostics', { project: normalizePath(oopTsconfig) })) as unknown as Project;
    expect(ok.total).toBe(1);
    const err = (await ask('projectDiagnostics', { project: normalizePath(resolve('test/fixtures/oop/nope.json')) }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('InvalidArgument');
    expect(err.message).toMatch(/loaded projects: .*tsconfig\.json/);
  });

  it('total is the true count and cap limits the items', async () => {
    const r = (await ask('projectDiagnostics', { cap: 1 })) as unknown as Project;
    expect(r.items).toHaveLength(1);
    expect(r.truncated).toBe(false); // exactly one diagnostic exists
  });
});

describe('workspaceDiagnostics', () => {
  it('is summary only: counts, the worst files, and how much was checked; never a diagnostic list', async () => {
    const r = (await ask('workspaceDiagnostics')) as {
      summary: { total: number; byCode: { code: number; count: number }[] };
      topFiles: { file: string; count: number }[];
      filesChecked: number;
      filesWithDiagnostics: number;
      items?: unknown;
    };
    expect(r.summary).toMatchObject({ total: 1, byCode: [{ code: 2322, count: 1 }] });
    expect(r.topFiles).toHaveLength(1);
    expect(basename(r.topFiles[0]!.file)).toBe('bad.ts');
    expect(r.filesChecked).toBeGreaterThanOrEqual(4);
    expect(r.filesWithDiagnostics).toBe(1);
    expect(r).not.toHaveProperty('items');
  });
});
```

`test/tools-diagnostics.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { projectDiagnosticsTool } from '../src/tools/project-diagnostics.js';
import { workspaceDiagnosticsTool } from '../src/tools/workspace-diagnostics.js';

const oopTsconfig = resolve('test/fixtures/oop/tsconfig.json');

let rt: Runtime;
beforeEach(async () => {
  rt = new Runtime(createApplyIo);
  await rt.load(oopTsconfig);
});
afterEach(() => rt.dispose());

describe('project_diagnostics (agent-facing)', () => {
  it('groups by relative file and carries a summary; `files` accepts workspace-relative paths', async () => {
    const r = (await projectDiagnosticsTool.run(rt, { files: ['src/bad.ts', 'src/shapes.ts'] })) as {
      results: Record<string, { line: number; character: number; code: number; severity: string; message: string }[]>;
      total: number;
      summary: { total: number };
    };
    expect(Object.keys(r.results)).toEqual(['src/bad.ts']);
    expect(r.results['src/bad.ts']![0]).toMatchObject({ line: 1, character: 14, code: 2322, severity: 'error' });
    expect(r).toMatchObject({ total: 1, summary: { total: 1 } });
  });

  it('an unowned workspace-relative file is listed relative in `unchecked`', async () => {
    const r = (await projectDiagnosticsTool.run(rt, { files: ['src/missing.ts'] })) as { unchecked?: string[] };
    expect(r.unchecked).toEqual(['src/missing.ts']);
  });
});

describe('workspace_diagnostics (agent-facing)', () => {
  it('returns relative top files and the summary, and no details', async () => {
    const r = (await workspaceDiagnosticsTool.run(rt, {})) as { topFiles: { file: string; count: number }[]; summary: { total: number }; results?: unknown };
    expect(r.topFiles).toEqual([{ file: 'src/bad.ts', count: 1 }]);
    expect(r.summary.total).toBe(1);
    expect(r).not.toHaveProperty('results');
  });
});
```

- [ ] **Step 3: Run and confirm failure**

Run: `npx vitest run test/diagnostics-summary.test.ts test/diagnostics-tools.test.ts test/tools-diagnostics.test.ts`
Expected: FAIL — `../src/core/diagnostics-summary.js` does not exist; unknown request kinds; tool modules missing.

- [ ] **Step 4: Implement `src/core/diagnostics-summary.ts`**

```ts
import { pathKey } from './paths.js';

// Pure: dedup, filter and aggregate diagnostic reports. The worker produces the reports; nothing
// here touches a compiler.

export type Severity = 'error' | 'warning' | 'suggestion' | 'message';

export type DiagnosticReport = {
  file: string;
  line: number;
  character: number;
  code: number;
  severity: Severity;
  message: string;
  start: number;
};

export type Summary = { total: number; bySeverity: Partial<Record<Severity, number>>; byCode: { code: number; count: number }[] };

export const SEVERITIES: readonly Severity[] = ['error', 'warning', 'suggestion', 'message'];

/** Concatenate, drop duplicates (same file, start, code, message; first wins), sort by file, start, code. */
export function mergeDiagnostics(...lists: DiagnosticReport[][]): DiagnosticReport[] {
  const seen = new Map<string, DiagnosticReport>();
  for (const list of lists) {
    for (const d of list) {
      const key = `${pathKey(d.file)}:${d.start}:${d.code}:${d.message}`;
      if (!seen.has(key)) seen.set(key, d);
    }
  }
  return [...seen.values()].sort((a, b) => {
    const ka = pathKey(a.file);
    const kb = pathKey(b.file);
    return ka < kb ? -1 : ka > kb ? 1 : a.start - b.start || a.code - b.code;
  });
}

export function filterSeverity(list: DiagnosticReport[], severity?: Severity): DiagnosticReport[] {
  return severity ? list.filter((d) => d.severity === severity) : list;
}

export function summarize(list: DiagnosticReport[], topCodes = 20): Summary {
  const bySeverity: Partial<Record<Severity, number>> = {};
  const codes = new Map<number, number>();
  for (const d of list) {
    bySeverity[d.severity] = (bySeverity[d.severity] ?? 0) + 1;
    codes.set(d.code, (codes.get(d.code) ?? 0) + 1);
  }
  const byCode = [...codes]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || a.code - b.code)
    .slice(0, topCodes);
  return { total: list.length, bySeverity, byCode };
}

export function topFiles(list: DiagnosticReport[], n = 20): { file: string; count: number }[] {
  const counts = new Map<string, { file: string; count: number }>();
  for (const d of list) {
    const key = pathKey(d.file);
    const entry = counts.get(key);
    if (entry) entry.count++;
    else counts.set(key, { file: d.file, count: 1 });
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || (pathKey(a.file) < pathKey(b.file) ? -1 : 1))
    .slice(0, n);
}
```

- [ ] **Step 5: Share the raw collector and add the report builder**

In `src/compiler/diagnostics.ts` add `rawDiagnostics` and make `collectDiagnostics` use it (its output is unchanged):

```ts
/** Syntactic then semantic diagnostics of one file, exactly as the compiler reports them. */
export function rawDiagnostics(ls: Ls, fileName: string): any[] {
  return [...(ls.getSyntacticDiagnostics(fileName) ?? []), ...(ls.getSemanticDiagnostics(fileName) ?? [])];
}

export function collectDiagnostics(ls: Ls, ts: any, fileNames: string[]): Diagnostic[] {
  return fileNames.flatMap((fileName) =>
    rawDiagnostics(ls, fileName).map(
      (d: any): Diagnostic => ({
        file: normalizePath(d.file?.fileName ?? fileName),
        code: d.code,
        message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
        start: d.start,
      }),
    ),
  );
}
```

`src/compiler/diagnostic-report.ts`:

```ts
import { normalizePath } from '../core/paths.js';
import type { DiagnosticReport, Severity } from '../core/diagnostics-summary.js';
import { LineIndex } from '../core/position.js';
import { rawDiagnostics } from './diagnostics.js';

// The AGENT-facing diagnostic shape (line/character/severity, capped message). collectDiagnostics
// stays the one place the position-insensitive delta identity is built; this only adds presentation.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ls = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ts = any;

const MESSAGE_LIMIT = 300;

export function reportFile(ls: Ls, ts: Ts, fileName: string, indexes: Map<string, LineIndex>): DiagnosticReport[] {
  return rawDiagnostics(ls, fileName).map((d): DiagnosticReport => {
    const file = normalizePath(d.file?.fileName ?? fileName);
    let index = indexes.get(file);
    if (!index) {
      index = new LineIndex(d.file?.text ?? '');
      indexes.set(file, index);
    }
    const start: number = d.start ?? 0;
    const { line, character } = index.positionAt(start);
    const message = ts.flattenDiagnosticMessageText(d.messageText, '\n') as string;
    return {
      file,
      line,
      character,
      code: d.code as number,
      severity: (ts.DiagnosticCategory[d.category] as string).toLowerCase() as Severity,
      message: message.length > MESSAGE_LIMIT ? `${message.slice(0, MESSAGE_LIMIT)}…` : message,
      start,
    };
  });
}
```

- [ ] **Step 6: Implement `src/worker/handlers/diagnostics.ts`**

```ts
import { capList } from '../../core/caps.js';
import {
  filterSeverity,
  mergeDiagnostics,
  summarize,
  topFiles,
  SEVERITIES,
  type DiagnosticReport,
  type Severity,
} from '../../core/diagnostics-summary.js';
import { normalizePath, pathKey } from '../../core/paths.js';
import { InvalidArgumentError } from '../../core/request-errors.js';
import { USAGE_DEFAULT_CAP } from '../../core/results.js';
import { NoOwnerError } from '../../core/ownership.js';
import type { ProjectHost } from '../../compiler/project.js';
import { reportFile } from '../../compiler/diagnostic-report.js';
import { LineIndex } from '../../core/position.js';
import {
  assertOwnerHealthy,
  failedOf,
  healthy,
  refreshProjects,
  resolveIn,
  type Handler,
  type WorkerRequest,
  type WorkerState,
} from '../context.js';

type Target = { p: ProjectHost; files: string[] };

// Yields to the event loop after each file: a whole-project pass is long-running and must not
// starve other requests queued to this workspace's worker (same rule as diagnosticsByOwner).
async function reportsFor(state: WorkerState, targets: Target[]): Promise<DiagnosticReport[]> {
  const indexes = new Map<string, LineIndex>();
  const lists: DiagnosticReport[][] = [];
  for (const { p, files } of targets) {
    const ls = p.getLanguageService();
    for (const f of files) {
      lists.push(reportFile(ls, state.ts, f, indexes));
      await new Promise<void>((r) => setImmediate(r));
    }
  }
  return mergeDiagnostics(...lists);
}

function severityOf(req: WorkerRequest): Severity | undefined {
  if (req.severity === undefined) return undefined;
  if (!SEVERITIES.includes(req.severity as Severity)) {
    throw new InvalidArgumentError(`severity must be one of ${SEVERITIES.join(', ')}; got ${JSON.stringify(req.severity)}`);
  }
  return req.severity as Severity;
}

export const DIAGNOSTICS_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'projectDiagnostics',
    async (state, req) => {
      const severity = severityOf(req);
      const { projects: all } = refreshProjects(state);
      const unchecked: string[] = [];
      let targets: Target[];
      if (Array.isArray(req.files) && req.files.length > 0) {
        // each file is answered by its OWNER; a file no project owns is reported, never called clean
        const byOwner = new Map<ProjectHost, string[]>();
        for (const raw of req.files) {
          const f = normalizePath(String(raw));
          try {
            const owner = resolveIn(all, f);
            assertOwnerHealthy(state, owner);
            byOwner.set(owner, [...(byOwner.get(owner) ?? []), f]);
          } catch (e) {
            if (!(e instanceof NoOwnerError)) throw e;
            unchecked.push(f);
          }
        }
        targets = [...byOwner].map(([p, files]) => ({ p, files }));
      } else if (typeof req.project === 'string') {
        const want = pathKey(normalizePath(req.project));
        const p = all.find((x) => pathKey(x.node.path) === want);
        if (!p) {
          throw new InvalidArgumentError(
            `unknown project ${req.project}; loaded projects: ${all.map((x) => x.node.path).join(', ')}`,
          );
        }
        assertOwnerHealthy(state, p);
        targets = [{ p, files: p.node.fileNames }];
      } else {
        targets = healthy(state, all).map((p) => ({ p, files: p.node.fileNames }));
      }
      const reports = filterSeverity(await reportsFor(state, targets), severity);
      const capped = capList(reports, (req.cap as number | undefined) ?? USAGE_DEFAULT_CAP);
      const failed = failedOf(state);
      return {
        items: capped.items,
        total: capped.total,
        omitted: capped.omitted,
        truncated: capped.truncated,
        summary: summarize(reports),
        ...(unchecked.length > 0 ? { unchecked } : {}),
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
  [
    'workspaceDiagnostics',
    async (state, req) => {
      const severity = severityOf(req);
      const { projects: all } = refreshProjects(state);
      const targets = healthy(state, all).map((p) => ({ p, files: p.node.fileNames }));
      const reports = filterSeverity(await reportsFor(state, targets), severity);
      const checked = new Set(targets.flatMap((t) => t.files.map(pathKey)));
      const failed = failedOf(state);
      return {
        summary: summarize(reports),
        topFiles: topFiles(reports),
        filesChecked: checked.size,
        filesWithDiagnostics: new Set(reports.map((r) => pathKey(r.file))).size,
        projects: targets.length,
        ...(failed.length > 0 ? { failed } : {}),
      };
    },
  ],
]);
```

Register `DIAGNOSTICS_HANDLERS` in `src/worker/handlers.ts`.

- [ ] **Step 7: Make `Runtime.query` absolutize `files` and `project`** (in `src/host/runtime.ts`)

Replace the body of `query` after the `#requireRunning` line:

```ts
    const abs = (p: string): string => normalizePath(isAbsolute(p) ? p : resolve(entry.rootDir, p));
    const file = typeof rest.file === 'string' ? abs(rest.file) : undefined;
    const files = Array.isArray(rest.files) ? (rest.files as unknown[]).map((f) => abs(String(f))) : undefined;
    const project = typeof rest.project === 'string' ? abs(rest.project) : undefined;
    const result = await this.supervisor.request<T>(entry.id, {
      kind,
      ...rest,
      ...(file !== undefined ? { file } : {}),
      ...(files !== undefined ? { files } : {}),
      ...(project !== undefined ? { project } : {}),
    });
    return { result, rootDir: entry.rootDir, ...(file !== undefined ? { file } : {}) };
```

- [ ] **Step 8: Add the shaping helpers to `src/tools/shape.ts`**

```ts
import type { DiagnosticReport, Summary } from '../core/diagnostics-summary.js';

export type RawDiagnostics = {
  items: DiagnosticReport[];
  total: number;
  omitted: number;
  truncated: boolean;
  summary: Summary;
  unchecked?: string[];
  failed?: FailedProject[];
};

export function diagnosticsResult(raw: RawDiagnostics, rootDir: string) {
  const rel = relativizer(rootDir);
  const results = Object.create(null) as Record<
    string,
    { line: number; character: number; code: number; severity: string; message: string }[]
  >;
  const external: string[] = [];
  for (const d of raw.items) {
    const r = rel(d.file);
    (results[r.path] ??= []).push({ line: d.line, character: d.character, code: d.code, severity: d.severity, message: d.message });
    if (r.external && !external.includes(r.path)) external.push(r.path);
  }
  return {
    results,
    total: raw.total,
    omitted: raw.omitted,
    truncated: raw.truncated,
    summary: raw.summary,
    ...(raw.unchecked && raw.unchecked.length > 0 ? { unchecked: raw.unchecked.map((f) => rel(f).path) } : {}),
    ...(raw.failed && raw.failed.length > 0 ? { failed: raw.failed.map((f) => ({ ...f, project: rel(f.project).path })) } : {}),
    ...(external.length > 0 ? { external } : {}),
  };
}

export type RawWorkspaceDiagnostics = {
  summary: Summary;
  topFiles: { file: string; count: number }[];
  filesChecked: number;
  filesWithDiagnostics: number;
  projects: number;
  failed?: FailedProject[];
};

export function workspaceDiagnosticsResult(raw: RawWorkspaceDiagnostics, rootDir: string) {
  const rel = relativizer(rootDir);
  return {
    summary: raw.summary,
    topFiles: raw.topFiles.map((f) => ({ file: rel(f.file).path, count: f.count })),
    filesChecked: raw.filesChecked,
    filesWithDiagnostics: raw.filesWithDiagnostics,
    projects: raw.projects,
    ...(raw.failed && raw.failed.length > 0 ? { failed: raw.failed.map((f) => ({ ...f, project: rel(f.project).path })) } : {}),
  };
}
```

- [ ] **Step 9: Create the two tool descriptors**

`src/tools/project-diagnostics.ts`:

```ts
import { z } from 'zod';
import { capField, workspaceIdField } from './schema.js';
import { diagnosticsResult, type RawDiagnostics } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const projectDiagnosticsTool = {
  name: 'project_diagnostics',
  readOnly: true,
  description:
    'Compiler errors/warnings, grouped by file as {line, character, code, severity, message}, with a summary of counts by code and severity (true counts even when capped). `files` checks exactly those files (use it after an edit); `project` restricts to one tsconfig; default is every project. Files no project owns are listed in `unchecked`.',
  workerKind: 'projectDiagnostics',
  inputSchema: {
    workspaceId: workspaceIdField,
    project: z.string().optional().describe('Workspace-relative or absolute tsconfig path of one project.'),
    files: z.array(z.string()).optional().describe('Workspace-relative or absolute files to check (each by its owning project).'),
    severity: z.enum(['error', 'warning', 'suggestion', 'message']).optional().describe('Keep only this severity.'),
    cap: capField,
  },
  run: async (
    rt,
    args: { workspaceId?: string; project?: string; files?: string[]; severity?: 'error' | 'warning' | 'suggestion' | 'message'; cap?: number },
  ) => {
    const { result, rootDir } = await rt.query<RawDiagnostics>('projectDiagnostics', args);
    return diagnosticsResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };
```

`src/tools/workspace-diagnostics.ts`:

```ts
import { z } from 'zod';
import { workspaceIdField } from './schema.js';
import { workspaceDiagnosticsResult, type RawWorkspaceDiagnostics } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const workspaceDiagnosticsTool = {
  name: 'workspace_diagnostics',
  readOnly: true,
  description:
    'Health of the whole workspace in one small answer: diagnostic counts by code and severity, the worst files, and how many files were checked. Never lists individual diagnostics: follow up with project_diagnostics(files=[...]).',
  workerKind: 'workspaceDiagnostics',
  inputSchema: {
    workspaceId: workspaceIdField,
    severity: z.enum(['error', 'warning', 'suggestion', 'message']).optional().describe('Count only this severity.'),
  },
  run: async (rt, args: { workspaceId?: string; severity?: 'error' | 'warning' | 'suggestion' | 'message' }) => {
    const { result, rootDir } = await rt.query<RawWorkspaceDiagnostics>('workspaceDiagnostics', args);
    return workspaceDiagnosticsResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };
```

- [ ] **Step 10: Register and update the lists**

`src/tools/catalog.ts`: import and add both tools. `test/helpers/tool-names.ts`: append `'project_diagnostics'` and `'workspace_diagnostics'`. `test/handler-registry.test.ts`: add `'projectDiagnostics'` and `'workspaceDiagnostics'` (sorted).

- [ ] **Step 11: Run typecheck and the full suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS — 8 pure tests, 7 worker tests, 3 tool-level tests; `apply-delta*.test.ts` still green (`collectDiagnostics` output unchanged).

- [ ] **Step 12: Commit**

```bash
git add src test
git commit -m "feat(tools): project_diagnostics and summary-only workspace_diagnostics"
```

---

### Task 17: `diagnostic_details`

Verified on all three versions (2026-09-23): for `export const y = greetin;` (with `greeting` in scope) the compiler reports `TS2552` and `getCodeFixesAtPosition(file, start, end, [2552], {}, {})` returns one fix `{fixName: 'spelling', description: "Change spelling to 'greeting'"}`; for the `oop` fixture's `TS2322` it returns `[]`.

**Files:**
- Create: `src/tools/diagnostic-details.ts`, `test/diagnostic-details.test.ts`
- Modify: `src/core/request-errors.ts`, `src/core/error-codes.ts`, `src/worker/handlers/diagnostics.ts`, `src/tools/shape.ts`, `src/tools/catalog.ts`, `test/helpers/tool-names.ts`, `test/handler-registry.test.ts`

**Interfaces:**
- Consumes: `rawDiagnostics` (Task 16), `LineIndex` (Task 4), `ownerOf`, `sourceOf` (Tasks 1, 6).
- Produces:
  - `class NoDiagnosticError extends Error` (code `NoDiagnostic`)
  - worker kind `diagnosticDetails` (`file`, `line`, `code`, optional `text`) → `{ diagnostic: { line, character, code, severity, message }, fixes: { fixName: string; fixId?: string; description: string }[], related?: { file?: string; line?: number; message: string }[], matches?: number }`
  - `diagnosticDetailsResult(raw, rootDir)`; tool `diagnostic_details`

- [ ] **Step 1: Write the failing tests**

`test/diagnostic-details.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { diagnosticDetailsTool } from '../src/tools/diagnostic-details.js';

let sup: Supervisor;
let rt: Runtime | undefined;
const scratch: string[] = [];
afterEach(() => {
  sup?.killAll();
  rt?.dispose();
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

// A scratch copy of the oop fixture plus a file with a spelling mistake (which HAS a code fix).
function workspace(): string {
  const dir = mkdtempSync(join(resolve('test/fixtures'), '.tmp-details-'));
  scratch.push(dir);
  cpSync(resolve('test/fixtures/oop'), dir, { recursive: true, filter: (s) => !s.includes('node_modules') });
  writeFileSync(join(dir, 'src/typo.ts'), 'export const greeting = 1;\nexport const y = greetin;\n');
  return dir;
}

type Details = {
  diagnostic: { line: number; character: number; code: number; severity: string; message: string };
  fixes: { fixName: string; fixId?: string; description: string }[];
  matches?: number;
};

describe('diagnosticDetails', () => {
  it('lists the available code fixes for a diagnostic found by file, line and code', async () => {
    const dir = workspace();
    sup = new Supervisor();
    await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
    const r = (await sup.request('ws_1', { kind: 'diagnosticDetails', file: join(dir, 'src/typo.ts'), line: 2, code: 2552 })) as Details;
    expect(r.diagnostic).toMatchObject({ line: 2, code: 2552, severity: 'error' });
    expect(r.diagnostic.message).toMatch(/greetin/);
    expect(r.fixes.map((f) => f.fixName)).toEqual(['spelling']);
    expect(r.fixes[0]!.description).toBe("Change spelling to 'greeting'");
  });

  it('a diagnostic with no available fix answers an empty list, not an error', async () => {
    const dir = workspace();
    sup = new Supervisor();
    await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
    const r = (await sup.request('ws_1', { kind: 'diagnosticDetails', file: join(dir, 'src/bad.ts'), line: 1, code: 2322 })) as Details;
    expect(r.diagnostic.code).toBe(2322);
    expect(r.fixes).toEqual([]);
  });

  it('no such diagnostic on that line is NoDiagnostic, listing the codes that ARE on the line', async () => {
    const dir = workspace();
    sup = new Supervisor();
    await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
    const err = (await sup
      .request('ws_1', { kind: 'diagnosticDetails', file: join(dir, 'src/bad.ts'), line: 1, code: 9999 })
      .catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('NoDiagnostic');
    expect(err.message).toMatch(/2322/);
  });
});

describe('diagnostic_details (agent-facing)', () => {
  it('takes fields straight from a project_diagnostics hit and answers with a workspace-relative path', async () => {
    const dir = workspace();
    rt = new Runtime(createApplyIo);
    await rt.load(join(dir, 'tsconfig.json'));
    const r = (await diagnosticDetailsTool.run(rt, { file: 'src/typo.ts', line: 2, code: 2552 })) as Details & { file: string };
    expect(r.file).toBe('src/typo.ts');
    expect(r.fixes[0]).toMatchObject({ fixName: 'spelling' });
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/diagnostic-details.test.ts`
Expected: FAIL — unknown request kind `diagnosticDetails`; tool module missing.

- [ ] **Step 3: Add `NoDiagnosticError` and its code**

Append to `src/core/request-errors.ts`:

```ts
/** No diagnostic with that code starts on that line. `onLine` lists the codes that do. */
export class NoDiagnosticError extends Error {
  constructor(file: string, line: number, code: number, onLine: number[]) {
    super(
      `no diagnostic ${code} on ${file}:${line}` +
        (onLine.length > 0 ? `; diagnostics on that line: ${onLine.join(', ')}` : '; that line has no diagnostics'),
    );
    this.name = 'NoDiagnosticError';
  }
}
```

In `src/core/error-codes.ts` add `| 'NoDiagnostic'` and `NoDiagnosticError: 'NoDiagnostic', // core/request-errors.ts`.

- [ ] **Step 4: Add the kind to `src/worker/handlers/diagnostics.ts`**

Add imports `rawDiagnostics` from `../../compiler/diagnostics.js`, `NoDiagnosticError` from `../../core/request-errors.js`, `ownerOf, sourceOf` from `../context.js`, and add to the map:

```ts
  [
    'diagnosticDetails',
    (state, req) => {
      const ts = state.ts as { flattenDiagnosticMessageText(m: unknown, nl: string): string; DiagnosticCategory: Record<number, string> };
      const file = normalizePath(String(req.file));
      const code = Number(req.code);
      const line = Number(req.line);
      if (!Number.isInteger(code) || !Number.isInteger(line)) {
        throw new InvalidArgumentError('`line` and `code` must be integers (copy them from a project_diagnostics hit)');
      }
      const owner = ownerOf(state, file);
      const text = sourceOf(owner, file);
      const index = new LineIndex(text);
      const ls = owner.getLanguageService();
      type D = { file?: { fileName: string; text: string }; start?: number; length?: number; code: number; category: number; messageText: unknown; relatedInformation?: D[] };
      const here = (rawDiagnostics(ls, file) as D[]).filter(
        (d) => d.start !== undefined && d.file !== undefined && normalizePath(d.file.fileName) === file && index.positionAt(d.start).line === line,
      );
      const matches = here.filter((d) => d.code === code);
      if (matches.length === 0) throw new NoDiagnosticError(file, line, code, [...new Set(here.map((d) => d.code))]);
      // several with that code on the line: the one whose span is exactly `text`, else the first
      const chosen =
        (typeof req.text === 'string' ? matches.find((d) => text.slice(d.start!, d.start! + (d.length ?? 0)) === req.text) : undefined) ?? matches[0]!;
      const start = chosen.start!;
      const fixes = (ls.getCodeFixesAtPosition(file, start, start + (chosen.length ?? 0), [code], {}, {}) ?? []) as {
        fixName: string;
        fixId?: unknown;
        description: string;
      }[];
      const pos = index.positionAt(start);
      const related = (chosen.relatedInformation ?? []).slice(0, 5).map((r) => ({
        ...(r.file ? { file: normalizePath(r.file.fileName), line: new LineIndex(r.file.text).positionAt(r.start ?? 0).line } : {}),
        message: ts.flattenDiagnosticMessageText(r.messageText, '\n'),
      }));
      return {
        diagnostic: {
          line: pos.line,
          character: pos.character,
          code,
          severity: ts.DiagnosticCategory[chosen.category]!.toLowerCase(),
          message: ts.flattenDiagnosticMessageText(chosen.messageText, '\n'),
        },
        fixes: fixes.map((f) => ({
          fixName: f.fixName,
          ...(typeof f.fixId === 'string' ? { fixId: f.fixId } : {}),
          description: f.description,
        })),
        ...(related.length > 0 ? { related } : {}),
        ...(matches.length > 1 ? { matches: matches.length } : {}),
        file,
      };
    },
  ],
```

- [ ] **Step 5: Add `diagnosticDetailsResult` to `src/tools/shape.ts`**

```ts
export type RawDiagnosticDetails = {
  file: string;
  diagnostic: { line: number; character: number; code: number; severity: string; message: string };
  fixes: { fixName: string; fixId?: string; description: string }[];
  related?: { file?: string; line?: number; message: string }[];
  matches?: number;
};

export function diagnosticDetailsResult(raw: RawDiagnosticDetails, rootDir: string) {
  const rel = relativizer(rootDir);
  return {
    file: rel(raw.file).path,
    diagnostic: raw.diagnostic,
    fixes: raw.fixes,
    ...(raw.related ? { related: raw.related.map((r) => ({ ...r, ...(r.file ? { file: rel(r.file).path } : {}) })) } : {}),
    ...(raw.matches ? { matches: raw.matches } : {}),
  };
}
```

- [ ] **Step 6: Create `src/tools/diagnostic-details.ts`**

```ts
import { z } from 'zod';
import { fileField, workspaceIdField } from './schema.js';
import { diagnosticDetailsResult, type RawDiagnosticDetails } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const diagnosticDetailsTool = {
  name: 'diagnostic_details',
  readOnly: true,
  description:
    'Available code fixes for one diagnostic: pass `file`, `line` and `code` exactly as project_diagnostics reported them. Returns the diagnostic plus {fixName, fixId?, description} per fix (empty when none) and any related information. NoDiagnostic lists the codes that ARE on that line.',
  workerKind: 'diagnosticDetails',
  inputSchema: {
    workspaceId: workspaceIdField,
    file: fileField,
    line: z.number().int().min(1).describe('1-based line of the diagnostic.'),
    code: z.number().int().describe('Diagnostic code, e.g. 2552.'),
    text: z.string().min(1).optional().describe('Exact text of the span, to pick between several diagnostics with the same code on the line.'),
  },
  run: async (rt, args: { workspaceId?: string; file: string; line: number; code: number; text?: string }) => {
    const { result, rootDir } = await rt.query<RawDiagnosticDetails>('diagnosticDetails', args);
    return diagnosticDetailsResult(result, rootDir);
  },
} satisfies ToolDescriptor & { workerKind: string };
```

- [ ] **Step 7: Register and update the lists**

`src/tools/catalog.ts`: import and add `diagnosticDetailsTool`. `test/helpers/tool-names.ts`: append `'diagnostic_details'`. `test/handler-registry.test.ts`: add `'diagnosticDetails'` (sorted).

- [ ] **Step 8: Run typecheck and the full suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS — 3 worker tests and 1 tool-level test.

- [ ] **Step 9: Commit**

```bash
git add src test
git commit -m "feat(tools): diagnostic_details lists the code fixes for a reported diagnostic"
```

---

### Task 18: `get_syntax_tree` (canonical kind names RED-FIRST)

**RED-FIRST for the name map.** Verified on all three versions (2026-09-23): the enum's reverse lookup `ts.SyntaxKind[kind]` returns the wrong name for aliased values (`EqualsToken` → `"FirstAssignment"`, `BreakKeyword` → `"FirstKeyword"`); resolving each value to its first non-`First*`/`Last*` name gives `EqualsToken`, `BreakKeyword`, `Identifier`, `SourceFile` on every version, and no value has *only* marker names. `ts.forEachChild` stops as soon as its callback returns a truthy value, so every visitor below uses a braced body.

**Files:**
- Create: `src/core/syntax-kind-names.ts`, `src/worker/handlers/structure.ts`, `src/tools/get-syntax-tree.ts`, `test/syntax-kind-names.test.ts`, `test/syntax-tree.test.ts`
- Modify: `src/worker/handlers.ts`, `src/tools/catalog.ts`, `test/helpers/tool-names.ts`, `test/handler-registry.test.ts`, `test/tools-navigation.test.ts`

**Interfaces:**
- Consumes: `LineIndex` (Task 4), `sourceOf`, `ownerOf`, `locate`-free region resolution (Task 6).
- Produces:
  - `buildKindNamer(syntaxKind: Record<string, unknown>): (kind: number) => string`
  - worker kind `syntaxTree` (`file`, `line?`, `endLine?`, `depth?` default 3, `cap?` default 300 nodes) → `{ tree: TreeNode, nodes: number, truncated?: true }` with `type TreeNode = { kind: string; line: number; endLine: number; text?: string; children?: TreeNode[] }`
  - tool `get_syntax_tree`

- [ ] **Step 1: Write the failing pure tests**

`test/syntax-kind-names.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { buildKindNamer } from '../src/core/syntax-kind-names.js';

// Shaped like a TypeScript numeric enum object: forward names, plus reverse number→name strings.
const ENUM = {
  A: 1,
  FirstMarker: 1,
  B: 2,
  LastMarker: 2,
  C: 3,
  FirstOnly: 9,
  // reverse mappings, as a real enum object carries them (must be ignored)
  1: 'FirstMarker',
  2: 'LastMarker',
  3: 'C',
  9: 'FirstOnly',
};

describe('buildKindNamer', () => {
  const name = buildKindNamer(ENUM);

  it('names a value by its first non-marker name, even when a First*/Last* alias is declared after it', () => {
    expect(name(1)).toBe('A');
    expect(name(2)).toBe('B');
  });

  it('names an unaliased value directly', () => {
    expect(name(3)).toBe('C');
  });

  it('falls back to the marker name when a value has only markers', () => {
    expect(name(9)).toBe('FirstOnly');
  });

  it('a marker declared BEFORE the real name does not win', () => {
    expect(buildKindNamer({ FirstX: 5, X: 5 })(5)).toBe('X');
  });

  it('an unknown value is labelled, never undefined', () => {
    expect(name(99)).toBe('Unknown(99)');
  });
});
```

- [ ] **Step 2: Write the failing worker-level tests**

`test/syntax-tree.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { Supervisor, WorkerRemoteError } from '../src/host/supervisor.js';
import { at } from './helpers/at.js';

const flatTsconfig = resolve('test/fixtures/flat/tsconfig.json');
const flatIdx = resolve('test/fixtures/flat/src/index.ts');
const oopTsconfig = resolve('test/fixtures/oop/tsconfig.json');
const use = resolve('test/fixtures/oop/src/use.ts');

let sup: Supervisor;
afterEach(() => sup?.killAll());

type Node = { kind: string; line: number; endLine: number; text?: string; children?: Node[] };
type Tree = { tree: Node; nodes: number; truncated?: true };
async function tree(tsconfig: string, extra: Record<string, unknown>): Promise<Tree> {
  sup = new Supervisor();
  await sup.spawn('ws_1', tsconfig);
  return (await sup.request('ws_1', { kind: 'syntaxTree', ...extra })) as Tree;
}
const kinds = (n: Node | undefined) => (n?.children ?? []).map((c) => c.kind);
const walk = (n: Node, out: Node[] = []): Node[] => {
  out.push(n);
  for (const c of n.children ?? []) walk(c, out);
  return out;
};

describe('syntaxTree', () => {
  it('the root is the SourceFile and its children are the top-level statements', async () => {
    const r = await tree(flatTsconfig, { file: flatIdx });
    expect(r.tree.kind).toBe('SourceFile');
    expect(kinds(r.tree)).toEqual(expect.arrayContaining(['FunctionDeclaration', 'VariableStatement']));
    expect(r.tree).toMatchObject({ line: 1 });
  });

  it('depth bounds the tree: 0 is the root alone, 1 has no grandchildren', async () => {
    const d0 = await tree(flatTsconfig, { file: flatIdx, depth: 0 });
    expect(d0.tree.children).toBeUndefined();
    expect(d0.nodes).toBe(1);
    const d1 = await tree(flatTsconfig, { file: flatIdx, depth: 1 });
    expect(d1.tree.children!.every((c) => c.children === undefined)).toBe(true);
  });

  it('a line region keeps only the statements that overlap it', async () => {
    const r = await tree(flatTsconfig, { file: flatIdx, line: 4 });
    expect(kinds(r.tree)).toEqual(['VariableStatement']);
  });

  it('cap bounds the node count and says so', async () => {
    const r = await tree(flatTsconfig, { file: flatIdx, cap: 3 });
    expect(r.nodes).toBe(3);
    expect(r.truncated).toBe(true);
  });

  it('names kinds canonically: an assignment operator is EqualsToken, never FirstAssignment', async () => {
    const line = at(use, 'name').line; // `b.name = 'renamed';`
    const r = await tree(oopTsconfig, { file: use, line, depth: 8 });
    const all = walk(r.tree).map((n) => n.kind);
    expect(all).toContain('EqualsToken');
    expect(all).not.toContain('FirstAssignment');
  });

  it('identifiers carry their text so a node can be re-addressed', async () => {
    const line = at(use, 'name').line;
    const r = await tree(oopTsconfig, { file: use, line, depth: 8 });
    expect(walk(r.tree).find((n) => n.kind === 'Identifier' && n.text === 'b')).toBeDefined();
  });

  it('a line beyond the file is LineOutOfRange', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flatTsconfig);
    const err = (await sup.request('ws_1', { kind: 'syntaxTree', file: flatIdx, line: 999 }).catch((e: unknown) => e)) as WorkerRemoteError;
    expect(err.code).toBe('LineOutOfRange');
  });

  it('an out-of-range depth or cap is an InvalidArgument', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flatTsconfig);
    for (const bad of [{ depth: -1 }, { depth: 99 }, { cap: 0 }]) {
      const err = (await sup.request('ws_1', { kind: 'syntaxTree', file: flatIdx, ...bad }).catch((e: unknown) => e)) as WorkerRemoteError;
      expect(err.code, JSON.stringify(bad)).toBe('InvalidArgument');
    }
  });
});
```

Append to `test/tools-navigation.test.ts` (import `getSyntaxTreeTool` from `../src/tools/get-syntax-tree.js`):

```ts
describe('get_syntax_tree (agent-facing)', () => {
  it('accepts a workspace-relative file and returns the compact tree with a node count', async () => {
    const r = (await getSyntaxTreeTool.run(rt, { file: 'src/shapes.ts', depth: 1 })) as {
      tree: { kind: string; children?: { kind: string }[] };
      nodes: number;
    };
    expect(r.tree.kind).toBe('SourceFile');
    expect(r.tree.children!.map((c) => c.kind)).toContain('ClassDeclaration');
    expect(r.nodes).toBeGreaterThan(1);
  });
});
```

- [ ] **Step 3: Run and confirm failure**

Run: `npx vitest run test/syntax-kind-names.test.ts test/syntax-tree.test.ts test/tools-navigation.test.ts`
Expected: FAIL — `../src/core/syntax-kind-names.js` does not exist; unknown request kind `syntaxTree`; tool module missing.

- [ ] **Step 4: Implement `src/core/syntax-kind-names.ts`**

```ts
// Pure: given a `ts.SyntaxKind`-shaped object, return a function from kind value to its CANONICAL
// name. The enum aliases several values (`EqualsToken` shares its value with `FirstAssignment`,
// `BreakKeyword` with `FirstKeyword`), and a plain reverse lookup returns whichever alias was
// declared last. Markers (`First*` / `Last*`) are only a fallback.

export type KindNamer = (kind: number) => string;

export function buildKindNamer(syntaxKind: Record<string, unknown>): KindNamer {
  const canonical = new Map<number, string>();
  const marker = new Map<number, string>();
  for (const [name, value] of Object.entries(syntaxKind)) {
    if (typeof value !== 'number') continue; // skips the enum's reverse (number → name) entries
    const target = /^(First|Last)/.test(name) ? marker : canonical;
    if (!target.has(value)) target.set(value, name);
  }
  return (kind) => canonical.get(kind) ?? marker.get(kind) ?? `Unknown(${kind})`;
}
```

- [ ] **Step 5: Implement `src/worker/handlers/structure.ts`**

```ts
import { LineIndex } from '../../core/position.js';
import { normalizePath } from '../../core/paths.js';
import { InvalidArgumentError, LineOutOfRangeError } from '../../core/request-errors.js';
import { buildKindNamer, type KindNamer } from '../../core/syntax-kind-names.js';
import { ownerOf, sourceOf, type Handler } from '../context.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ts = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

export type TreeNode = { kind: string; line: number; endLine: number; text?: string; children?: TreeNode[] };

const MAX_DEPTH = 20;
const DEFAULT_DEPTH = 3;
const DEFAULT_NODE_CAP = 300;

const NAMERS = new WeakMap<object, KindNamer>();
function namerFor(ts: Ts): KindNamer {
  let namer = NAMERS.get(ts);
  if (!namer) {
    namer = buildKindNamer(ts.SyntaxKind);
    NAMERS.set(ts, namer);
  }
  return namer;
}

function intArg(name: string, raw: unknown, fallback: number, min: number, max: number): number {
  const v = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(v) || v < min || v > max) {
    throw new InvalidArgumentError(`${name} must be an integer in [${min}, ${max}]; got ${String(raw)}`);
  }
  return v;
}

export const STRUCTURE_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'syntaxTree',
    (state, req) => {
      const ts = state.ts as Ts;
      const file = normalizePath(String(req.file));
      const owner = ownerOf(state, file);
      const text = sourceOf(owner, file);
      const index = new LineIndex(text);
      const depth = intArg('depth', req.depth, DEFAULT_DEPTH, 0, MAX_DEPTH);
      const cap = intArg('cap', req.cap, DEFAULT_NODE_CAP, 1, 5000);

      let regionStart = 0;
      let regionEnd = text.length;
      if (req.line !== undefined) {
        const first = Number(req.line);
        const last = req.endLine === undefined ? first : Number(req.endLine);
        for (const l of [first, last]) if (!Number.isInteger(l) || l < 1 || l > index.lineCount) throw new LineOutOfRangeError(l, index.lineCount);
        if (last < first) throw new InvalidArgumentError('endLine must not be before line');
        regionStart = index.lineStart(first);
        regionEnd = index.lineEnd(last);
      }

      const sf = owner.getProgram().getSourceFile(file) as Node;
      const name = namerFor(ts);
      let count = 0;
      let truncated = false;

      const visit = (n: Node, d: number): TreeNode | undefined => {
        const start = n.getStart(sf);
        if (n.end <= regionStart || start >= regionEnd) return undefined;
        if (count >= cap) {
          truncated = true;
          return undefined;
        }
        count++;
        const out: TreeNode = {
          kind: name(n.kind),
          line: index.positionAt(start).line,
          endLine: index.positionAt(Math.max(start, n.end - 1)).line,
        };
        if (ts.isIdentifier(n) || ts.isPrivateIdentifier(n)) out.text = n.text as string;
        if (d < depth) {
          const kids: TreeNode[] = [];
          // braced body: forEachChild stops the moment its callback returns a truthy value
          ts.forEachChild(n, (c: Node) => {
            const v = visit(c, d + 1);
            if (v) kids.push(v);
          });
          if (kids.length > 0) out.children = kids;
        }
        return out;
      };

      const tree = visit(sf, 0) ?? { kind: name(sf.kind), line: 1, endLine: index.lineCount };
      return { tree, nodes: count, ...(truncated ? { truncated: true as const } : {}) };
    },
  ],
]);
```

Register `STRUCTURE_HANDLERS` in `src/worker/handlers.ts`.

- [ ] **Step 6: Create `src/tools/get-syntax-tree.ts`**

```ts
import { z } from 'zod';
import { fileField, workspaceIdField } from './schema.js';
import { relativizer } from './shape.js';
import type { ToolDescriptor } from './types.js';

export const getSyntaxTreeTool = {
  name: 'get_syntax_tree',
  readOnly: true,
  description:
    'Compact syntax tree of a file or a line region: nested {kind, line, endLine, children, text (identifiers)}, root SourceFile. Kind names are canonical (EqualsToken, not FirstAssignment). Bounded by `depth` (default 3) and `cap` nodes (default 300); truncated:true says the cap was hit. Narrow with line/endLine.',
  workerKind: 'syntaxTree',
  inputSchema: {
    workspaceId: workspaceIdField,
    file: fileField,
    line: z.number().int().min(1).optional().describe('First line of a region (1-based).'),
    endLine: z.number().int().min(1).optional().describe('Last line of the region (default: line).'),
    depth: z.number().int().min(0).max(20).optional().describe('Levels below the root (default 3).'),
    cap: z.number().int().min(1).optional().describe('Maximum nodes returned (default 300).'),
  },
  run: async (rt, args: { workspaceId?: string; file: string; line?: number; endLine?: number; depth?: number; cap?: number }) => {
    const { result, rootDir, file } = await rt.query<{ tree: unknown; nodes: number; truncated?: true }>('syntaxTree', args);
    return {
      ...result,
      ...(file !== undefined && relativizer(rootDir)(file).external ? { queriedFileExternal: true as const } : {}),
    };
  },
} satisfies ToolDescriptor & { workerKind: string };
```

- [ ] **Step 7: Register and update the lists**

`src/tools/catalog.ts`: import and add `getSyntaxTreeTool`. `test/helpers/tool-names.ts`: append `'get_syntax_tree'`. `test/handler-registry.test.ts`: add `'syntaxTree'` (sorted).

- [ ] **Step 8: Run typecheck and the full suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS — 5 name-map tests, 8 worker tests, 1 tool-level test; the structural guard still passes (no static `typescript` import, no numeric `SyntaxKind` literal: names are resolved through the loaded instance's enum object).

- [ ] **Step 9: Commit**

```bash
git add src test
git commit -m "feat(tools): get_syntax_tree with canonical SyntaxKind names"
```

---

### Task 19: `workspace_status` absorbs `workspace_health`

**Files:**
- Modify: `src/host/runtime.ts`, `src/tools/workspace.ts`
- Test: `test/runtime.test.ts` (append)

**Interfaces:**
- Consumes: `Supervisor.pendingCount(workspaceId): number`, `Supervisor.has`, `Runtime.status` (Task 3).
- Produces: `Runtime.status` result gains `pendingRequests: number` when the worker is running (alongside the existing `running`, `version`, `resolvedFrom`, `projects` and, from Task 3, `failed?`).

- [ ] **Step 1: Write the failing tests**

Append to `test/runtime.test.ts` inside its `describe('Runtime workspace lifecycle', …)` block:

```ts
  it('workspace_status doubles as the health check: liveness, queue depth, compiler, projects', async () => {
    const { workspaceId } = await rt.load(tsconfig);
    const s = await rt.status(workspaceId);
    expect(s).toMatchObject({ workspaceId, running: true, pendingRequests: 0 });
    expect(s.version).toMatch(/^5\.9\./);
    expect(s.projects).toHaveLength(1);
    expect(s).not.toHaveProperty('failed');
  });

  it('a crashed worker is visible in status without a worker round trip', async () => {
    const { workspaceId } = await rt.load(tsconfig);
    rt.supervisor.kill(workspaceId);
    const s = await rt.status(workspaceId);
    expect(s.running).toBe(false);
    expect(s).not.toHaveProperty('pendingRequests');
    expect(s).not.toHaveProperty('version');
  });
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/runtime.test.ts`
Expected: FAIL on the first new test — `pendingRequests` is not reported.

- [ ] **Step 3: Report the queue depth** (in `Runtime.status`)

Add `pendingRequests: number` to the return type and to the returned object:

```ts
    return {
      ...base,
      pendingRequests: this.supervisor.pendingCount(entry.id),
      version: info.version,
      resolvedFrom: info.resolvedFrom,
      projects: listed.projects,
      ...(listed.failed ? { failed: listed.failed } : {}),
    };
```

(The type becomes `WorkspaceSummary & { pendingRequests?: number; version?: string; resolvedFrom?: string; projects?: ProjectInfo[]; failed?: FailedProject[] }`.)

- [ ] **Step 4: Update the tool description** (`src/tools/workspace.ts`)

```ts
  description:
    'Workspace health in one call: worker liveness, queued requests, the TypeScript version and where it was resolved from, and the file-bearing projects (fileCount is refreshed; projects whose tsconfig stopped parsing are listed in `failed`).',
```

- [ ] **Step 5: Run typecheck and the full suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS — the two new tests and the existing `workspace_status` assertions (`test/mcp-e2e.test.ts` reads `projects` and `resolvedFrom`).

- [ ] **Step 6: Commit**

```bash
git add src test
git commit -m "feat(tools): workspace_status reports worker health (absorbs workspace_health)"
```

---
### Task 20: Structural guards — description budget, `tools/list` ratchet, registry parity, no bare throws

The guards are the deliverable (they pass on arrival once the shipped descriptions are trimmed). The scanner helper gets sanity tests first: a guard never seen to fail is not a guard.

**Files:**
- Create: `test/structural/read-surface.test.ts`
- Modify: `test/structural/scan.ts`, `src/tools/rename.ts`, plus any tool file whose description the guard reports over the limit
- Test: `test/structural/read-surface.test.ts`

**Interfaces:**
- Consumes: `SPINE_TOOLS` (`tools/catalog.ts`), `registeredKinds()` (Task 1), `srcFiles()` and `stripComments` (`test/structural/scan.ts`), `z.toJSONSchema` (zod 4).
- Produces: `throwsBareError(code: string): boolean` in `scan.ts`; the constants `DESCRIPTION_LIMIT = 400` and `TOOLS_LIST_BYTES_CEILING` (fixed at the size measured at the end of S1, only ever lowered afterwards).

- [ ] **Step 1: Add the scanner helper** (append to `test/structural/scan.ts`)

```ts
// --- rule: a worker handler never throws a bare Error ---------------------------------------------

/**
 * `throw new Error(...)` in comment-stripped code. A bare Error crosses the worker IPC with code
 * 'Unknown'; handlers must throw a named class from core/request-errors.ts instead.
 */
export function throwsBareError(code: string): boolean {
  return /\bthrow\s+new\s+Error\s*\(/.test(code);
}
```

- [ ] **Step 2: Write the guard tests**

`test/structural/read-surface.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { SPINE_TOOLS } from '../../src/tools/catalog.js';
import { registeredKinds } from '../../src/worker/handlers.js';
import { srcFiles, stripComments, throwsBareError } from './scan.js';

// Agent-cost guards for the read surface (S1 design, "tools/list budget" and "Structural guards").

const DESCRIPTION_LIMIT = 400;
// Fixed at the size measured at the END of S1 (Step 5). Every tool schema is paid for in every
// agent session; this only ever goes DOWN without operator sign-off.
const TOOLS_LIST_BYTES_CEILING = 0;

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
```

- [ ] **Step 3: Run it and confirm the failures are the real ones**

Run: `npx vitest run test/structural/read-surface.test.ts`
Expected: FAIL — (a) the description test lists every tool over 400 characters (measured on the rehearsal tree: exactly one, `apply_with_verify` at 454 characters; `find_references` and `rename_preview` are 349 and 374 and pass), (b) the ratchet test fails against `0` and prints the measured size in the assertion message.

- [ ] **Step 4: Trim every over-budget description**

Give each reported tool a description of at most 400 characters that keeps the facts an agent needs. For `apply_with_verify` (`src/tools/rename.ts`):

```ts
  description:
    'Apply a previewed rename by editId, then verify: if the edit adds a new diagnostic (vs the preview) it is automatically reverted and reported as reverted:true with addedDiagnostics; a clean rename stays applied (reverted:false). If after-diagnostics cannot be computed, verification is skipped (reverted:false + warning).',
```

Shorten any other tool the test reports the same way (drop restated defaults and examples; keep the semantics). Re-run until the description test passes.

- [ ] **Step 5: Fix the ratchet at the measured size**

Run: `npx vitest run test/structural/read-surface.test.ts`
The failing ratchet assertion prints `expected <N> to be less than or equal to 0`. Set `TOOLS_LIST_BYTES_CEILING` to `<N>` rounded up to the next multiple of 100, and re-run. (Rehearsal measured N = 22989, so the ceiling is `23000` with about 11 bytes of headroom; the real SDK `tools/list` measured about 22998, so the proxy metric holds. Raising this ceiling later is a deliberate operator decision, because every agent session pays those bytes: do not bump it to make a test pass.)
Expected: PASS (all guard tests).

- [ ] **Step 6: Run typecheck and the full suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS. If an existing test asserted an old description substring, update it to the new wording.

- [ ] **Step 7: Commit**

```bash
git add src test
git commit -m "test(structural): budget tool descriptions and tools/list size, and guard registry parity and named errors"
```

---

### Task 21: Layer-3 contract table across TypeScript 5.6.3, 5.9.3 and 6.0.3

One table (`tool → fixture call → expected shape`), run against every compiler in the matrix, so each agent-facing tool is verified on each TypeScript. Also asserts canonical `SyntaxKind` names and code-fix availability per version.

**Files:**
- Create: `test/helpers/matrix.ts`, `test/tool-contracts.ts`, `test/matrix/read-surface.test.ts`
- Modify: `test/matrix/versions.test.ts`

**Interfaces:**
- Consumes: every S1 tool descriptor, `at` (Task 6), the `oop` fixture (Tasks 6, 12), the matrix trees installed by the vitest global setup.
- Produces:
  - `VERSIONS`, `matrixCopy(version, fixture: 'flat' | 'solution' | 'oop', scratch: string[], prefix = '.tmp-'): string` in `test/helpers/matrix.ts`
  - `type Contract = { name: string; tool: ToolDescriptor; args: (dir: string) => Record<string, unknown>; check: (result: any, dir: string) => void }` and `CONTRACTS: Contract[]` in `test/tool-contracts.ts`

- [ ] **Step 1: Extract the matrix helper**

`test/helpers/matrix.ts`:

```ts
import { cpSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const VERSIONS = ['5.6.3', '5.9.3', '6.0.3'] as const;

/**
 * A scratch copy of a fixture INSIDE the matrix tree, so `typescript` resolves to that tree's compiler.
 * Every test file MUST pass its own `prefix`: `versions.test.ts` owns the default `.tmp-` and asserts no
 * `.tmp-*` dir is left behind, so another file sharing it collides when vitest runs files in parallel.
 */
export function matrixCopy(version: string, fixture: 'flat' | 'solution' | 'oop', scratch: string[], prefix = '.tmp-'): string {
  const tree = resolve('test/matrix', `ts-${version}`);
  const dir = mkdtempSync(join(tree, prefix));
  scratch.push(dir);
  cpSync(resolve('test/fixtures', fixture), dir, { recursive: true, filter: (s) => !s.includes('node_modules') });
  return dir;
}
```

In `test/matrix/versions.test.ts` delete the local `const VERSIONS = …` line and the local `function work(...) { … }` block, add `import { VERSIONS, matrixCopy } from '../helpers/matrix.js';` and, after the `scratch` declaration, `const work = (version: string, fixture: 'flat' | 'solution'): string => matrixCopy(version, fixture, scratch);`. `cpSync` and `mkdtempSync` are now unused there, so its `node:fs` import becomes `import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';` (adjust only if the current file's import differs in other names). Run `npx vitest run test/matrix/versions.test.ts` — expected PASS, unchanged.

- [ ] **Step 2: Write the contract table**

`test/tool-contracts.ts`:

```ts
import { expect } from 'vitest';
import { join } from 'node:path';
import { at } from './helpers/at.js';
import { callersCalleesTool } from '../src/tools/callers-callees.js';
import { diagnosticDetailsTool } from '../src/tools/diagnostic-details.js';
import { documentSymbolsTool } from '../src/tools/document-symbols.js';
import { enclosingSymbolTool } from '../src/tools/enclosing-symbol.js';
import { findImplementationsTool } from '../src/tools/find-implementations.js';
import { findReferencesTool } from '../src/tools/find-references.js';
import { getSyntaxTreeTool } from '../src/tools/get-syntax-tree.js';
import { gotoDefinitionTool } from '../src/tools/goto-definition.js';
import { gotoTypeDefinitionTool } from '../src/tools/goto-type-definition.js';
import { projectDiagnosticsTool } from '../src/tools/project-diagnostics.js';
import { renamePreviewTool } from '../src/tools/rename.js';
import { symbolInfoTool } from '../src/tools/symbol-info.js';
import { symbolSearchTool } from '../src/tools/symbol-search.js';
import { typeHierarchyTool } from '../src/tools/type-hierarchy.js';
import { workspaceDiagnosticsTool } from '../src/tools/workspace-diagnostics.js';
import type { ToolDescriptor } from '../src/tools/types.js';

// One row per agent-facing read tool: the call, and what it must answer on EVERY supported
// compiler. `dir` is a scratch copy of the oop fixture inside a matrix tree.
export type Contract = {
  name: string;
  tool: ToolDescriptor;
  args: (dir: string) => Record<string, unknown>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  check: (result: any, dir: string) => void;
};

const src = (dir: string, f: string) => join(dir, 'src', f);
const texts = (grouped: Record<string, { text: string }[]>) => Object.values(grouped).flat().map((h) => h.text);

export const CONTRACTS: Contract[] = [
  {
    name: 'document_symbols lists the classes and the interface',
    tool: documentSymbolsTool,
    args: () => ({ file: 'src/shapes.ts' }),
    check: (r) => expect(r.symbols.map((s: { name: string }) => s.name)).toEqual(expect.arrayContaining(['Base', 'Derived', 'Leaf', 'Shape'])),
  },
  {
    name: 'goto_definition from a call reaches the method declaration',
    tool: gotoDefinitionTool,
    args: (d) => at(src(d, 'use.ts'), 'greet'),
    check: (r, d) => {
      expect(Object.keys(r.results)).toEqual(['src/shapes.ts']);
      expect(r.results['src/shapes.ts'][0].line).toBe(at(src(d, 'shapes.ts'), 'greet').line);
    },
  },
  {
    name: 'find_references only:writes keeps the initializer and the assignment',
    tool: findReferencesTool,
    args: (d) => ({ ...at(src(d, 'shapes.ts'), 'name'), only: 'writes' }),
    check: (r) => expect(r.total).toBe(2),
  },
  {
    name: 'find_implementations of an interface lists the classes, not the `new` expression',
    tool: findImplementationsTool,
    args: (d) => at(src(d, 'shapes.ts'), 'Shape'),
    check: (r) => expect(texts(r.results)).toEqual(['Base', 'Derived', 'Leaf']),
  },
  {
    name: 'goto_type_definition goes from a parameter to its class',
    tool: gotoTypeDefinitionTool,
    args: (d) => at(src(d, 'use.ts'), 'b: Base'),
    check: (r) => expect(texts(r.results)).toEqual(['Base']),
  },
  {
    name: 'type_hierarchy walks generics and multiple implements, nearest first',
    tool: typeHierarchyTool,
    args: (d) => at(src(d, 'hier.ts'), 'Deep'),
    check: (r) => expect(r.supers.map((s: { name: string }) => s.name)).toEqual(['Multi', 'Generic', 'A', 'B']),
  },
  {
    name: 'callers_callees finds the caller of a function',
    tool: callersCalleesTool,
    args: (d) => ({ ...at(src(d, 'use.ts'), 'use'), direction: 'callers' }),
    check: (r) => expect(texts(r.callers.results)).toEqual(['outer']),
  },
  {
    name: 'symbol_search finds a workspace symbol and no library symbols',
    tool: symbolSearchTool,
    args: () => ({ query: 'Bas' }),
    check: (r) => expect(r.results.map((x: { name: string }) => x.name)).toEqual(['Base']),
  },
  {
    name: 'symbol_info reports kind, call signature and declaration',
    tool: symbolInfoTool,
    args: (d) => at(src(d, 'use.ts'), 'greet'),
    check: (r, d) => {
      expect(r).toMatchObject({ name: 'greet', kind: 'method', signatures: ['(): string'] });
      expect(r.declaredAt).toMatchObject({ file: 'src/shapes.ts', line: at(src(d, 'shapes.ts'), 'greet').line });
    },
  },
  {
    name: 'enclosing_symbol gives the class then the member',
    tool: enclosingSymbolTool,
    args: (d) => ({ file: 'src/shapes.ts', line: at(src(d, 'shapes.ts'), "name = 'base'").line }),
    check: (r) => expect(r.chain.map((c: { name: string }) => c.name)).toEqual(['Base', 'name']),
  },
  {
    name: 'project_diagnostics reports the one known error',
    tool: projectDiagnosticsTool,
    args: () => ({}),
    check: (r) => {
      expect(r.total).toBe(1);
      expect(r.summary.byCode).toEqual([{ code: 2322, count: 1 }]);
    },
  },
  {
    name: 'workspace_diagnostics is summary only',
    tool: workspaceDiagnosticsTool,
    args: () => ({}),
    check: (r) => {
      expect(r.summary.total).toBe(1);
      expect(r).not.toHaveProperty('results');
    },
  },
  {
    name: 'diagnostic_details on an error without fixes answers an empty list',
    tool: diagnosticDetailsTool,
    args: () => ({ file: 'src/bad.ts', line: 1, code: 2322 }),
    check: (r) => {
      expect(r.diagnostic.code).toBe(2322);
      expect(r.fixes).toEqual([]);
    },
  },
  {
    name: 'get_syntax_tree names an assignment operator EqualsToken on every compiler',
    tool: getSyntaxTreeTool,
    args: (d) => ({ file: 'src/use.ts', line: at(src(d, 'use.ts'), 'name').line, depth: 8 }),
    check: (r) => {
      const kinds: string[] = [];
      const walk = (n: { kind: string; children?: unknown[] }): void => {
        kinds.push(n.kind);
        for (const c of (n.children ?? []) as { kind: string; children?: unknown[] }[]) walk(c);
      };
      walk(r.tree);
      expect(kinds).toContain('EqualsToken');
      expect(kinds).not.toContain('FirstAssignment');
    },
  },
  {
    name: 'rename_preview of a function with one use lists one file and one location, workspace-relative',
    tool: renamePreviewTool,
    args: (d) => ({ ...at(src(d, 'use.ts'), 'outer'), newName: 'outerRenamed' }),
    check: (r) => {
      expect(r).toMatchObject({ totalFiles: 1, totalLocations: 1 });
      expect(r.files).toEqual([{ fileName: 'src/use.ts', changes: 1 }]);
    },
  },
];
```

- [ ] **Step 3: Write the matrix test**

`test/matrix/read-surface.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { resolveTypeScript } from '../../src/compiler/resolve-typescript.js';
import { buildKindNamer } from '../../src/core/syntax-kind-names.js';
import { Runtime } from '../../src/host/runtime.js';
import { Supervisor } from '../../src/host/supervisor.js';
import { createApplyIo } from '../../src/tools/apply-io.js';
import { CONTRACTS } from '../tool-contracts.js';
import { VERSIONS, matrixCopy } from '../helpers/matrix.js';

const scratch: string[] = [];
afterAll(() => {
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe.each(VERSIONS)('read surface on TypeScript %s', (version) => {
  const tree = resolve('test/matrix', `ts-${version}`);
  let dir: string;
  let rt: Runtime;

  beforeAll(async () => {
    // Not skipIf: a matrix that silently skips proves nothing. globalSetup installs the trees.
    expect(existsSync(join(tree, 'node_modules', 'typescript')), `run "npm run matrix:install" (${tree})`).toBe(true);
    dir = matrixCopy(version, 'oop', scratch, '.rs-');
    rt = new Runtime(createApplyIo);
    const loaded = await rt.load(join(dir, 'tsconfig.json'));
    expect(loaded.version).toBe(version);
  }, 120_000);
  afterAll(() => rt?.dispose());

  it.each(CONTRACTS.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const result = await c.tool.run(rt, c.args(dir));
    c.check(result, dir);
  });

  it('SyntaxKind names are canonical on this compiler', () => {
    const name = buildKindNamer((resolveTypeScript(tree).ts as { SyntaxKind: Record<string, unknown> }).SyntaxKind);
    const kind = (resolveTypeScript(tree).ts as { SyntaxKind: Record<string, number> }).SyntaxKind;
    expect(name(kind.EqualsToken!)).toBe('EqualsToken');
    expect(name(kind.BreakKeyword!)).toBe('BreakKeyword');
    expect(name(kind.Identifier!)).toBe('Identifier');
    expect(name(kind.SourceFile!)).toBe('SourceFile');
  });

  it('a spelling error offers the spelling code fix on this compiler', async () => {
    const copy = matrixCopy(version, 'oop', scratch, '.rs-');
    writeFileSync(join(copy, 'src/typo.ts'), 'export const greeting = 1;\nexport const y = greetin;\n');
    const sup = new Supervisor();
    try {
      await sup.spawn('ws_1', join(copy, 'tsconfig.json'));
      const r = (await sup.request('ws_1', { kind: 'diagnosticDetails', file: join(copy, 'src/typo.ts'), line: 2, code: 2552 })) as {
        fixes: { fixName: string }[];
      };
      expect(r.fixes.map((f) => f.fixName)).toEqual(['spelling']);
    } finally {
      sup.killAll();
    }
  }, 60_000);
});
```

(Scratch dirs use the `.rs-` prefix so they never collide with `versions.test.ts`'s `.tmp-` leftover check.)

- [ ] **Step 4: Run it**

Run: `npx vitest run test/matrix/read-surface.test.ts`
Expected: PASS — 17 tests per version (15 contracts + kind names + code fix), 51 in total. A per-version failure means that compiler answers differently: investigate the tool, do not weaken the contract.

- [ ] **Step 5: Run the full suite**

Run: `npm run typecheck && npx vitest run`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add test
git commit -m "test(matrix): run every read-surface contract on TypeScript 5.6.3, 5.9.3 and 6.0.3"
```

---

### Task 22: Layer-4 smoke additions on the real repos

**Files:**
- Modify: `test/smoke/real-repos.test.ts`

**Interfaces:**
- Consumes: worker kinds `symbolSearch`, `projectDiagnostics`, `findImplementations` (Tasks 10, 14, 16).
- Produces: three additional read-only assertions per real repo (the file already proves git status is identical afterwards).

- [ ] **Step 1: Share the discovered symbol between tests**

In `test/smoke/real-repos.test.ts`, add next to the other `let` declarations in the `describe.each` body:

```ts
  let probe: { file: string; sym: Sym } | undefined;
```

and, in the `'answers document_symbols and find_references on real source (read-only)'` test, right after `expect(withSymbol, 'at least one real file exposes a top-level symbol').toBeDefined();` add:

```ts
    probe = withSymbol;
```

- [ ] **Step 2: Add the three checks** (insert before the `'left the repository byte-for-byte untouched'` test)

```ts
  it.runIf(present)('answers symbol_search, project_diagnostics and find_implementations on real source (read-only)', async () => {
    expect(probe, 'the previous test found a real symbol').toBeDefined();
    const { file, sym } = probe!;

    // symbol_search: a real declaration is findable by its own name, in the file it lives in
    const found = (await sup.request('ws_1', { kind: 'symbolSearch', query: sym.name })) as {
      items: { name: string; file: string }[];
      total: number;
    };
    expect(found.total).toBeGreaterThanOrEqual(1);
    expect(found.items.some((i) => normalizePath(i.file) === normalizePath(file)), `${sym.name} is found in ${file}`).toBe(true);

    // project_diagnostics: a well-formed report for one real file (the count is the repo's own business)
    const diag = (await sup.request('ws_1', { kind: 'projectDiagnostics', files: [file] })) as {
      items: unknown[];
      total: number;
      summary: { total: number };
    };
    expect(diag.summary.total).toBe(diag.total);
    expect(diag.items.length).toBeLessThanOrEqual(diag.total);

    // find_implementations: never throws on a real symbol, and never returns the queried declaration
    const impls = (await sup.request('ws_1', { kind: 'findImplementations', file, position: sym.start })) as {
      items: { file: string; start: number }[];
      total: number;
    };
    expect(impls.total).toBeGreaterThanOrEqual(0);
    expect(impls.items.some((i) => normalizePath(i.file) === normalizePath(file) && i.start === sym.start)).toBe(false);
  }, 180_000);
```

- [ ] **Step 3: Run it against the real repos**

Run: `npx vitest run test/smoke`
Expected: PASS for every repo present on this machine (`TSC_MCP_SMOKE_ALLOW_MISSING=1` skips absent ones). If a repo is slow, the 180 s timeout covers a large project.

- [ ] **Step 4: Commit**

```bash
git add test/smoke/real-repos.test.ts
git commit -m "test(smoke): symbol_search, project_diagnostics and find_implementations on real repos"
```

---

### Task 23: Documentation, parent-spec amendments, and backlog sync

**Files:**
- Modify: `ai_docs/design/2026-09-21-tsc-mcp-design.md`, `ai_docs/design/2026-09-23-s1-read-surface-design.md`, `AGENTS.md`, `README.md`, `ai_docs/architecture.md`, `ai_docs/README.md`, `CHANGELOG.md`
- Backlog (via `backlog.mjs` only): close `broken-tsconfig-policy` and `handlers-ad-hoc-error-class`; update `plan-wider-tool-catalog`

**Interfaces:**
- Consumes: the finished tool surface (24 tools = 13 spine + 11 new).
- Produces: docs and backlog that describe it.

- [ ] **Step 1: Record the amendments in the parent spec** (`ai_docs/design/2026-09-21-tsc-mcp-design.md`)

After the line `Naming follows Roslyn-Backed-MCP wherever a genuine equivalent exists.` (under `## Tool catalog`) insert:

```markdown

> **Amendment (S1, 2026-09-23)** — `ai_docs/design/2026-09-23-s1-read-surface-design.md` governs the read surface. Changes to this catalog: (1) removed as separate tools, capability preserved: `get_source_text` (agent Read), `compile_check` (`project_diagnostics` `files`), `workspace_health` (`workspace_status`), `type_info` + `signature_help` (`symbol_info`), `find_overrides` (`find_implementations`), `find_property_writes` + `find_type_usages` (`find_references` `only`); the catalog is 64 tools, not 72. (2) `semantic_grep` is deferred to slice S2. (3) Position tools take `file` + `line` + `text` (+ `occurrence`), not an offset. (4) Results are grouped by workspace-relative file as `{line, text, src}` with a default cap of 100. Everything below that this note does not contradict stands.
```

- [ ] **Step 2: Fold the plan-time refinements back into the S1 spec** (`ai_docs/design/2026-09-23-s1-read-surface-design.md`)

Replace the row

```
| Grouping | `{ "<relative/path.ts>": [ {line, text, src}, … ] }`; paths `/`-separated. |
```

with

```
| Grouping | `{ "<relative/path.ts>": [ {line, text, src, occ?, kind?, w?}, … ] }`; paths `/`-separated. `occ` is present only when the token is the 2nd or later of its text on its line, so every hit re-addresses exactly; `kind` is the compiler's ScriptElementKind on definition/implementation hits. |
```

and replace the row

```
| External files | Outside `rootDir`: absolute path, group flagged `external: true` (unchanged semantics; answered, not refused). |
```

with

```
| External files | Outside `rootDir`: the group key is the absolute path and is also listed in the envelope's `external: string[]` (answered, not refused). |
```

Also change the `Status` row to `Implemented per `ai_docs/plans/2026-09-23-s1-read-surface.md`` and add to "Internal architecture" the sentence: `The worker keeps the offset form (`position`) internally for raw worker callers; only the tool layer is line+text.`

- [ ] **Step 3: Update `AGENTS.md`**

Line 5: replace `Spine only: 13 tools (below); the wider catalog is a later plan.` with `24 tools (below): the 13-tool spine plus the S1 read surface. Slices S2–S5 of the wider catalog are roadmapped in `ai_docs/design/2026-09-23-s1-read-surface-design.md`.`

Replace the `## Tool surface` list line with:

```markdown
**Workspace:** `server_info` · `workspace_load` (ABSOLUTE tsconfig path) · `workspace_list` · `workspace_status` (worker health + projects) · `workspace_close`. **Read:** `document_symbols` · `find_references` (`only`: writes | type-positions) · `find_implementations` · `goto_definition` · `goto_type_definition` · `type_hierarchy` · `callers_callees` · `symbol_search` · `symbol_info` · `enclosing_symbol` · `project_diagnostics` · `workspace_diagnostics` · `diagnostic_details` · `get_syntax_tree` · `rename_preview`. **Writers:** `rename_apply` · `apply_with_verify` · `revert_last_apply` · `revert_apply_by_sequence`.
```

Append these rows to the Tool-surface rules table:

```markdown
| Position tools take `file` (workspace-relative or absolute) + `line` (1-based) + `text` (whole code token on that line; comments/strings ignored) + optional `occurrence`; the server resolves the column. Lines break only on `\n`/`\r\n`. Failures are `SymbolNotOnLine` (lists the tokens on the line) / `LineOutOfRange` | `core/position.ts`, `worker/context.ts` (`locate`) |
| Results are `{results, total, omitted, truncated, projects?, failed?, external?}` grouped by workspace-relative path; hits `{line, text, src, occ?, kind?, w?}`; default cap 100 with the true `total`; each hit re-addresses as the next call's `line`+`text` | `core/results.ts`, `tools/shape.ts` |
| Usage-style tools (references, implementations, callers, type subtypes) fan out over every healthy project that sees the file; symbol-property tools (definition, type, `symbol_info`, `enclosing_symbol`, `get_syntax_tree`, callees, type supertypes) are owner-only; `symbol_search`/`workspace_diagnostics` cover all projects | `worker/handlers/queries.ts`, `compiler/project.ts` |
| A tsconfig that stops parsing is `InvalidTsconfig` (names the path). Refresh never throws for one broken project: it keeps its last good node and is listed in `failed` by every fan-out; a request OWNED by the broken project throws. Cheap owner reads answer from the last good set until a project-wide request, a NoOwner retry, or `workspace_status` refreshes | `worker/context.ts`, `compiler/project.ts` |
| Every tool description ≤400 chars and the serialized `tools/list` stays under a fixed ceiling; every `workerKind` has exactly one handler; handlers throw named errors only | `test/structural/read-surface.test.ts` |
```

In `## Architecture (one-screen map)` replace the worker row with:

```markdown
| Worker process | `src/worker/` | One per workspace, `child_process.fork` (NOT `worker_threads`: a shared heap would let one OOM kill the host). Loads the workspace's own `typescript`. `context.ts` = shared plumbing; `handlers/{navigation,symbols,hierarchy,diagnostics,structure,edits}.ts` = one registry group per concern; `handlers.ts` = lifecycle kinds + dispatch |
```

Replace the `## Known limits` paragraph with:

```markdown
Owner-only by design: `goto_definition`, `goto_type_definition`, `symbol_info`, `enclosing_symbol`, `get_syntax_tree`, callees and type supertypes, and rename's renameability check (`canRename`); usage-style tools cross every project that sees the file. Reads are not confined to `rootDir`; an external file is still answered, flagged via `queriedFileExternal`/`external` rather than refused. `type_hierarchy` skips heritage expressions that do not resolve to a named class/interface (mixins). Regex literals are not recognised by the token resolver (their letters read as code). No file operations (move/create/delete). Roadmap for the rest of the catalog: `ai_docs/design/2026-09-23-s1-read-surface-design.md` §Roadmap; tracked follow-ons: `ai_docs/backlog.md`.
```

In `## Canonical Rule Sources` add: `- Agent-facing tool conventions (S1): `ai_docs/design/2026-09-23-s1-read-surface-design.md``.

- [ ] **Step 4: Update `README.md`**

Replace `thirteen tools that prove the whole shape` with `twenty-four tools`, and replace the first sentence of that paragraph's tail accordingly (`the wider tool catalog builds on it` stays). Replace the row `| `document_symbols` | Top-level symbols … |` and the row `| `find_references`, `goto_definition` | … |` with:

```markdown
| `document_symbols` | Top-level declarations of a file as `{name, kind, line, text}`; imports are left out and counted in `importsOmitted` |
| `find_references`, `find_implementations` | Compiler-accurate references (`only`: writes or type usages) and implementations (subclasses, overrides, implementers), searched across every project that sees the file, grouped by file |
| `goto_definition`, `goto_type_definition`, `symbol_info` | Where a symbol or its type is declared, and one-call "what is this" (kind, type, signatures, docs) |
| `type_hierarchy`, `callers_callees`, `enclosing_symbol` | Ancestors/descendants, callers/callees, and which declaration a line is in |
| `symbol_search` | Find declarations by name across all projects, compiler-ranked |
| `project_diagnostics`, `workspace_diagnostics`, `diagnostic_details` | Errors per file with counts, a one-screen workspace health summary, and the code fixes available for a diagnostic |
| `get_syntax_tree` | Compact, bounded syntax tree of a file or line region with canonical kind names |
```

Add a paragraph after the tool table: `Positions are given as `file` + `line` + `text` (the identifier on that line), not a character offset; every result hit carries the line and text needed to chain into the next call.` In `## Limits of this first cut` replace the first bullet with: `- `goto_definition`, `goto_type_definition`, `symbol_info`, `enclosing_symbol`, `get_syntax_tree` and a rename's renameability check are answered by the single project that owns the file; usage-style tools (`find_references`, `find_implementations`, `callers_callees`, type subtypes) cross every project that sees it.`

- [ ] **Step 5: Update `ai_docs/architecture.md`**

Replace the worker Code Map row with `| Worker process | `src/worker/` | `entry.ts`, `handlers.ts`, `context.ts`, `handlers/*.ts` | `test/handler-registry.test.ts`, `test/matrix/`, `test/smoke/` |` and the Pure core row with `| Pure core | `src/core/` | `paths.ts`, `splice.ts`, `hash.ts`, `workspace-registry.ts`, `types.ts`, `position.ts`, `results.ts`, `enclosing.ts`, `diagnostics-summary.ts`, `syntax-kind-names.ts`, `request-errors.ts` | `test/splice.test.ts`, `test/position.test.ts`, `test/results.test.ts` |`. Insert before `## Known Gaps`:

```markdown
## Conventions and policies

| Topic | Rule | Authority |
|-------|------|-----------|
| Agent-facing input/output | `file`+`line`+`text` positions; grouped `{line,text,src}` results; default cap 100 | `ai_docs/design/2026-09-23-s1-read-surface-design.md` |
| Routing | Usage tools fan out over projects that see the file; property tools use the owner | same, D1 |
| Broken tsconfig | `InvalidTsconfig` names the path; fan-outs report `failed` and continue; an owner-broken request throws | `worker/context.ts` |
| Worker errors | Named classes only, mapped to codes in `core/error-codes.ts` | `test/structural/read-surface.test.ts` |
```

and replace the `## Known Gaps` paragraph with the same text as the new `AGENTS.md` Known-limits paragraph.

- [ ] **Step 6: Update `ai_docs/README.md`**

After the design row `| [design/2026-09-21-tsc-mcp-design.md](design/2026-09-21-tsc-mcp-design.md) | Binding design authority (`AGENTS.md` §Canonical Rule Sources) |` add:

```markdown
| [design/2026-09-23-s1-read-surface-design.md](design/2026-09-23-s1-read-surface-design.md) | Catalog slice S1: agent-facing read surface conventions, tool contracts, and the S1–S5 roadmap |
| [plans/2026-09-23-s1-read-surface.md](plans/2026-09-23-s1-read-surface.md) | S1 implementation plan (tasks 1–23) |
```

and add to the "Read by task" table: `| Tool input/output conventions, tool contracts, catalog roadmap | `design/2026-09-23-s1-read-surface-design.md` |`.

- [ ] **Step 7: Add the changelog entries** (`CHANGELOG.md`, under `## [Unreleased]`)

Add a `### Added` section before `### Fixed`:

```markdown
### Added

- 11 read tools: `find_implementations`, `goto_type_definition`, `type_hierarchy`, `callers_callees`, `symbol_search`, `symbol_info`, `enclosing_symbol`, `project_diagnostics`, `workspace_diagnostics`, `diagnostic_details`, `get_syntax_tree`; `find_references` gains `only: writes | type-positions`; `workspace_status` reports worker health.
- Broken tsconfigs are attributed (`InvalidTsconfig`, names the path): fan-out results list the failing project in `failed` and still answer from the healthy ones.

### Changed

- **Breaking:** position tools take `file` + `line` + `text` (+ `occurrence`) instead of a character offset, accept workspace-relative files, and return hits grouped by relative file as `{line, text, src}` (default cap 100). `rename_preview` lists affected files workspace-relative.
```

- [ ] **Step 8: Run the whole gate**

Run: `npm run typecheck && npx vitest run`
Expected: PASS (docs changes touch no code). Then run `node ~/.claude/scripts/backlog-lint.mjs "<repo root>"` — expected `0 ERROR`.

- [ ] **Step 9: Sync the backlog (writer only)**

Close the two prerequisite rows (their acceptance criteria are met by Tasks 2 and 3):

```bash
node ~/.claude/scripts/backlog.mjs close --id broken-tsconfig-policy,handlers-ad-hoc-error-class "$(pwd)"
```

S1 does not finish the catalog: re-scope the umbrella row to the remaining slices (do not close it):

```bash
node ~/.claude/scripts/backlog.mjs update --id plan-wider-tool-catalog --do "**Write plans for catalog slices S2-S5** — S1 (read surface) is built. Remaining: S2 analysis/ module (+semantic_grep), S3 LanguageService edit tools, S4 file operations, S5 LRU eviction + layer-5 worktree tests; roadmap in the S1 design doc. [type: docs] [source: plan-closeout-2026-09-23]" "$(pwd)"
```

Verify: `node ~/.claude/scripts/backlog.mjs count "$(pwd)"` — expected two fewer actionable rows than before Step 9, and lint `0 ERROR`.

- [ ] **Step 10: Commit**

```bash
git add AGENTS.md README.md CHANGELOG.md ai_docs
git commit -m "docs: S1 read surface conventions, parent-spec amendments, backlog sync"
```

- [ ] **Step 11: backlog: sync ai_docs/backlog.md**

Final todo required by the backlog contract: confirm `ai_docs/backlog.md` and `ai_docs/items/` reflect the shipped work (Step 9 did it through the sanctioned writer) and tell the operator the plan is ready for `/plan-closeout ai_docs/plans/2026-09-23-s1-read-surface.md`.

---

## Self-Review

**1. Spec coverage** (S1 design → task):

| Spec item | Task |
|---|---|
| D1 routing by question type; `failed`/partial results; dedup | 3, 10 (`usageQuery`/`ownerQuery`), 5, 12–14, 16 |
| D2 `file`+`line`+`text`(+`occurrence`), tokenization, own `LineIndex`, `SymbolNotOnLine`/`LineOutOfRange` | 4, 6, 7–9 |
| D3 grouped results, `src`, default cap 100, `omitted`, `external`, `w` | 5, 7, 8 |
| D4 trimmed tools; `workspace_status` health; `semantic_grep` deferred | 10 (`find_overrides`), 8 (`only`), 11, 16, 19, 23 |
| D5 registry + prerequisites (`broken-tsconfig-policy`, `handlers-ad-hoc-error-class`) | 1, 2, 3 |
| Tool contracts: `find_implementations`, `goto_type_definition`, `type_hierarchy`, `callers_callees`, `symbol_search`, `symbol_info`, `enclosing_symbol`, `project_diagnostics`, `workspace_diagnostics`, `diagnostic_details`, `get_syntax_tree` | 10, 11, 12, 13, 14, 11, 15, 16, 16, 17, 18 |
| Migration of the 4 shipped tools | 7, 8, 9 |
| Errors and codes (`SymbolNotOnLine`, `LineOutOfRange`, `NotCallable`, plus `NoSymbol`, `NoDiagnostic`, `InvalidArgument`, `InvalidTsconfig`) | 2, 3, 4, 11, 13, 17 |
| `tools/list` budget (≤400, ratchet at end of S1) | 20 |
| Red-first components (position, results, classifier, type_hierarchy, enclosing, kind names, diagnostics summary, cross-project merge/dedup) | 4, 5, 8, 12, 15, 18, 16, 13/14 |
| Layer 3 table on 3 compilers; layer 4 smoke; structural guards | 21, 22, 20 |
| Parent-spec amendments; AGENTS/README/architecture docs; backlog sync | 23 |

**Deliberate refinements of the spec discovered while planning** (folded back into the spec in Task 23 Step 2): `occ` and `kind` on hits; `external: string[]` listing absolute-path groups; the worker keeps the offset form internally; implementation hits are filtered to identifier-shaped declarations (the compiler also returns `[new Base()]`-style expressions for an interface); `symbol_info` gets signatures from the type checker (`getSignatureHelpItems` only answers inside call parentheses); `symbol_search` excludes declaration files unless `includeDeclarations`.

**2. Placeholder scan:** no "TBD"/"TODO"/"handle edge cases". Two steps deliberately compute a value from a real run instead of guessing it: Task 20 Step 5 (the `tools/list` ceiling is read from the failing assertion) and Task 20 Step 4 (which descriptions are over 400 characters is reported by the guard; the one certain offender, `apply_with_verify`, has its replacement text given).

**3. Type consistency:** `RawHit`/`Hit` (Task 5) gain `kind` in Task 10 and are used unchanged by Tasks 11–19; `Capped<RawHit>`, `capHits`, `groupUsage`, `usageResult` (Tasks 5, 7) are the only envelope path; `FailedProject` lives in `core/results.ts` (Task 5) and is imported by `context.ts` and `shape.ts`; `nodeAt` is defined in Task 8 and reused in Tasks 11–12; `locate`/`hitFactory`/`sourceOf` (Task 6) are the only position/hit builders; `ownerQuery`/`usageQuery` (Task 10) replace the hand-written bodies of the Task 1–6 handlers; registry kind names in `handler-registry.test.ts` and tool names in `test/helpers/tool-names.ts` are appended by the task that adds each kind/tool.
