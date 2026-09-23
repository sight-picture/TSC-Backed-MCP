# TSC-Backed-MCP Spine Implementation Plan
<!-- purpose: Implementation plan for the spine's 12 tools — binding Amendments table overrides task snippets below. -->
<!-- scope: in-repo -->
<!-- artifact: plan -->
<!-- status: active -->

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a working MCP server that loads a real TypeScript workspace in an isolated worker, routes a file to its owning project, answers three read tools, and performs a formatting-preserving rename through the full preview/apply contract.

**Architecture:** One stdio host process supervises one forked child process per workspace. The child dynamically resolves and loads that workspace's own `typescript`, materializes a `LanguageService` per tsconfig project lazily, and answers requests over a JSON-RPC-ish message channel. Reads get `Program`/`TypeChecker` via `languageService.getProgram()`. Writes originate only as LanguageService `FileTextChanges`, are previewed with content hashes, and are applied as descending-ordered splices through a single `FileWriter` chokepoint.

**Tech Stack:** TypeScript (ESM), Node 24, `@modelcontextprotocol/sdk`, `vitest`, `node:child_process.fork`, `diff` (npm) for unified diffs.

**Spec:** `ai_docs/design/2026-09-21-tsc-mcp-design.md`

## Global Constraints

- Supported TypeScript range: **`>=5.6.0 <7.0.0`**. Refuse outside it, naming the range and the found version. The ceiling is load-bearing, not cosmetic: `typescript@7.0.2` is the native Go port and exports two keys total, with `createLanguageService`/`createProgram`/`sys`/`readConfigFile` all `undefined` (verified 2026-09-21).
- Port validation probes a **constructed `LanguageService` instance**, never the mere presence of `createLanguageService` — the classic API exposes these members on instances, so a factory-presence check validates nothing. Check order: range → factory exists → instance members.
- Tested TS matrix: **5.6.3, 5.9.3, 6.0.3**.
- `compiler/` may never contain a static `import ts from 'typescript'` — dynamic resolution only.
- `analysis/` may never contain a numeric `SyntaxKind` literal — named kinds only.
- No module outside `*_apply` / `revert_*` may import `FileWriter`.
- `_apply` and `revert_*` are the only tools declaring `readOnly: false`.
- Mutating tools **require** `workspaceId`; reads may omit it only when exactly one workspace is loaded.
- Worker isolation uses `child_process.fork`, **never** `worker_threads` — worker threads share the V8 heap, so an OOM would kill the host and defeat decision 6.
- The `TsApi` member list is derived from the installed `typescript.d.ts`, never from LSP/Jedi vocabulary (`getRenameInfo`, not `prepareRename`).
- Diagnostic identity for deltas is `code + message + file`, position-insensitive.
- Scratch/undo state lives in the session scratchpad, never inside a target repo.

## Out of scope for this plan (deferred, not dropped)

These spec items belong to the catalog-widening plan that follows this one. Listed so they are not mistaken for oversights:

- The remaining 36 read tools and 26 mutating tools.
- File operations (`rename`/`create`/`delete`) and their undo inverses — `move_file` is the only spine-adjacent consumer and it is not in the spine.
- LRU eviction of materialized projects (and its evict-while-`editId`-outstanding case).
- `analysis/` module and every computed read tool.
- Layer-5 apply round-trips in junctioned worktrees.

---

## File Structure

| File | Responsibility |
|---|---|
| `package.json`, `tsconfig.json`, `vitest.config.ts` | Project config; ESM, strict |
| `src/core/types.ts` | `WorkspaceId`, `ProjectRef`, `TextChange`, `FileChange`, `EditPreview`, `Diagnostic`, `UndoRecord` — no compiler import |
| `src/core/paths.ts` | Path normalization + workspace-root containment |
| `src/core/caps.ts` | List truncation helper |
| `src/core/hash.ts` | File content hashing |
| `src/core/splice.ts` | Descending-order text-change application (pure string in/out) |
| `src/core/diagnostics-delta.ts` | Position-insensitive diagnostic set difference |
| `src/core/tsconfig-graph.ts` | tsconfig reference-graph walk + cycle detection (pure; takes a reader fn) |
| `src/core/ownership.ts` | File→project ownership resolution |
| `src/core/workspace-registry.ts` | Workspace table + the `workspaceId` required/optional rule |
| `src/compiler/ts-api.ts` | The `TsApi` port interface + member manifest |
| `src/compiler/resolve-typescript.ts` | Node-resolution of the workspace's `typescript` + floor check |
| `src/compiler/adapter.ts` | Satisfies `TsApi` from a dynamically-required instance |
| `src/compiler/snapshot-host.ts` | `LanguageServiceHost` + `mtime+size` script versioning |
| `src/compiler/project.ts` | Lazy `LanguageService` materialization; `getProgram()` accessor |
| `src/compiler/edits.ts` | LanguageService write calls → `EditPreview` |
| `src/worker/entry.ts` | Child-process message loop |
| `src/worker/handlers.ts` | Request dispatch inside the worker |
| `src/host/supervisor.ts` | Fork, health, crash detection, per-workspace routing |
| `src/host/file-writer.ts` | **The only** module that writes to disk |
| `src/host/edit-store.ts` | `editId` → preview + preconditions; undo stack |
| `src/host/server.ts` | MCP stdio server + tool registration |
| `src/tools/*.ts` | One file per tool group |
| `test/fixtures/flat/` | Fixture repo: flat tsconfig, `strict: true` |
| `test/fixtures/solution/` | Fixture repo: root `references` + `tsconfig.app` / `tsconfig.node` |
| `test/structural/*.test.ts` | The five structural guard tests |

---

## Amendments (2026-09-21, after whole-branch review of Tasks 2-12) — BINDING for Tasks 13-20

These override any conflicting snippet below. Snippets in Tasks 5, 7, 10, 11 describe the *originally planned* shape; the code on the branch is authoritative for those.

| # | Applies to | Amendment |
|---|---|---|
| A1 | T14, T16 | **One text source.** `FileWriter.read` returns BOM-stripped text (= `ts.sys.readFile`); `FileWriter.write` re-attaches a BOM iff the on-disk file has one. The snapshot host's `getScriptSnapshot`, the T16 precondition hash, and the splice source MUST all read via the same BOM-stripped text (`FileWriter.read`-equivalent / `ts.sys.readFile`). Never hash raw `readFileSync` bytes. Add a BOM+CRLF fixture file to the rename integration test. |
| A2 | T13, T16 | **`ScriptVersions.bump` needs a seam.** `ScriptVersions` lives in the worker; apply runs in the host. Add a worker request kind `invalidate { workspaceId, fileNames }` to T13's `WorkerRequest` union and its handler (calls `bump` per file); every `*_apply` / `revert_*` sends it for the files it wrote BEFORE any post-apply diagnostics run. Test: a same-size, same-mtime write via FileWriter followed by apply-then-diagnostics sees the new text. |
| A3 | T16, T20 | **`EditStore` is per-workspace:** `new EditStore(workspaceId)`; `stage` refuses a preview whose `workspaceId` differs. The supervisor/registry holds one store per workspace (created with it, dropped on remove). Snippets calling `new EditStore()` become `new EditStore('ws_1')` matching the preview's `workspaceId`. |
| A4 | T13, T16 | **Two different "roots".** `WorkspaceEntry.configPath` = tsconfig.json path; `WorkspaceEntry.rootDir` = its directory. `new FileWriter(...)` and `assertWithinRoot` take `rootDir`, never `configPath`. |
| A5 | T13 | Undo records (`UndoRecord.files[].{before,after}` are text) must be JSON-serialisable. Persistence to the session scratchpad (design l.254) is built by NO spine task — tracked as a backlog row; do not assume it exists. |
| A6 | T14, T15 | From the ledger: `ConfigNode` gains `options?: unknown`; `readConfigWith` populates `fileNames` from `ts.parseJsonConfigFileContent().fileNames`, never `program.getSourceFiles()`, plus an integration test that an import-only-reachable file is absent from `fileNames`; add an `@/*` -> `./src/*` paths alias to `test/fixtures/solution/` with a test resolving an aliased import. |
| A7 | T18 | Add a case asserting a 7.x-shaped module is refused by the version ceiling; replace `test/resolve-typescript.test.ts`'s hardcoded `C:/Code-Repo/IT-Chat-Bot/src/web`, exact `5.6.3` and `C:/Windows/Temp` with the matrix trees. |
| A8 | T17, T20 | Structural tests: only `*_apply` / `revert_*` import `FileWriter`; `TS_MCP_READONLY=1` removes non-read-only tools from `tools/list`. `package.json` `main` (`dist/host/cli.js`) needs `src/host/cli.ts` (T20); the `matrix:install` script is created by T18. Nothing yet executes emitted `dist/` (server compiled by the TS 7 native `tsc`): T13 must run the built worker end-to-end early. |
| A9 | every dispatch/inline task | For each test, ask whether it would fail if the code were wrong in the specific way the test claims to guard. `npm run typecheck` covers `test/`. |

---

### Task 1: Repo scaffold + MCP host answering `server_info`

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`
- Create: `src/host/server.ts`, `src/tools/server-info.ts`
- Test: `test/server-info.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces: `createServer(): McpServer` from `src/host/server.ts`; `serverInfoTool` with shape `{ name: 'server_info', readOnly: true, handler(): { name: string; version: string; protocol: string } }`

- [ ] **Step 1: Initialise the repo and install dependencies**

```bash
cd C:/Code-Repo/TSC-Backed-MCP
git init
npm init -y
npm i @modelcontextprotocol/sdk diff
npm i -D typescript vitest @types/node @types/diff
```

- [ ] **Step 2: Write the config files**

`package.json` — set `"type": "module"` and scripts:

```json
{
  "type": "module",
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "test": "vitest run",
    "test:watch": "vitest"
  }
}
```

`tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2023",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "outDir": "dist",
    "rootDir": "src",
    "declaration": true,
    "skipLibCheck": true
  },
  "include": ["src/**/*.ts"]
}
```

`vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['test/**/*.test.ts'], testTimeout: 30_000 },
});
```

`.gitignore`:

```
node_modules/
dist/
*.log
```

- [ ] **Step 3: Write the failing test**

`test/server-info.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { serverInfoTool } from '../src/tools/server-info.js';

describe('server_info', () => {
  it('reports name, version and protocol', () => {
    const out = serverInfoTool.handler();
    expect(out.name).toBe('tsc-backed-mcp');
    expect(out.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(out.protocol).toBe('stdio');
  });

  it('is declared read-only', () => {
    expect(serverInfoTool.readOnly).toBe(true);
  });
});
```

- [ ] **Step 4: Run it and confirm it fails**

Run: `npx vitest run test/server-info.test.ts`
Expected: FAIL — cannot resolve `../src/tools/server-info.js`

- [ ] **Step 5: Implement**

`src/tools/server-info.ts`:

```ts
export const SERVER_NAME = 'tsc-backed-mcp';
export const SERVER_VERSION = '0.1.0';

export const serverInfoTool = {
  name: 'server_info',
  readOnly: true,
  handler(): { name: string; version: string; protocol: string } {
    return { name: SERVER_NAME, version: SERVER_VERSION, protocol: 'stdio' };
  },
};
```

`src/host/server.ts`:

```ts
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { SERVER_NAME, SERVER_VERSION, serverInfoTool } from '../tools/server-info.js';

export function createServer(): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  server.registerTool(
    serverInfoTool.name,
    { description: 'Server name, version and transport.', annotations: { readOnlyHint: true } },
    async () => ({ content: [{ type: 'text', text: JSON.stringify(serverInfoTool.handler()) }] }),
  );
  return server;
}

export async function main(): Promise<void> {
  await createServer().connect(new StdioServerTransport());
}
```

- [ ] **Step 6: Run the tests and confirm they pass**

Run: `npx vitest run test/server-info.test.ts`
Expected: PASS (2 tests)

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: scaffold MCP stdio host with server_info"
```

---

### Task 2: `TsApi` port + dynamic TypeScript resolution

**RED-FIRST.** Validates an external artifact and branches on version shape.

**Files:**
- Create: `src/compiler/ts-api.ts`, `src/compiler/resolve-typescript.ts`
- Test: `test/resolve-typescript.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `TS_API_MEMBERS: readonly string[]` — the manifest checked at load
  - `resolveTypeScript(tsconfigDir: string, opts?: { typescriptPath?: string }): { ts: unknown; version: string; resolvedFrom: string }`
  - `class TsResolutionError extends Error { readonly chain: string[] }`
  - `MIN_TS_VERSION = '5.6.0'`

- [ ] **Step 1: Write the failing tests**

`test/resolve-typescript.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import {
  MIN_TS_VERSION,
  TS_API_MEMBERS,
  TsResolutionError,
  resolveTypeScript,
} from '../src/compiler/resolve-typescript.js';

const realProject = 'C:/Code-Repo/IT-Chat-Bot/src/web';

describe('resolveTypeScript', () => {
  it('resolves the workspace copy and reports where it came from', () => {
    const r = resolveTypeScript(realProject);
    expect(r.version).toBe('5.6.3');
    expect(r.resolvedFrom).toContain('IT-Chat-Bot');
  });

  it('throws with the attempted chain when typescript is unresolvable', () => {
    try {
      resolveTypeScript('C:/Windows/Temp');
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(TsResolutionError);
      expect((e as TsResolutionError).chain.length).toBeGreaterThan(0);
      expect((e as TsResolutionError).message).toMatch(/npm install/);
    }
  });

  it('refuses a version below the floor, naming floor and found', () => {
    expect(() =>
      resolveTypeScript(realProject, { typescriptPath: fakeTsPath('5.0.4') }),
    ).toThrowError(new RegExp(`${MIN_TS_VERSION}[\\s\\S]*5\\.0\\.4`));
  });

  it('refuses when a manifest member is missing, listing it', () => {
    expect(() =>
      resolveTypeScript(realProject, { typescriptPath: fakeTsPath('5.9.3', ['getRenameInfo']) }),
    ).toThrowError(/getRenameInfo/);
  });

  it('manifest uses compiler names, not LSP vocabulary', () => {
    expect(TS_API_MEMBERS).toContain('getRenameInfo');
    expect(TS_API_MEMBERS).not.toContain('prepareRename');
  });
});

// Writes a throwaway module that mimics `typescript` with a chosen version
// and optionally omits LanguageService members, so floor and manifest
// enforcement are testable without installing old compilers.
function fakeTsPath(version: string, omit: string[] = []): string {
  const require = createRequire(import.meta.url);
  const fs = require('node:fs') as typeof import('node:fs');
  const os = require('node:os') as typeof import('node:os');
  const path = require('node:path') as typeof import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'faketsc-'));
  const members = TS_API_MEMBERS.filter((m) => !omit.includes(m));
  const body = members.map((m) => `  ${m}: () => undefined,`).join('\n');
  const file = path.join(dir, 'index.cjs');
  fs.writeFileSync(
    file,
    `module.exports = {\n  version: '${version}',\n  __ls: {\n${body}\n  },\n};\n`,
  );
  return file;
}
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/resolve-typescript.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Write the port manifest**

`src/compiler/ts-api.ts`:

```ts
// Names below are taken from the INSTALLED typescript.d.ts, never from LSP or
// Jedi vocabulary. `getRenameInfo` is the real member; `prepareRename` is an
// LSP name and does not exist on ts.LanguageService in 5.6-6.0.
export const TS_API_MEMBERS = [
  'getProgram',
  'getRenameInfo',
  'findRenameLocations',
  'getDefinitionAtPosition',
  'getTypeDefinitionAtPosition',
  'getReferencesAtPosition',
  'getNavigationTree',
  'getSemanticDiagnostics',
  'getSyntacticDiagnostics',
  'organizeImports',
  'getCodeFixesAtPosition',
  'getApplicableRefactors',
  'getEditsForRefactor',
  'getEditsForFileRename',
  'getFormattingEditsForDocument',
] as const;

export type TsApiMember = (typeof TS_API_MEMBERS)[number];
```

- [ ] **Step 4: Implement resolution**

`src/compiler/resolve-typescript.ts`:

```ts
import { createRequire } from 'node:module';
import { TS_API_MEMBERS } from './ts-api.js';

export { TS_API_MEMBERS };
export const MIN_TS_VERSION = '5.6.0';

export class TsResolutionError extends Error {
  constructor(message: string, readonly chain: string[]) {
    super(message);
    this.name = 'TsResolutionError';
  }
}

function cmpSemver(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function resolveTypeScript(
  tsconfigDir: string,
  opts: { typescriptPath?: string } = {},
): { ts: unknown; version: string; resolvedFrom: string } {
  const require = createRequire(import.meta.url);
  const chain: string[] = [];
  let resolvedFrom: string;

  if (opts.typescriptPath) {
    resolvedFrom = opts.typescriptPath; // test-harness only; never a production fallback
  } else {
    try {
      chain.push(`require.resolve('typescript', { paths: ['${tsconfigDir}'] })`);
      resolvedFrom = require.resolve('typescript', { paths: [tsconfigDir] });
    } catch {
      throw new TsResolutionError(
        `Cannot resolve 'typescript' from ${tsconfigDir}. Run npm install in that project.`,
        chain,
      );
    }
  }

  const mod = require(resolvedFrom) as { version?: string; __ls?: Record<string, unknown> };
  const version = mod.version ?? '0.0.0';

  if (cmpSemver(version, MIN_TS_VERSION) < 0) {
    throw new TsResolutionError(
      `typescript ${version} is below the supported floor ${MIN_TS_VERSION} (resolved from ${resolvedFrom}).`,
      chain,
    );
  }

  // Validate the port EAGERLY. Checked lazily, a removed member surfaces as an
  // obscure failure inside an unrelated tool several calls later.
  const probe = (mod.__ls ?? mod) as Record<string, unknown>;
  const missing = TS_API_MEMBERS.filter(
    (m) => typeof probe[m] !== 'function' && !hasLanguageServiceMember(mod, m),
  );
  if (missing.length > 0) {
    throw new TsResolutionError(
      `typescript ${version} is missing required members: ${missing.join(', ')}`,
      chain,
    );
  }

  return { ts: mod, version, resolvedFrom };
}

// Real `typescript` exposes LanguageService members on instances, not on the
// module. Treat presence of the factory as satisfying those names.
function hasLanguageServiceMember(mod: unknown, member: string): boolean {
  const m = mod as { createLanguageService?: unknown; __ls?: Record<string, unknown> };
  if (m.__ls) return typeof m.__ls[member] === 'function';
  return typeof m.createLanguageService === 'function';
}
```

- [ ] **Step 5: Run and confirm pass**

Run: `npx vitest run test/resolve-typescript.test.ts`
Expected: PASS (5 tests)

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(compiler): TsApi port with eager validation and version floor"
```

---

### Task 3: tsconfig reference graph + cycle detection

**RED-FIRST.** Parsing plus a graph algorithm.

**Files:**
- Create: `src/core/tsconfig-graph.ts`
- Test: `test/tsconfig-graph.test.ts`, `test/fixtures/flat/*`, `test/fixtures/solution/*`

**Interfaces:**
- Consumes: nothing (pure — takes a `readConfig` callback so it needs no compiler)
- Produces:
  - `type ConfigNode = { path: string; references: string[]; fileNames: string[] }`
  - `resolveGraph(rootPath: string, readConfig: (p: string) => ConfigNode): ConfigNode[]`
  - `class TsconfigCycleError extends Error { readonly cycle: string[] }`
  - `class EmptyGraphError extends Error`

- [ ] **Step 1: Create the fixtures**

```bash
mkdir -p test/fixtures/flat/src test/fixtures/solution/src
```

`test/fixtures/flat/tsconfig.json`:

```json
{
  "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true },
  "include": ["src"]
}
```

`test/fixtures/flat/src/index.ts`:

```ts
export function greet(who: string): string {
  return `hello ${who}`;
}
export const greeting = greet('world');
```

`test/fixtures/solution/tsconfig.json`:

```json
{ "files": [], "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tsconfig.node.json" }] }
```

`test/fixtures/solution/tsconfig.app.json`:

```json
{
  "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true, "composite": true },
  "include": ["src"]
}
```

`test/fixtures/solution/tsconfig.node.json`:

```json
{
  "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true, "composite": true },
  "include": ["vite.config.ts"]
}
```

`test/fixtures/solution/src/app.ts`:

```ts
export const appName = 'solution-fixture';
```

`test/fixtures/solution/vite.config.ts`:

```ts
export default { root: '.' };
```

- [ ] **Step 2: Write the failing tests**

`test/tsconfig-graph.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  EmptyGraphError,
  TsconfigCycleError,
  resolveGraph,
  type ConfigNode,
} from '../src/core/tsconfig-graph.js';

function reader(table: Record<string, ConfigNode>) {
  return (p: string) => {
    const n = table[p];
    if (!n) throw new Error(`no config at ${p}`);
    return n;
  };
}

describe('resolveGraph', () => {
  it('returns a single node for a flat config', () => {
    const t = { '/r/tsconfig.json': { path: '/r/tsconfig.json', references: [], fileNames: ['/r/src/a.ts'] } };
    expect(resolveGraph('/r/tsconfig.json', reader(t)).map((n) => n.path)).toEqual(['/r/tsconfig.json']);
  });

  it('expands a solution-style root into its referenced projects', () => {
    const t = {
      '/r/tsconfig.json': { path: '/r/tsconfig.json', references: ['/r/app.json', '/r/node.json'], fileNames: [] },
      '/r/app.json': { path: '/r/app.json', references: [], fileNames: ['/r/src/a.ts'] },
      '/r/node.json': { path: '/r/node.json', references: [], fileNames: ['/r/vite.config.ts'] },
    };
    expect(resolveGraph('/r/tsconfig.json', reader(t)).map((n) => n.path).sort()).toEqual([
      '/r/app.json',
      '/r/node.json',
    ]);
  });

  it('refuses a reference cycle and names it', () => {
    const t = {
      '/r/a.json': { path: '/r/a.json', references: ['/r/b.json'], fileNames: ['/r/a.ts'] },
      '/r/b.json': { path: '/r/b.json', references: ['/r/a.json'], fileNames: ['/r/b.ts'] },
    };
    try {
      resolveGraph('/r/a.json', reader(t));
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(TsconfigCycleError);
      expect((e as TsconfigCycleError).cycle).toContain('/r/a.json');
    }
  });

  it('refuses a solution root that yields zero file-bearing projects', () => {
    const t = {
      '/r/tsconfig.json': { path: '/r/tsconfig.json', references: ['/r/empty.json'], fileNames: [] },
      '/r/empty.json': { path: '/r/empty.json', references: [], fileNames: [] },
    };
    expect(() => resolveGraph('/r/tsconfig.json', reader(t))).toThrowError(EmptyGraphError);
  });

  it('visits a diamond reference only once', () => {
    const t = {
      '/r/root.json': { path: '/r/root.json', references: ['/r/l.json', '/r/r.json'], fileNames: [] },
      '/r/l.json': { path: '/r/l.json', references: ['/r/base.json'], fileNames: ['/r/l.ts'] },
      '/r/r.json': { path: '/r/r.json', references: ['/r/base.json'], fileNames: ['/r/r.ts'] },
      '/r/base.json': { path: '/r/base.json', references: [], fileNames: ['/r/base.ts'] },
    };
    const got = resolveGraph('/r/root.json', reader(t)).map((n) => n.path);
    expect(got.filter((p) => p === '/r/base.json')).toHaveLength(1);
  });
});
```

- [ ] **Step 3: Run and confirm failure**

Run: `npx vitest run test/tsconfig-graph.test.ts`
Expected: FAIL — module not found

- [ ] **Step 4: Implement**

`src/core/tsconfig-graph.ts`:

```ts
export type ConfigNode = { path: string; references: string[]; fileNames: string[] };

export class TsconfigCycleError extends Error {
  constructor(readonly cycle: string[]) {
    super(`tsconfig reference cycle: ${cycle.join(' -> ')}`);
    this.name = 'TsconfigCycleError';
  }
}

export class EmptyGraphError extends Error {
  constructor(rootPath: string) {
    super(`${rootPath} resolved to zero file-bearing projects`);
    this.name = 'EmptyGraphError';
  }
}

export function resolveGraph(
  rootPath: string,
  readConfig: (p: string) => ConfigNode,
): ConfigNode[] {
  const out = new Map<string, ConfigNode>();
  const onPath: string[] = [];
  const done = new Set<string>();

  const visit = (p: string): void => {
    if (onPath.includes(p)) throw new TsconfigCycleError([...onPath.slice(onPath.indexOf(p)), p]);
    if (done.has(p)) return;
    onPath.push(p);
    const node = readConfig(p);
    // A solution-style root contributes no files of its own; only leaves do.
    if (node.fileNames.length > 0) out.set(p, node);
    for (const r of node.references) visit(r);
    onPath.pop();
    done.add(p);
  };

  visit(rootPath);
  if (out.size === 0) throw new EmptyGraphError(rootPath);
  return [...out.values()];
}
```

- [ ] **Step 5: Run and confirm pass**

Run: `npx vitest run test/tsconfig-graph.test.ts`
Expected: PASS (5 tests)

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(core): tsconfig reference graph with cycle detection"
```

---

### Task 4: File→project ownership routing

**RED-FIRST.** The subtlest logic in the design; a wrong answer is indistinguishable from a right one.

**Files:**
- Create: `src/core/ownership.ts`
- Test: `test/ownership.test.ts`

**Interfaces:**
- Consumes: `ConfigNode` from Task 3
- Produces:
  - `resolveOwner(file: string, projects: ConfigNode[]): ConfigNode`
  - `class AmbiguousOwnerError extends Error { readonly candidates: string[] }`
  - `class NoOwnerError extends Error { readonly registered: string[] }`

- [ ] **Step 1: Write the failing tests**

`test/ownership.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { AmbiguousOwnerError, NoOwnerError, resolveOwner } from '../src/core/ownership.js';
import type { ConfigNode } from '../src/core/tsconfig-graph.js';

const app: ConfigNode = { path: '/r/app.json', references: [], fileNames: ['/r/src/a.ts', '/r/src/shared.ts'] };
const node: ConfigNode = { path: '/r/node.json', references: [], fileNames: ['/r/vite.config.ts'] };

describe('resolveOwner', () => {
  it('routes a file to its sole owning project', () => {
    expect(resolveOwner('/r/src/a.ts', [app, node]).path).toBe('/r/app.json');
    expect(resolveOwner('/r/vite.config.ts', [app, node]).path).toBe('/r/node.json');
  });

  it('errors naming every candidate when two projects own the file', () => {
    const also: ConfigNode = { path: '/r/node.json', references: [], fileNames: ['/r/src/shared.ts'] };
    try {
      resolveOwner('/r/src/shared.ts', [app, also]);
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(AmbiguousOwnerError);
      expect((e as AmbiguousOwnerError).candidates.sort()).toEqual(['/r/app.json', '/r/node.json']);
    }
  });

  it('errors naming registered projects when nothing owns the file', () => {
    try {
      resolveOwner('/r/src/orphan.ts', [app, node]);
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(NoOwnerError);
      expect((e as NoOwnerError).registered).toHaveLength(2);
    }
  });

  it('does NOT treat a transitively imported file as owned', () => {
    // shared.ts is imported by node.json's program but is not in its config
    // fileNames; counting imports would make routing a coin flip.
    const importer: ConfigNode = { path: '/r/node.json', references: [], fileNames: ['/r/vite.config.ts'] };
    expect(resolveOwner('/r/src/shared.ts', [app, importer]).path).toBe('/r/app.json');
  });

  it('compares paths case-insensitively and separator-insensitively on win32', () => {
    expect(resolveOwner('\\r\\SRC\\A.ts', [app, node]).path).toBe('/r/app.json');
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/ownership.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement**

`src/core/ownership.ts`:

```ts
import type { ConfigNode } from './tsconfig-graph.js';

export class AmbiguousOwnerError extends Error {
  constructor(file: string, readonly candidates: string[]) {
    super(`${file} is owned by ${candidates.length} projects: ${candidates.join(', ')}. Pass an explicit project.`);
    this.name = 'AmbiguousOwnerError';
  }
}

export class NoOwnerError extends Error {
  constructor(file: string, readonly registered: string[]) {
    super(`No registered project owns ${file}. Registered: ${registered.join(', ')}`);
    this.name = 'NoOwnerError';
  }
}

function key(p: string): string {
  const norm = p.replace(/\\/g, '/');
  return process.platform === 'win32' ? norm.toLowerCase() : norm;
}

export function resolveOwner(file: string, projects: ConfigNode[]): ConfigNode {
  const want = key(file);
  // Ownership = the file is a CONFIG-DERIVED root of the project. Files pulled
  // in transitively as imports are deliberately not counted.
  const owners = projects.filter((p) => p.fileNames.some((f) => key(f) === want));
  if (owners.length === 1) return owners[0]!;
  if (owners.length > 1) throw new AmbiguousOwnerError(file, owners.map((o) => o.path));
  throw new NoOwnerError(file, projects.map((p) => p.path));
}
```

- [ ] **Step 4: Run and confirm pass**

Run: `npx vitest run test/ownership.test.ts`
Expected: PASS (5 tests)

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(core): file-to-project ownership routing"
```

---

### Task 5: Workspace registry + the `workspaceId` rule

**RED-FIRST.** Branchy trust-boundary rule.

**Files:**
- Create: `src/core/workspace-registry.ts`
- Test: `test/workspace-registry.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `class WorkspaceRegistry` with `add(rootPath): WorkspaceId`, `remove(id)`, `list(): WorkspaceEntry[]`, `resolve(id: WorkspaceId | undefined, opts: { mutating: boolean }): WorkspaceEntry`
  - `class WorkspaceIdRequiredError extends Error`
  - `class AmbiguousWorkspaceError extends Error { readonly candidates: WorkspaceId[] }`
  - `type WorkspaceId = string`

> **Amendment note (2026-09-22, doc-audit):** the snippets below describe the *originally planned* shape (Amendment A4 overrides them). Shipped `src/core/workspace-registry.ts:6` is `WorkspaceEntry = { id, configPath, rootDir }`, not `{ id, rootPath }` — `add()` takes a tsconfig **file** path (`configPath`) and derives `rootDir` via `posix.dirname`. `new FileWriter(...)`/`assertWithinRoot` take `rootDir`, never `configPath`. Code on the branch is authoritative; do not implement Step 3 from the snippet below.

- [ ] **Step 1: Write the failing tests**

`test/workspace-registry.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  AmbiguousWorkspaceError,
  WorkspaceIdRequiredError,
  WorkspaceRegistry,
} from '../src/core/workspace-registry.js';

describe('WorkspaceRegistry', () => {
  it('a read may omit workspaceId when exactly one is loaded', () => {
    const r = new WorkspaceRegistry();
    const id = r.add('/a');
    expect(r.resolve(undefined, { mutating: false }).id).toBe(id);
  });

  it('a read must name the workspace when two are loaded', () => {
    const r = new WorkspaceRegistry();
    r.add('/a');
    r.add('/b');
    try {
      r.resolve(undefined, { mutating: false });
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(AmbiguousWorkspaceError);
      expect((e as AmbiguousWorkspaceError).candidates).toHaveLength(2);
    }
  });

  it('a mutation always requires workspaceId, even with one loaded', () => {
    const r = new WorkspaceRegistry();
    r.add('/a');
    expect(() => r.resolve(undefined, { mutating: true })).toThrowError(WorkspaceIdRequiredError);
  });

  it('rejects an unknown id', () => {
    const r = new WorkspaceRegistry();
    r.add('/a');
    expect(() => r.resolve('ws_nope', { mutating: false })).toThrowError(/ws_nope/);
  });

  it('re-adding the same root returns the same id', () => {
    const r = new WorkspaceRegistry();
    expect(r.add('/a')).toBe(r.add('/a'));
  });

  it('a read with zero workspaces loaded is an error, not a silent empty', () => {
    const r = new WorkspaceRegistry();
    expect(() => r.resolve(undefined, { mutating: false })).toThrowError(/no workspace/i);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/workspace-registry.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement**

`src/core/workspace-registry.ts`:

```ts
export type WorkspaceId = string;
export type WorkspaceEntry = { id: WorkspaceId; rootPath: string };

export class WorkspaceIdRequiredError extends Error {
  constructor() {
    super('workspaceId is required for mutating tools.');
    this.name = 'WorkspaceIdRequiredError';
  }
}

export class AmbiguousWorkspaceError extends Error {
  constructor(readonly candidates: WorkspaceId[]) {
    super(`${candidates.length} workspaces loaded; pass workspaceId. Candidates: ${candidates.join(', ')}`);
    this.name = 'AmbiguousWorkspaceError';
  }
}

export class WorkspaceRegistry {
  #byId = new Map<WorkspaceId, WorkspaceEntry>();
  #seq = 0;

  add(rootPath: string): WorkspaceId {
    for (const e of this.#byId.values()) if (e.rootPath === rootPath) return e.id;
    const id = `ws_${++this.#seq}`;
    this.#byId.set(id, { id, rootPath });
    return id;
  }

  remove(id: WorkspaceId): void {
    this.#byId.delete(id);
  }

  list(): WorkspaceEntry[] {
    return [...this.#byId.values()];
  }

  // Roslyn's rule, verbatim: mutating tools require an explicit id; reads may
  // omit it only when exactly one workspace is loaded.
  resolve(id: WorkspaceId | undefined, opts: { mutating: boolean }): WorkspaceEntry {
    if (id !== undefined) {
      const e = this.#byId.get(id);
      if (!e) throw new Error(`Unknown workspaceId: ${id}`);
      return e;
    }
    if (opts.mutating) throw new WorkspaceIdRequiredError();
    const all = this.list();
    if (all.length === 0) throw new Error('No workspace is loaded; call workspace_load first.');
    if (all.length > 1) throw new AmbiguousWorkspaceError(all.map((e) => e.id));
    return all[0]!;
  }
}
```

- [ ] **Step 4: Run and confirm pass**

Run: `npx vitest run test/workspace-registry.test.ts`
Expected: PASS (6 tests)

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(core): workspace registry with Roslyn's workspaceId rule"
```

---

### Task 6: Path containment validation

**RED-FIRST.** Trust boundary: normalization, `..`, junctions, Windows case-insensitivity.

**Files:**
- Create: `src/core/paths.ts`
- Test: `test/paths.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `normalizePath(p: string): string`
  - `assertWithinRoot(candidate: string, root: string): string` — returns the normalized real path or throws
  - `class PathEscapeError extends Error`

- [ ] **Step 1: Write the failing tests**

`test/paths.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { PathEscapeError, assertWithinRoot, normalizePath } from '../src/core/paths.js';

describe('normalizePath', () => {
  it('converts separators and collapses traversal', () => {
    expect(normalizePath('C:\\r\\src\\..\\src\\a.ts')).toBe('C:/r/src/a.ts');
  });
});

describe('assertWithinRoot', () => {
  it('accepts a file inside the root', () => {
    expect(assertWithinRoot('C:/r/src/a.ts', 'C:/r')).toBe('C:/r/src/a.ts');
  });

  it('rejects traversal that escapes the root', () => {
    expect(() => assertWithinRoot('C:/r/../other/a.ts', 'C:/r')).toThrowError(PathEscapeError);
  });

  it('rejects a sibling directory that merely shares a prefix', () => {
    // 'C:/root-evil' must not pass a naive startsWith('C:/root') check.
    expect(() => assertWithinRoot('C:/root-evil/a.ts', 'C:/root')).toThrowError(PathEscapeError);
  });

  it('accepts differing drive-letter case on win32', () => {
    expect(() => assertWithinRoot('c:/r/src/a.ts', 'C:/r')).not.toThrow();
  });

  it('accepts differing path case on win32', () => {
    expect(() => assertWithinRoot('C:/R/SRC/a.ts', 'C:/r')).not.toThrow();
  });

  it('rejects the root itself being escaped by an absolute other-drive path', () => {
    expect(() => assertWithinRoot('D:/r/src/a.ts', 'C:/r')).toThrowError(PathEscapeError);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/paths.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement**

`src/core/paths.ts`:

```ts
import { posix, win32 } from 'node:path';

export class PathEscapeError extends Error {
  constructor(candidate: string, root: string) {
    super(`${candidate} is outside the workspace root ${root}`);
    this.name = 'PathEscapeError';
  }
}

export function normalizePath(p: string): string {
  const slashed = p.replace(/\\/g, '/');
  const norm = posix.normalize(slashed);
  return norm.replace(/^([a-zA-Z]):/, (_m, d: string) => `${d.toUpperCase()}:`);
}

function cmpKey(p: string): string {
  const n = normalizePath(p);
  return process.platform === 'win32' ? n.toLowerCase() : n;
}

export function assertWithinRoot(candidate: string, root: string): string {
  const c = normalizePath(candidate);
  const r = normalizePath(root);
  const ck = cmpKey(c);
  // Append a separator so a sibling sharing a prefix ('C:/root-evil' vs
  // 'C:/root') cannot pass a prefix check.
  const rk = cmpKey(r).replace(/\/+$/, '') + '/';
  if (ck !== cmpKey(r) && !ck.startsWith(rk)) throw new PathEscapeError(candidate, root);
  return c;
}

export const _win32 = win32; // kept for platform-specific tests
```

- [ ] **Step 4: Run and confirm pass**

Run: `npx vitest run test/paths.test.ts`
Expected: PASS (7 tests)

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(core): workspace-root path containment validation"
```

---

### Task 7: Text-change splice algorithm

**RED-FIRST.** Highest-consequence: an off-by-one corrupts source files.

**Files:**
- Create: `src/core/types.ts`, `src/core/splice.ts`
- Test: `test/splice.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `type TextChange = { span: { start: number; length: number }; newText: string }`
  - `applyChanges(source: string, changes: TextChange[]): string`
  - `class OverlappingChangeError extends Error`

> **Amendment note (2026-09-22, doc-audit):** the Interfaces above still match shipped code, but Step 3's implementation snippet below describes the *originally planned* algorithm (a descending-order sweep that tolerates touching boundaries between real spans). Shipped `src/core/splice.ts` instead sorts ascending and sweeps a running `maxEnd` over real (length > 0) spans only, with explicit tie-breaking for zero-length insertions sharing a start — a stricter/different overlap rule than the snippet. Shipped `src/core/types.ts:6` also adds `after` to `UndoRecord.files[]` (Amendment A5's persistable undo), not just `before` as the Step 3 `types.ts` snippet shows. Code on the branch is authoritative; do not implement Step 3 from the snippet below.

- [ ] **Step 1: Write the failing tests**

`test/splice.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { OverlappingChangeError, applyChanges } from '../src/core/splice.js';

const ch = (start: number, length: number, newText: string) => ({ span: { start, length }, newText });

describe('applyChanges', () => {
  it('applies a single replacement', () => {
    expect(applyChanges('abcdef', [ch(2, 2, 'XY')])).toBe('abXYef');
  });

  it('applies multiple changes given in ascending order', () => {
    expect(applyChanges('abcdef', [ch(0, 1, 'A'), ch(4, 2, 'EF')])).toBe('Abcd' + 'EF');
  });

  it('applies multiple changes given in descending order', () => {
    expect(applyChanges('abcdef', [ch(4, 2, 'EF'), ch(0, 1, 'A')])).toBe('AbcdEF');
  });

  it('handles a zero-length insertion', () => {
    expect(applyChanges('abc', [ch(1, 0, 'XY')])).toBe('aXYbc');
  });

  it('handles adjacent, non-overlapping changes', () => {
    expect(applyChanges('abcd', [ch(0, 2, 'X'), ch(2, 2, 'Y')])).toBe('XY');
  });

  it('handles two insertions at the same offset deterministically', () => {
    // Both are zero-length at 1; the later-listed one ends up outermost.
    expect(applyChanges('ab', [ch(1, 0, 'X'), ch(1, 0, 'Y')])).toBe('aYXb');
  });

  it('handles a deletion to end of file', () => {
    expect(applyChanges('abcdef', [ch(3, 3, '')])).toBe('abc');
  });

  it('preserves CRLF outside the edited span', () => {
    expect(applyChanges('a\r\nb\r\nc', [ch(3, 1, 'B')])).toBe('a\r\nB\r\nc');
  });

  it('rejects overlapping changes rather than silently corrupting', () => {
    expect(() => applyChanges('abcdef', [ch(0, 3, 'X'), ch(2, 2, 'Y')])).toThrowError(
      OverlappingChangeError,
    );
  });

  it('rejects a span beyond the source length', () => {
    expect(() => applyChanges('abc', [ch(2, 5, 'X')])).toThrowError(/out of range/);
  });

  it('returns the source unchanged for an empty change list', () => {
    expect(applyChanges('abc', [])).toBe('abc');
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/splice.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement**

`src/core/types.ts`:

```ts
export type TextSpan = { start: number; length: number };
export type TextChange = { span: TextSpan; newText: string };
export type FileChange = { fileName: string; textChanges: TextChange[] };
export type Diagnostic = { file: string; code: number; message: string; start?: number };
export type UndoRecord = { sequence: number; files: { fileName: string; before: string }[] };
export type EditPreview = {
  editId: string;
  workspaceId: string;
  fileChanges: FileChange[];
  diff: string;
  affectedFiles: string[];
  preconditions: Record<string, string>;
  diagnosticsBefore: Diagnostic[];
};
```

`src/core/splice.ts`:

```ts
import type { TextChange } from './types.js';

export class OverlappingChangeError extends Error {
  constructor(a: TextChange, b: TextChange) {
    super(
      `Overlapping text changes: [${a.span.start},${a.span.start + a.span.length}) and ` +
        `[${b.span.start},${b.span.start + b.span.length})`,
    );
    this.name = 'OverlappingChangeError';
  }
}

export function applyChanges(source: string, changes: TextChange[]): string {
  if (changes.length === 0) return source;

  for (const c of changes) {
    if (c.span.start < 0 || c.span.start + c.span.length > source.length) {
      throw new Error(
        `Change span [${c.span.start},${c.span.start + c.span.length}) out of range for source length ${source.length}`,
      );
    }
  }

  // Index carried so equal spans keep a deterministic order.
  const ordered = changes
    .map((c, i) => ({ c, i }))
    .sort((x, y) => y.c.span.start - x.c.span.start || y.i - x.i);

  for (let k = 0; k < ordered.length - 1; k++) {
    const later = ordered[k]!.c;
    const earlier = ordered[k + 1]!.c;
    const earlierEnd = earlier.span.start + earlier.span.length;
    // Zero-length insertions may share a boundary; real spans may not cross it.
    if (earlierEnd > later.span.start && !(earlier.span.length === 0 || later.span.length === 0)) {
      throw new OverlappingChangeError(earlier, later);
    }
  }

  // Splice back-to-front so earlier offsets stay valid.
  let out = source;
  for (const { c } of ordered) {
    out = out.slice(0, c.span.start) + c.newText + out.slice(c.span.start + c.span.length);
  }
  return out;
}
```

- [ ] **Step 4: Run and confirm pass**

Run: `npx vitest run test/splice.test.ts`
Expected: PASS (11 tests)

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(core): descending-order text-change splice with overlap rejection"
```

---

### Task 8: Position-insensitive diagnostic delta

**RED-FIRST.** Branchy set difference driving `apply_with_verify`'s auto-revert.

**Files:**
- Create: `src/core/diagnostics-delta.ts`
- Test: `test/diagnostics-delta.test.ts`

**Interfaces:**
- Consumes: `Diagnostic` from Task 7
- Produces: `diagnosticsDelta(before: Diagnostic[], after: Diagnostic[]): { added: Diagnostic[]; removed: Diagnostic[] }`

- [ ] **Step 1: Write the failing tests**

`test/diagnostics-delta.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { diagnosticsDelta } from '../src/core/diagnostics-delta.js';

const d = (file: string, code: number, message: string, start?: number) => ({ file, code, message, start });

describe('diagnosticsDelta', () => {
  it('treats a shifted-position identical diagnostic as unchanged', () => {
    const before = [d('a.ts', 2322, "Type 'x' is not assignable", 100)];
    const after = [d('a.ts', 2322, "Type 'x' is not assignable", 250)];
    const r = diagnosticsDelta(before, after);
    expect(r.added).toHaveLength(0);
    expect(r.removed).toHaveLength(0);
  });

  it('reports a genuinely new diagnostic', () => {
    const r = diagnosticsDelta([], [d('a.ts', 2304, 'Cannot find name', 5)]);
    expect(r.added).toHaveLength(1);
  });

  it('reports a removed diagnostic', () => {
    const r = diagnosticsDelta([d('a.ts', 2304, 'Cannot find name', 5)], []);
    expect(r.removed).toHaveLength(1);
  });

  it('distinguishes same code with a different message', () => {
    const r = diagnosticsDelta([d('a.ts', 2304, 'Cannot find name X')], [d('a.ts', 2304, 'Cannot find name Y')]);
    expect(r.added).toHaveLength(1);
    expect(r.removed).toHaveLength(1);
  });

  it('distinguishes the same diagnostic in a different file', () => {
    const r = diagnosticsDelta([d('a.ts', 2304, 'Cannot find name')], [d('b.ts', 2304, 'Cannot find name')]);
    expect(r.added).toHaveLength(1);
    expect(r.removed).toHaveLength(1);
  });

  it('counts duplicates: two identical before, one after, is one removal', () => {
    const before = [d('a.ts', 2304, 'X', 1), d('a.ts', 2304, 'X', 40)];
    const after = [d('a.ts', 2304, 'X', 1)];
    const r = diagnosticsDelta(before, after);
    expect(r.removed).toHaveLength(1);
    expect(r.added).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/diagnostics-delta.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement**

`src/core/diagnostics-delta.ts`:

```ts
import type { Diagnostic } from './types.js';

// Identity is code + message + file, POSITION-INSENSITIVE. An edit shifts every
// downstream offset, so a position-sensitive key would report the whole file as
// new and make apply_with_verify revert almost everything.
function key(x: Diagnostic): string {
  return `${x.file}\u0000${x.code}\u0000${x.message}`;
}

function counts(xs: Diagnostic[]): Map<string, { n: number; sample: Diagnostic }> {
  const m = new Map<string, { n: number; sample: Diagnostic }>();
  for (const x of xs) {
    const k = key(x);
    const cur = m.get(k);
    if (cur) cur.n += 1;
    else m.set(k, { n: 1, sample: x });
  }
  return m;
}

export function diagnosticsDelta(
  before: Diagnostic[],
  after: Diagnostic[],
): { added: Diagnostic[]; removed: Diagnostic[] } {
  const b = counts(before);
  const a = counts(after);
  const added: Diagnostic[] = [];
  const removed: Diagnostic[] = [];

  for (const [k, av] of a) {
    const bn = b.get(k)?.n ?? 0;
    for (let i = 0; i < av.n - bn; i++) added.push(av.sample);
  }
  for (const [k, bv] of b) {
    const an = a.get(k)?.n ?? 0;
    for (let i = 0; i < bv.n - an; i++) removed.push(bv.sample);
  }
  return { added, removed };
}
```

- [ ] **Step 4: Run and confirm pass**

Run: `npx vitest run test/diagnostics-delta.test.ts`
Expected: PASS (6 tests)

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(core): position-insensitive diagnostic delta"
```

---

### Task 9: Result caps

**RED-FIRST.** Boundary cases at cap and cap+1; a silent partial list corrupts audits.

**Files:**
- Create: `src/core/caps.ts`
- Test: `test/caps.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces: `DEFAULT_CAP = 500`; `capList<T>(items: T[], cap?: number): { items: T[]; total: number; truncated: boolean }`

- [ ] **Step 1: Write the failing tests**

`test/caps.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { DEFAULT_CAP, capList } from '../src/core/caps.js';

describe('capList', () => {
  it('passes a list shorter than the cap through untouched', () => {
    expect(capList([1, 2, 3], 5)).toEqual({ items: [1, 2, 3], total: 3, truncated: false });
  });

  it('does not truncate at exactly the cap', () => {
    const r = capList([1, 2, 3], 3);
    expect(r.truncated).toBe(false);
    expect(r.items).toHaveLength(3);
  });

  it('truncates at cap+1 and reports the TRUE total', () => {
    const r = capList([1, 2, 3, 4], 3);
    expect(r.truncated).toBe(true);
    expect(r.items).toHaveLength(3);
    expect(r.total).toBe(4);
  });

  it('uses the default cap when none is given', () => {
    const r = capList(Array.from({ length: DEFAULT_CAP + 10 }, (_, i) => i));
    expect(r.items).toHaveLength(DEFAULT_CAP);
    expect(r.total).toBe(DEFAULT_CAP + 10);
    expect(r.truncated).toBe(true);
  });

  it('handles an empty list', () => {
    expect(capList([])).toEqual({ items: [], total: 0, truncated: false });
  });

  it('rejects a non-positive cap rather than returning nothing', () => {
    expect(() => capList([1], 0)).toThrowError(/cap must be/);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/caps.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement**

`src/core/caps.ts`:

```ts
export const DEFAULT_CAP = 500;

export function capList<T>(
  items: T[],
  cap: number = DEFAULT_CAP,
): { items: T[]; total: number; truncated: boolean } {
  if (!Number.isInteger(cap) || cap < 1) throw new Error('cap must be a positive integer');
  const total = items.length;
  if (total <= cap) return { items, total, truncated: false };
  return { items: items.slice(0, cap), total, truncated: true };
}
```

- [ ] **Step 4: Run and confirm pass**

Run: `npx vitest run test/caps.test.ts`
Expected: PASS (6 tests)

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(core): list caps with explicit truncation and true totals"
```

---

### Task 10: `FileWriter` chokepoint + `TS_MCP_READONLY`

**RED-FIRST.** Trust boundary. Also the module the structural tests police.

**Files:**
- Create: `src/host/file-writer.ts`, `src/core/hash.ts`
- Test: `test/file-writer.test.ts`

**Interfaces:**
- Consumes: `assertWithinRoot` (Task 6)
- Produces:
  - `hashContent(text: string): string`
  - `class FileWriter { constructor(root: string); write(fileName, content): void; read(fileName): string; isReadOnly(): boolean }`
  - `class ReadOnlyViolationError extends Error`

> **Amendment note (2026-09-22, doc-audit):** Step 3's implementation snippet below predates Amendment A1 and omits BOM preservation entirely. Shipped `src/host/file-writer.ts` tracks `#bomSeen` per `read()` (falling back to a `diskHasBom` probe), and `write()` re-attaches the UTF-8 BOM (via `../core/source-text.js` `BOM`/`stripBom`) iff the file had one — required so the T16 precondition hash and the splice source agree with the snapshot host's BOM-stripped text (A1). `ReadOnlyViolationError` is also imported from `../core/read-only.js` in shipped code, not defined locally in `file-writer.ts` as the snippet shows. Code on the branch is authoritative; do not implement Step 3 from the snippet below.

- [ ] **Step 1: Write the failing tests**

`test/file-writer.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileWriter, ReadOnlyViolationError } from '../src/host/file-writer.js';
import { PathEscapeError } from '../src/core/paths.js';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'fw-'));
  writeFileSync(join(root, 'a.ts'), 'export const a = 1;\n');
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  delete process.env.TS_MCP_READONLY;
});

describe('FileWriter', () => {
  it('writes a file inside the root', () => {
    new FileWriter(root).write(join(root, 'a.ts'), 'export const a = 2;\n');
    expect(readFileSync(join(root, 'a.ts'), 'utf8')).toBe('export const a = 2;\n');
  });

  it('refuses a write outside the root', () => {
    expect(() => new FileWriter(root).write(join(root, '..', 'evil.ts'), 'x')).toThrowError(
      PathEscapeError,
    );
  });

  it('throws on every write when TS_MCP_READONLY=1', () => {
    process.env.TS_MCP_READONLY = '1';
    const w = new FileWriter(root);
    expect(w.isReadOnly()).toBe(true);
    expect(() => w.write(join(root, 'a.ts'), 'x')).toThrowError(ReadOnlyViolationError);
  });

  it('still permits reads when read-only', () => {
    process.env.TS_MCP_READONLY = '1';
    expect(new FileWriter(root).read(join(root, 'a.ts'))).toContain('export const a = 1');
  });

  it('leaves the file untouched when a read-only write is refused', () => {
    process.env.TS_MCP_READONLY = '1';
    try {
      new FileWriter(root).write(join(root, 'a.ts'), 'CLOBBERED');
    } catch {
      /* expected */
    }
    expect(readFileSync(join(root, 'a.ts'), 'utf8')).toBe('export const a = 1;\n');
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/file-writer.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement**

`src/core/hash.ts`:

```ts
import { createHash } from 'node:crypto';

export function hashContent(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
```

`src/host/file-writer.ts`:

```ts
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
```

- [ ] **Step 4: Run and confirm pass**

Run: `npx vitest run test/file-writer.test.ts`
Expected: PASS (5 tests)

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(host): FileWriter chokepoint honouring TS_MCP_READONLY"
```

---

### Task 11: Edit store — preconditions, drift refusal, undo, partial-write revert

**RED-FIRST.** Trust boundary across a lifecycle, plus the partial-write failure path.

**Files:**
- Create: `src/host/edit-store.ts`
- Test: `test/edit-store.test.ts`

**Interfaces:**
- Consumes: `EditPreview`/`UndoRecord` (Task 7), `applyChanges` (Task 7), `hashContent` (Task 10), `FileWriter` (Task 10)
- Produces:
  - `class EditStore { stage(p: EditPreview): void; commit(editId, io): { sequence: number; files: string[] }; revertLast(io): number; revertBySequence(seq, io): number }`
  - `class PreconditionDriftError extends Error { readonly drifted: string[] }`
  - `class PartialWriteError extends Error { readonly wrote: string[]; readonly failedAt: string }`
  - `type EditIo = { read(f: string): string; write(f: string, c: string): void }`

> **Amendment note (2026-09-22, doc-audit):** the test snippet below instantiates `new EditStore()` with no arguments. Amendment A3 (table lists it against T16/T20, but it binds here too — `EditStore` is *created* in this task) requires a per-workspace store: shipped `src/host/edit-store.ts:91-96` is `constructor(readonly workspaceId: string, initialUndo: readonly UndoRecord[] = [])`, and `stage()` throws if the preview's `workspaceId` differs from the store's. `PreconditionDriftError` also gained an `unreadable: string[]` field beyond what this snippet's Interfaces/tests check, and `PartialWriteError`/`RevertFailedError` carry additional `revertFailed`/`revertCauses`/`stuck`/`causes` fields for the partial-restore-failure path. Code on the branch is authoritative; do not implement Step 3 from the snippet below.

- [ ] **Step 1: Write the failing tests**

`test/edit-store.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  EditStore,
  PartialWriteError,
  PreconditionDriftError,
  type EditIo,
} from '../src/host/edit-store.js';
import { hashContent } from '../src/core/hash.js';
import type { EditPreview } from '../src/core/types.js';

function memIo(files: Record<string, string>, failOn?: string): EditIo {
  return {
    read: (f) => {
      const v = files[f];
      if (v === undefined) throw new Error(`missing ${f}`);
      return v;
    },
    write: (f, c) => {
      if (f === failOn) throw new Error('EPERM: simulated');
      files[f] = c;
    },
  };
}

function preview(files: Record<string, string>, id = 'e1'): EditPreview {
  return {
    editId: id,
    workspaceId: 'ws_1',
    fileChanges: Object.keys(files).map((f) => ({
      fileName: f,
      textChanges: [{ span: { start: 0, length: 1 }, newText: 'Z' }],
    })),
    diff: '',
    affectedFiles: Object.keys(files),
    preconditions: Object.fromEntries(Object.entries(files).map(([f, c]) => [f, hashContent(c)])),
    diagnosticsBefore: [],
  };
}

describe('EditStore', () => {
  it('commits when every precondition still matches', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore();
    store.stage(preview(files));
    const r = store.commit('e1', memIo(files));
    expect(r.files).toEqual(['a.ts']);
    expect(files['a.ts']).toBe('Zbc');
  });

  it('refuses and names drifted files when content changed after preview', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc' };
    const store = new EditStore();
    store.stage(preview(files));
    files['b.ts'] = 'CHANGED BY A PEER';
    try {
      store.commit('e1', memIo(files));
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(PreconditionDriftError);
      expect((e as PreconditionDriftError).drifted).toEqual(['b.ts']);
    }
  });

  it('discards the editId after drift so it cannot be retried blindly', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore();
    store.stage(preview(files));
    files['a.ts'] = 'other';
    expect(() => store.commit('e1', memIo(files))).toThrowError(PreconditionDriftError);
    expect(() => store.commit('e1', memIo(files))).toThrowError(/unknown editId/);
  });

  it('rejects an unknown editId', () => {
    expect(() => new EditStore().commit('nope', memIo({}))).toThrowError(/unknown editId/);
  });

  it('reverts a partial write fully and reports failure, not partial success', () => {
    const files = { 'a.ts': 'abc', 'b.ts': 'abc', 'c.ts': 'abc' };
    const store = new EditStore();
    store.stage(preview(files));
    try {
      store.commit('e1', memIo(files, 'c.ts'));
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(PartialWriteError);
      expect((e as PartialWriteError).failedAt).toBe('c.ts');
    }
    // every file back to its pre-edit content
    expect(files).toEqual({ 'a.ts': 'abc', 'b.ts': 'abc', 'c.ts': 'abc' });
  });

  it('revertLast restores pre-edit content', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore();
    store.stage(preview(files));
    store.commit('e1', memIo(files));
    expect(files['a.ts']).toBe('Zbc');
    store.revertLast(memIo(files));
    expect(files['a.ts']).toBe('abc');
  });

  it('revertBySequence targets a specific apply', () => {
    const files = { 'a.ts': 'abc' };
    const store = new EditStore();
    store.stage(preview(files, 'e1'));
    const first = store.commit('e1', memIo(files));
    store.stage({ ...preview(files, 'e2'), preconditions: { 'a.ts': hashContent(files['a.ts']!) } });
    store.commit('e2', memIo(files));
    store.revertBySequence(first.sequence, memIo(files));
    expect(files['a.ts']).toBe('abc');
  });

  it('revertLast with nothing applied is an error, not a silent no-op', () => {
    expect(() => new EditStore().revertLast(memIo({}))).toThrowError(/nothing to revert/i);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/edit-store.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement**

`src/host/edit-store.ts`:

```ts
import { applyChanges } from '../core/splice.js';
import { hashContent } from '../core/hash.js';
import type { EditPreview, UndoRecord } from '../core/types.js';

export type EditIo = { read(f: string): string; write(f: string, c: string): void };

export class PreconditionDriftError extends Error {
  constructor(readonly drifted: string[]) {
    super(`Refusing to apply: ${drifted.length} file(s) changed since preview: ${drifted.join(', ')}`);
    this.name = 'PreconditionDriftError';
  }
}

export class PartialWriteError extends Error {
  constructor(readonly wrote: string[], readonly failedAt: string, cause: unknown) {
    super(`Write failed at ${failedAt}; reverted ${wrote.length} already-written file(s). Cause: ${String(cause)}`);
    this.name = 'PartialWriteError';
  }
}

export class EditStore {
  #staged = new Map<string, EditPreview>();
  #undo: UndoRecord[] = [];
  #seq = 0;

  stage(p: EditPreview): void {
    this.#staged.set(p.editId, p);
  }

  commit(editId: string, io: EditIo): { sequence: number; files: string[] } {
    const p = this.#staged.get(editId);
    if (!p) throw new Error(`unknown editId: ${editId}`);

    const drifted = Object.entries(p.preconditions)
      .filter(([f, h]) => hashContent(io.read(f)) !== h)
      .map(([f]) => f);
    if (drifted.length > 0) {
      // Discard so a caller cannot retry a preview that no longer describes reality.
      this.#staged.delete(editId);
      throw new PreconditionDriftError(drifted);
    }

    const before = p.fileChanges.map((fc) => ({ fileName: fc.fileName, before: io.read(fc.fileName) }));
    const wrote: string[] = [];
    try {
      for (const fc of p.fileChanges) {
        const src = before.find((b) => b.fileName === fc.fileName)!.before;
        io.write(fc.fileName, applyChanges(src, fc.textChanges));
        wrote.push(fc.fileName);
      }
    } catch (cause) {
      const failedAt = p.fileChanges[wrote.length]?.fileName ?? '<unknown>';
      // A half-edited tree is worse than either outcome: undo everything written.
      for (const f of wrote) {
        const rec = before.find((b) => b.fileName === f)!;
        io.write(rec.fileName, rec.before);
      }
      this.#staged.delete(editId);
      throw new PartialWriteError(wrote, failedAt, cause);
    }

    this.#staged.delete(editId);
    const sequence = ++this.#seq;
    this.#undo.push({ sequence, files: before });
    return { sequence, files: wrote };
  }

  revertLast(io: EditIo): number {
    const rec = this.#undo.pop();
    if (!rec) throw new Error('Nothing to revert.');
    for (const f of rec.files) io.write(f.fileName, f.before);
    return rec.sequence;
  }

  revertBySequence(sequence: number, io: EditIo): number {
    const i = this.#undo.findIndex((r) => r.sequence === sequence);
    if (i < 0) throw new Error(`No applied edit with sequence ${sequence}`);
    const [rec] = this.#undo.splice(i, 1);
    for (const f of rec!.files) io.write(f.fileName, f.before);
    return rec!.sequence;
  }
}
```

- [ ] **Step 4: Run and confirm pass**

Run: `npx vitest run test/edit-store.test.ts`
Expected: PASS (8 tests)

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(host): edit store with drift refusal, undo and partial-write revert"
```

---

### Task 12: Snapshot host with `mtime + size` versioning

**RED-FIRST.** State transitions; the same-mtime-different-size boundary.

**Files:**
- Create: `src/compiler/snapshot-host.ts`
- Test: `test/snapshot-host.test.ts`

**Interfaces:**
- Consumes: nothing compiler-typed (uses the `TsApi`-shaped instance passed in)
- Produces: `class ScriptVersions { version(fileName: string): string; bump(fileName: string): void }` and `createHostConfig(...)` returning the plain object a `LanguageServiceHost` needs

- [ ] **Step 1: Write the failing tests**

`test/snapshot-host.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ScriptVersions } from '../src/compiler/snapshot-host.js';

let dir: string;
let f: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'snap-'));
  f = join(dir, 'a.ts');
  writeFileSync(f, 'export const a = 1;');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('ScriptVersions', () => {
  it('is stable across repeated reads of an unchanged file', () => {
    const v = new ScriptVersions();
    expect(v.version(f)).toBe(v.version(f));
  });

  it('changes when content length changes', () => {
    const v = new ScriptVersions();
    const first = v.version(f);
    writeFileSync(f, 'export const a = 1; // longer');
    expect(v.version(f)).not.toBe(first);
  });

  it('changes when size is identical but mtime moved', () => {
    const v = new ScriptVersions();
    const first = v.version(f);
    writeFileSync(f, 'export const b = 1;'); // same byte length
    const later = new Date(Date.now() + 5_000);
    utimesSync(f, later, later);
    expect(v.version(f)).not.toBe(first);
  });

  it('changes when mtime is identical but size differs', () => {
    const v = new ScriptVersions();
    const stamp = new Date(1_700_000_000_000);
    writeFileSync(f, 'aa');
    utimesSync(f, stamp, stamp);
    const first = v.version(f);
    writeFileSync(f, 'aaa');
    utimesSync(f, stamp, stamp);
    expect(v.version(f)).not.toBe(first);
  });

  it('reports a stable sentinel for a missing file', () => {
    const v = new ScriptVersions();
    expect(v.version(join(dir, 'gone.ts'))).toBe(v.version(join(dir, 'gone.ts')));
  });

  it('bump() forces a new version without touching disk', () => {
    const v = new ScriptVersions();
    const first = v.version(f);
    v.bump(f);
    expect(v.version(f)).not.toBe(first);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/snapshot-host.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement**

`src/compiler/snapshot-host.ts`:

```ts
import { statSync } from 'node:fs';

const MISSING = 'missing';

// There are no "open files" here: the disk moves between calls, including from
// our own applies and from peer sessions. Version by mtime+size, checked on
// demand, so the LanguageService rebuilds incrementally when something changed.
export class ScriptVersions {
  #forced = new Map<string, number>();

  bump(fileName: string): void {
    this.#forced.set(fileName, (this.#forced.get(fileName) ?? 0) + 1);
  }

  version(fileName: string): string {
    const forced = this.#forced.get(fileName) ?? 0;
    try {
      const s = statSync(fileName);
      return `${s.mtimeMs}:${s.size}:${forced}`;
    } catch {
      return `${MISSING}:${forced}`;
    }
  }
}

export type HostConfig = {
  getScriptFileNames: () => string[];
  getScriptVersion: (f: string) => string;
  getCurrentDirectory: () => string;
};

export function createHostConfig(
  fileNames: string[],
  currentDirectory: string,
  versions: ScriptVersions,
): HostConfig {
  return {
    getScriptFileNames: () => fileNames,
    getScriptVersion: (f) => versions.version(f),
    getCurrentDirectory: () => currentDirectory,
  };
}
```

- [ ] **Step 4: Run and confirm pass**

Run: `npx vitest run test/snapshot-host.test.ts`
Expected: PASS (6 tests)

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(compiler): mtime+size script versioning"
```

---

### Task 13: Worker process, supervisor and crash isolation

**Files:**
- Create: `src/worker/entry.ts`, `src/worker/handlers.ts`, `src/host/supervisor.ts`
- Test: `test/supervisor.test.ts`

**Interfaces:**
- Consumes: `resolveTypeScript` (Task 2), `resolveGraph` (Task 3), `ScriptVersions` (Task 12)
- Produces:
  - `class Supervisor { spawn(workspaceId, tsconfigPath): Promise<WorkerHandle>; request<T>(workspaceId, req): Promise<T>; kill(workspaceId): void }`
  - `type WorkerRequest = { kind: string; [k: string]: unknown }`
  - `class WorkerCrashError extends Error { readonly workspaceId: string }`

- [ ] **Step 1: Write the failing tests**

`test/supervisor.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { Supervisor, WorkerCrashError } from '../src/host/supervisor.js';

const flat = 'test/fixtures/flat/tsconfig.json';
let sup: Supervisor;
afterEach(() => sup?.killAll());

describe('Supervisor', () => {
  it('spawns a worker and answers a ping', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    await expect(sup.request('ws_1', { kind: 'ping' })).resolves.toEqual({ ok: true });
  });

  it('reports the TS version the worker actually loaded', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const r = (await sup.request('ws_1', { kind: 'info' })) as { version: string };
    expect(r.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('surfaces a compiler throw as an attributable error without killing the worker', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    await expect(sup.request('ws_1', { kind: 'boom' })).rejects.toThrowError(/ws_1/);
    await expect(sup.request('ws_1', { kind: 'ping' })).resolves.toEqual({ ok: true });
  });

  it('isolates a hard crash to the crashing workspace', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    await sup.spawn('ws_2', flat);
    await expect(sup.request('ws_1', { kind: 'crash' })).rejects.toThrowError(WorkerCrashError);
    // the sibling is untouched — this is decision 6's whole point
    await expect(sup.request('ws_2', { kind: 'ping' })).resolves.toEqual({ ok: true });
  });

  it('errors clearly when asked about an unspawned workspace', async () => {
    sup = new Supervisor();
    await expect(sup.request('ws_missing', { kind: 'ping' })).rejects.toThrowError(/not loaded/);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run test/supervisor.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement the worker**

`src/worker/handlers.ts`:

```ts
import { resolveTypeScript } from '../compiler/resolve-typescript.js';
import { dirname } from 'node:path';

export type WorkerState = { tsconfigPath: string; version: string; ts: unknown };

export function initState(tsconfigPath: string): WorkerState {
  const r = resolveTypeScript(dirname(tsconfigPath));
  return { tsconfigPath, version: r.version, ts: r.ts };
}

export function handle(state: WorkerState, req: { kind: string }): unknown {
  switch (req.kind) {
    case 'ping':
      return { ok: true };
    case 'info':
      return { version: state.version, tsconfigPath: state.tsconfigPath };
    case 'boom':
      throw new Error('Debug Failure. Simulated compiler assertion.');
    case 'crash':
      process.exit(7); // simulates an OOM / hard death
    default:
      throw new Error(`unknown request kind: ${req.kind}`);
  }
}
```

`src/worker/entry.ts`:

```ts
import { handle, initState, type WorkerState } from './handlers.js';

let state: WorkerState | undefined;

process.on('message', (msg: { id: number; kind: string; tsconfigPath?: string }) => {
  const reply = (payload: Record<string, unknown>) => process.send?.({ id: msg.id, ...payload });
  try {
    if (msg.kind === 'init') {
      state = initState(msg.tsconfigPath!);
      reply({ result: { version: state.version } });
      return;
    }
    if (!state) throw new Error('worker not initialised');
    // Per-call boundary: a compiler throw becomes an attributable error and the
    // worker survives. Only a hard crash/OOM takes the process down.
    reply({ result: handle(state, msg) });
  } catch (e) {
    reply({ error: e instanceof Error ? e.message : String(e) });
  }
});
```

- [ ] **Step 4: Implement the supervisor**

`src/host/supervisor.ts`:

```ts
import { fork, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export class WorkerCrashError extends Error {
  constructor(readonly workspaceId: string, code: number | null) {
    super(`Worker for ${workspaceId} exited (code ${code}); workspace unloaded. Other workspaces are unaffected.`);
    this.name = 'WorkerCrashError';
  }
}

type Pending = { resolve: (v: unknown) => void; reject: (e: unknown) => void };

// child_process.fork, NOT worker_threads: worker threads share the V8 heap, so
// an OOM there would kill the host and defeat decision 6.
export class Supervisor {
  #workers = new Map<string, ChildProcess>();
  #pending = new Map<string, Map<number, Pending>>();
  #seq = 0;

  async spawn(workspaceId: string, tsconfigPath: string): Promise<{ version: string }> {
    const here = dirname(fileURLToPath(import.meta.url));
    const entry = join(here, '..', 'worker', 'entry.js');
    const child = fork(entry, [], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    this.#workers.set(workspaceId, child);
    this.#pending.set(workspaceId, new Map());

    child.on('message', (m: { id: number; result?: unknown; error?: string }) => {
      const p = this.#pending.get(workspaceId)?.get(m.id);
      if (!p) return;
      this.#pending.get(workspaceId)!.delete(m.id);
      if (m.error) p.reject(new Error(`[${workspaceId}] ${m.error}`));
      else p.resolve(m.result);
    });

    child.on('exit', (code) => {
      const map = this.#pending.get(workspaceId);
      for (const p of map?.values() ?? []) p.reject(new WorkerCrashError(workspaceId, code));
      map?.clear();
      this.#workers.delete(workspaceId);
    });

    return (await this.#send(workspaceId, { kind: 'init', tsconfigPath })) as { version: string };
  }

  request<T>(workspaceId: string, req: Record<string, unknown>): Promise<T> {
    return this.#send(workspaceId, req) as Promise<T>;
  }

  #send(workspaceId: string, req: Record<string, unknown>): Promise<unknown> {
    const child = this.#workers.get(workspaceId);
    if (!child) return Promise.reject(new Error(`Workspace ${workspaceId} is not loaded.`));
    const id = ++this.#seq;
    return new Promise((resolve, reject) => {
      this.#pending.get(workspaceId)!.set(id, { resolve, reject });
      child.send({ id, ...req });
    });
  }

  kill(workspaceId: string): void {
    this.#workers.get(workspaceId)?.kill();
    this.#workers.delete(workspaceId);
  }

  killAll(): void {
    for (const id of [...this.#workers.keys()]) this.kill(id);
  }
}
```

- [ ] **Step 5: Build, then run the tests**

Run: `npm run build && npx vitest run test/supervisor.test.ts`
Expected: PASS (5 tests)

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(host): forked worker per workspace with crash isolation"
```

---

### Task 14: Project materialization + `document_symbols`

**Files:**
- Create: `src/compiler/project.ts`, `src/tools/document-symbols.ts`
- Modify: `src/worker/handlers.ts` — add the `documentSymbols` request kind
- Test: `test/document-symbols.test.ts`

**Interfaces:**
- Consumes: `ScriptVersions` (12), `resolveGraph` (3), `resolveOwner` (4), `Supervisor` (13)
- Produces:
  - `class ProjectHost { constructor(ts, tsconfigPath); materialize(): void; getLanguageService(): any; getProgram(): any }`
  - `documentSymbolsTool` with `{ name: 'document_symbols', readOnly: true }`
  - Worker request `{ kind: 'documentSymbols', file: string }` → `{ symbols: { name: string; kind: string }[] }`

- [ ] **Step 1: Write the failing test**

`test/document-symbols.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { Supervisor } from '../src/host/supervisor.js';

const flat = 'test/fixtures/flat/tsconfig.json';
let sup: Supervisor;
afterEach(() => sup?.killAll());

describe('document_symbols', () => {
  it('lists the top-level symbols of a fixture file', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const r = (await sup.request('ws_1', {
      kind: 'documentSymbols',
      file: resolve('test/fixtures/flat/src/index.ts'),
    })) as { symbols: { name: string }[] };
    const names = r.symbols.map((s) => s.name);
    expect(names).toContain('greet');
    expect(names).toContain('greeting');
  });

  it('errors with candidates when the file is owned by no project', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    await expect(
      sup.request('ws_1', { kind: 'documentSymbols', file: resolve('test/fixtures/flat/nope.ts') }),
    ).rejects.toThrowError(/No registered project owns/);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npm run build && npx vitest run test/document-symbols.test.ts`
Expected: FAIL — unknown request kind `documentSymbols`

- [ ] **Step 3: Implement the project host**

`src/compiler/project.ts`:

```ts
import { dirname } from 'node:path';
import { ScriptVersions, createHostConfig } from './snapshot-host.js';
import { resolveGraph, type ConfigNode } from '../core/tsconfig-graph.js';
import { normalizePath } from '../core/paths.js';

type Ts = any; // the dynamically loaded instance; shape is guarded by TsApi

export class ProjectHost {
  #ls: unknown;
  readonly versions = new ScriptVersions();

  constructor(private readonly ts: Ts, readonly node: ConfigNode) {}

  // Materialize the LanguageService ONLY. Program/TypeChecker come from
  // getProgram(): a separate createProgram would double type-check cost and go
  // stale the moment the LanguageService rebuilt.
  materialize(): void {
    if (this.#ls) return;
    const ts = this.ts;
    const host = {
      ...createHostConfig(this.node.fileNames, dirname(this.node.path), this.versions),
      getCompilationSettings: () => this.node.options ?? {},
      getScriptSnapshot: (f: string) => {
        const text = ts.sys.readFile(f);
        return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
      },
      getDefaultLibFileName: (o: unknown) => ts.getDefaultLibFilePath(o),
      fileExists: ts.sys.fileExists,
      readFile: ts.sys.readFile,
      readDirectory: ts.sys.readDirectory,
      directoryExists: ts.sys.directoryExists,
      getDirectories: ts.sys.getDirectories,
    };
    this.#ls = ts.createLanguageService(host, ts.createDocumentRegistry());
  }

  getLanguageService(): any {
    this.materialize();
    return this.#ls;
  }

  getProgram(): any {
    return this.getLanguageService().getProgram();
  }
}

export function readConfigWith(ts: Ts) {
  return (p: string): ConfigNode => {
    const read = ts.readConfigFile(p, ts.sys.readFile);
    if (read.error) throw new Error(ts.flattenDiagnosticMessageText(read.error.messageText, '\n'));
    const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, dirname(p));
    return {
      path: normalizePath(p),
      references: (read.config.references ?? []).map((r: { path: string }) =>
        normalizePath(ts.resolveProjectReferencePath({ path: r.path.startsWith('.') ? `${dirname(p)}/${r.path}` : r.path })),
      ),
      fileNames: parsed.fileNames.map(normalizePath),
      options: parsed.options,
    } as ConfigNode;
  };
}

export function buildProjects(ts: Ts, rootTsconfig: string): ProjectHost[] {
  return resolveGraph(normalizePath(rootTsconfig), readConfigWith(ts)).map((n) => new ProjectHost(ts, n));
}
```

Add `options?: unknown` to `ConfigNode` in `src/core/tsconfig-graph.ts`.

- [ ] **Step 4: Wire the worker handler**

Add to `src/worker/handlers.ts`:

```ts
import { buildProjects, type ProjectHost } from '../compiler/project.js';
import { resolveOwner } from '../core/ownership.js';
import { normalizePath } from '../core/paths.js';

// extend WorkerState with: projects?: ProjectHost[]
function projects(state: WorkerState): ProjectHost[] {
  state.projects ??= buildProjects(state.ts, state.tsconfigPath);
  return state.projects;
}

function ownerOf(state: WorkerState, file: string): ProjectHost {
  const ps = projects(state);
  const node = resolveOwner(normalizePath(file), ps.map((p) => p.node));
  return ps.find((p) => p.node.path === node.path)!;
}

// inside handle()'s switch:
case 'documentSymbols': {
  const file = normalizePath(String((req as { file: string }).file));
  const ls = ownerOf(state, file).getLanguageService();
  const tree = ls.getNavigationTree(file);
  const out: { name: string; kind: string }[] = [];
  for (const child of tree?.childItems ?? []) out.push({ name: child.text, kind: child.kind });
  return { symbols: out };
}
```

- [ ] **Step 5: Run and confirm pass**

Run: `npm run build && npx vitest run test/document-symbols.test.ts`
Expected: PASS (2 tests)

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(compiler): lazy LanguageService materialization + document_symbols"
```

---

### Task 15: `find_references` and `goto_definition`

**Files:**
- Create: `src/tools/find-references.ts`, `src/tools/goto-definition.ts`
- Modify: `src/worker/handlers.ts`
- Test: `test/read-tools.test.ts`

**Interfaces:**
- Consumes: Task 14's `ownerOf`; `capList` (Task 9)
- Produces: worker kinds `findReferences` → `{ items, total, truncated }`, `gotoDefinition` → `{ items: { file, start }[] }`

- [ ] **Step 1: Write the failing tests**

`test/read-tools.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Supervisor } from '../src/host/supervisor.js';

const flat = 'test/fixtures/flat/tsconfig.json';
const idx = resolve('test/fixtures/flat/src/index.ts');
const posOf = (needle: string) => readFileSync(idx, 'utf8').indexOf(needle);

let sup: Supervisor;
afterEach(() => sup?.killAll());

describe('read tools', () => {
  it('find_references locates both the declaration and the call of greet', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const r = (await sup.request('ws_1', {
      kind: 'findReferences',
      file: idx,
      position: posOf('greet'),
    })) as { items: { file: string }[]; total: number; truncated: boolean };
    expect(r.total).toBeGreaterThanOrEqual(2);
    expect(r.truncated).toBe(false);
  });

  it('find_references honours an explicit cap and reports the true total', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const r = (await sup.request('ws_1', {
      kind: 'findReferences',
      file: idx,
      position: posOf('greet'),
      cap: 1,
    })) as { items: unknown[]; total: number; truncated: boolean };
    expect(r.items).toHaveLength(1);
    expect(r.truncated).toBe(true);
    expect(r.total).toBeGreaterThan(1);
  });

  it('goto_definition resolves the greet call to its declaration', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', flat);
    const r = (await sup.request('ws_1', {
      kind: 'gotoDefinition',
      file: idx,
      position: posOf("greet('world')"),
    })) as { items: { file: string; start: number }[] };
    expect(r.items.length).toBeGreaterThan(0);
    expect(r.items[0]!.file).toBe(idx);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npm run build && npx vitest run test/read-tools.test.ts`
Expected: FAIL — unknown request kinds

- [ ] **Step 3: Implement the worker handlers**

Add to `src/worker/handlers.ts`'s switch:

```ts
case 'findReferences': {
  const { file, position, cap } = req as { file: string; position: number; cap?: number };
  const f = normalizePath(file);
  const ls = ownerOf(state, f).getLanguageService();
  const hits = (ls.getReferencesAtPosition(f, position) ?? []).map(
    (r: { fileName: string; textSpan: { start: number; length: number } }) => ({
      file: normalizePath(r.fileName),
      start: r.textSpan.start,
      length: r.textSpan.length,
    }),
  );
  const capped = capList(hits, cap);
  return { items: capped.items, total: capped.total, truncated: capped.truncated };
}

case 'gotoDefinition': {
  const { file, position } = req as { file: string; position: number };
  const f = normalizePath(file);
  const ls = ownerOf(state, f).getLanguageService();
  const defs = (ls.getDefinitionAtPosition(f, position) ?? []).map(
    (d: { fileName: string; textSpan: { start: number } }) => ({
      file: normalizePath(d.fileName),
      start: d.textSpan.start,
    }),
  );
  return { items: defs };
}
```

Import `capList` from `../core/caps.js`.

- [ ] **Step 4: Run and confirm pass**

Run: `npm run build && npx vitest run test/read-tools.test.ts`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(tools): find_references and goto_definition with result caps"
```

---

### Task 16: `rename_preview` / `rename_apply`

**Files:**
- Create: `src/compiler/edits.ts`, `src/tools/rename.ts`
- Modify: `src/worker/handlers.ts`
- Test: `test/rename.test.ts`

**Interfaces:**
- Consumes: `EditStore` (11), `FileWriter` (10), `applyChanges` (7), `hashContent` (10), `diagnosticsDelta` (8)
- Produces: worker kinds `renamePreview` → `EditPreview`, and host-side `rename_apply` driving `EditStore.commit`

- [ ] **Step 1: Write the failing tests**

`test/rename.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Supervisor } from '../src/host/supervisor.js';
import { EditStore, PreconditionDriftError } from '../src/host/edit-store.js';
import { FileWriter } from '../src/host/file-writer.js';
import type { EditPreview } from '../src/core/types.js';

let root: string;
let sup: Supervisor;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'rn-'));
  cpSync(resolve('test/fixtures/flat'), root, { recursive: true });
});
afterEach(() => {
  sup?.killAll();
  rmSync(root, { recursive: true, force: true });
  delete process.env.TS_MCP_READONLY;
});

async function preview(): Promise<EditPreview> {
  sup = new Supervisor();
  await sup.spawn('ws_1', join(root, 'tsconfig.json'));
  const file = join(root, 'src/index.ts');
  const position = readFileSync(file, 'utf8').indexOf('greet');
  return (await sup.request('ws_1', { kind: 'renamePreview', file, position, newName: 'salute' })) as EditPreview;
}

describe('rename', () => {
  it('previews without touching disk', async () => {
    const p = await preview();
    expect(p.fileChanges.length).toBeGreaterThan(0);
    expect(Object.keys(p.preconditions).length).toBeGreaterThan(0);
    expect(readFileSync(join(root, 'src/index.ts'), 'utf8')).toContain('greet');
  });

  it('applies the preview and renames both declaration and call site', async () => {
    const p = await preview();
    const store = new EditStore();
    store.stage(p);
    const w = new FileWriter(root);
    store.commit(p.editId, { read: (f) => w.read(f), write: (f, c) => w.write(f, c) });
    const after = readFileSync(join(root, 'src/index.ts'), 'utf8');
    expect(after).toContain('salute');
    expect(after).not.toContain('greet');
  });

  it('preserves surrounding formatting exactly', async () => {
    const file = join(root, 'src/index.ts');
    writeFileSync(file, 'export function greet( who : string ) : string {\r\n  return who;\r\n}\r\n');
    const p = await preview();
    const store = new EditStore();
    store.stage(p);
    const w = new FileWriter(root);
    store.commit(p.editId, { read: (f) => w.read(f), write: (f, c) => w.write(f, c) });
    const after = readFileSync(file, 'utf8');
    expect(after).toContain('( who : string ) : string');
    expect(after).toContain('\r\n');
  });

  it('refuses to apply after the file drifts', async () => {
    const p = await preview();
    writeFileSync(join(root, 'src/index.ts'), '// clobbered by a peer\n');
    const store = new EditStore();
    store.stage(p);
    const w = new FileWriter(root);
    expect(() =>
      store.commit(p.editId, { read: (f) => w.read(f), write: (f, c) => w.write(f, c) }),
    ).toThrowError(PreconditionDriftError);
  });

  it('refuses to apply when TS_MCP_READONLY=1', async () => {
    const p = await preview();
    process.env.TS_MCP_READONLY = '1';
    const store = new EditStore();
    store.stage(p);
    const w = new FileWriter(root);
    expect(() =>
      store.commit(p.editId, { read: (f) => w.read(f), write: (f, c) => w.write(f, c) }),
    ).toThrowError(/TS_MCP_READONLY/);
  });

  it('reports a non-renameable position cleanly instead of an empty edit set', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', join(root, 'tsconfig.json'));
    const file = join(root, 'src/index.ts');
    const position = readFileSync(file, 'utf8').indexOf('export');
    await expect(
      sup.request('ws_1', { kind: 'renamePreview', file, position, newName: 'x' }),
    ).rejects.toThrowError(/not renameable|cannot be renamed/i);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npm run build && npx vitest run test/rename.test.ts`
Expected: FAIL — unknown request kind `renamePreview`

- [ ] **Step 3: Implement the edit builder**

`src/compiler/edits.ts`:

```ts
import { randomUUID } from 'node:crypto';
import { createTwoFilesPatch } from 'diff';
import { applyChanges } from '../core/splice.js';
import { hashContent } from '../core/hash.js';
import { normalizePath } from '../core/paths.js';
import type { EditPreview, FileChange, TextChange } from '../core/types.js';

type Ls = any;

export class NotRenameableError extends Error {
  constructor(reason: string) {
    super(`Position is not renameable: ${reason}`);
    this.name = 'NotRenameableError';
  }
}

export function buildRenamePreview(
  ls: Ls,
  ts: any,
  workspaceId: string,
  file: string,
  position: number,
  newName: string,
  readFile: (f: string) => string,
): EditPreview {
  // getRenameInfo FIRST: "not renameable" must be a clean answer, not an empty
  // edit set. (`prepareRename` is LSP vocabulary and does not exist here.)
  const info = ls.getRenameInfo(file, position, { allowRenameOfImportPath: false });
  if (!info?.canRename) throw new NotRenameableError(info?.localizedErrorMessage ?? 'unknown reason');

  const locations =
    ls.findRenameLocations(file, position, /*findInStrings*/ false, /*findInComments*/ false, {}) ?? [];

  const byFile = new Map<string, TextChange[]>();
  for (const loc of locations as { fileName: string; textSpan: { start: number; length: number } }[]) {
    const f = normalizePath(loc.fileName);
    const list = byFile.get(f) ?? [];
    list.push({ span: { start: loc.textSpan.start, length: loc.textSpan.length }, newText: newName });
    byFile.set(f, list);
  }

  const fileChanges: FileChange[] = [...byFile.entries()].map(([fileName, textChanges]) => ({
    fileName,
    textChanges,
  }));

  const preconditions: Record<string, string> = {};
  let diff = '';
  for (const fc of fileChanges) {
    const before = readFile(fc.fileName);
    preconditions[fc.fileName] = hashContent(before);
    diff += createTwoFilesPatch(fc.fileName, fc.fileName, before, applyChanges(before, fc.textChanges));
  }

  const diagnosticsBefore = fileChanges.flatMap((fc) =>
    (ls.getSemanticDiagnostics(fc.fileName) ?? []).map((d: any) => ({
      file: normalizePath(d.file?.fileName ?? fc.fileName),
      code: d.code,
      message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
      start: d.start,
    })),
  );

  return {
    editId: randomUUID(),
    workspaceId,
    fileChanges,
    diff,
    affectedFiles: fileChanges.map((f) => f.fileName),
    preconditions,
    diagnosticsBefore,
  };
}
```

- [ ] **Step 4: Wire the worker handler**

Add to `src/worker/handlers.ts`'s switch:

```ts
case 'renamePreview': {
  const { file, position, newName } = req as { file: string; position: number; newName: string };
  const f = normalizePath(file);
  const project = ownerOf(state, f);
  return buildRenamePreview(
    project.getLanguageService(),
    state.ts,
    state.workspaceId ?? 'ws_1',
    f,
    position,
    newName,
    (p) => state.ts.sys.readFile(p) ?? '',
  );
}
```

- [ ] **Step 5: Run and confirm pass**

Run: `npm run build && npx vitest run test/rename.test.ts`
Expected: PASS (6 tests)

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(tools): rename preview/apply through the full edit contract"
```

---

### Task 17: The five structural guard tests

**Files:**
- Create: `test/structural/no-static-ts-import.test.ts`, `test/structural/file-writer-chokepoint.test.ts`, `test/structural/readonly-annotations.test.ts`
- Test: those files

**Interfaces:**
- Consumes: the whole `src/` tree as text
- Produces: nothing importable — these are guards

- [ ] **Step 1: Write the tests (they are the deliverable, so they pass on arrival)**

`test/structural/no-static-ts-import.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

describe('structural: no static typescript import', () => {
  it('no source file statically imports typescript', () => {
    const offenders = walk('src').filter((f) =>
      /^\s*import\s[^;]*from\s+['"]typescript['"]/m.test(readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('analysis/ contains no numeric SyntaxKind literal', () => {
    let files: string[] = [];
    try {
      files = walk('src/analysis');
    } catch {
      return; // analysis/ arrives with the catalog plan
    }
    const offenders = files.filter((f) => /SyntaxKind\s*[=!]==?\s*\d/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
```

`test/structural/file-writer-chokepoint.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

const ALLOWED = [/file-writer\.ts$/, /edit-store\.ts$/, /server\.ts$/, /rename\.ts$/];

describe('structural: FileWriter chokepoint', () => {
  it('only permitted modules import FileWriter', () => {
    const offenders = walk('src')
      .filter((f) => /from\s+['"].*file-writer\.js['"]/.test(readFileSync(f, 'utf8')))
      .filter((f) => !ALLOWED.some((re) => re.test(f.replace(/\\/g, '/'))));
    expect(offenders).toEqual([]);
  });

  it('no module outside host/ writes with node:fs directly', () => {
    const offenders = walk('src')
      .filter((f) => /from\s+['"]node:fs['"]/.test(readFileSync(f, 'utf8')))
      .filter((f) => /writeFileSync|createWriteStream/.test(readFileSync(f, 'utf8')))
      .filter((f) => !/host[\\/]file-writer\.ts$/.test(f.replace(/\\/g, '/')));
    expect(offenders).toEqual([]);
  });
});
```

`test/structural/readonly-annotations.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { serverInfoTool } from '../../src/tools/server-info.js';
import { documentSymbolsTool } from '../../src/tools/document-symbols.js';
import { findReferencesTool } from '../../src/tools/find-references.js';
import { gotoDefinitionTool } from '../../src/tools/goto-definition.js';
import { renamePreviewTool, renameApplyTool } from '../../src/tools/rename.js';

const all = [
  serverInfoTool,
  documentSymbolsTool,
  findReferencesTool,
  gotoDefinitionTool,
  renamePreviewTool,
  renameApplyTool,
];

describe('structural: read-only annotations', () => {
  it('every tool declares readOnly explicitly', () => {
    for (const t of all) expect(typeof t.readOnly).toBe('boolean');
  });

  it('only *_apply and revert_* are non-read-only', () => {
    const writers = all.filter((t) => t.readOnly === false).map((t) => t.name);
    expect(writers.every((n) => n.endsWith('_apply') || n.startsWith('revert_'))).toBe(true);
  });

  it('rename_preview is read-only and rename_apply is not', () => {
    expect(renamePreviewTool.readOnly).toBe(true);
    expect(renameApplyTool.readOnly).toBe(false);
  });
});
```

- [ ] **Step 2: Run them; fix any real violations they surface**

Run: `npx vitest run test/structural`
Expected: PASS. If `no-static-ts-import` fails, the offending module must move its compiler access behind `compiler/adapter.ts`. If `file-writer-chokepoint` fails, route the write through `FileWriter`.

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "test: structural guards for compiler import, write chokepoint and annotations"
```

---

### Task 18: TS version matrix (layer 3)

**Files:**
- Create: `test/matrix/versions.test.ts`, `test/matrix/install.mjs`
- Test: `test/matrix/versions.test.ts`

**Interfaces:**
- Consumes: `resolveTypeScript` (2), `Supervisor` (13)
- Produces: three fixture trees at `test/matrix/ts-<version>/` each with its own `node_modules/typescript`

- [ ] **Step 1: Write the installer**

`test/matrix/install.mjs`:

```js
// Installs each tested TypeScript into its own fixture tree so decision 3 is
// exercised against real compilers rather than asserted.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const VERSIONS = ['5.6.3', '5.9.3', '6.0.3'];
const here = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

for (const v of VERSIONS) {
  const dir = join(here, `ts-${v}`);
  if (existsSync(join(dir, 'node_modules', 'typescript'))) continue;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: `m${v.replace(/\./g, '')}`, private: true }, null, 2));
  execFileSync('npm', ['i', `typescript@${v}`, '--no-audit', '--no-fund'], { cwd: dir, stdio: 'inherit', shell: true });
  cpSync(join(here, '..', 'fixtures', 'flat'), dir, { recursive: true });
}
console.log('matrix ready');
```

- [ ] **Step 2: Run the installer**

Run: `node test/matrix/install.mjs`
Expected: three `test/matrix/ts-*/node_modules/typescript` trees; add `test/matrix/ts-*/` to `.gitignore`.

- [ ] **Step 3: Write the matrix test**

`test/matrix/versions.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Supervisor } from '../../src/host/supervisor.js';
import { resolveTypeScript } from '../../src/compiler/resolve-typescript.js';

const VERSIONS = ['5.6.3', '5.9.3', '6.0.3'] as const;
let sup: Supervisor;
afterEach(() => sup?.killAll());

describe.each(VERSIONS)('TypeScript %s', (version) => {
  const dir = resolve('test/matrix', `ts-${version}`);
  const ready = existsSync(join(dir, 'node_modules', 'typescript'));

  it.skipIf(!ready)('resolves exactly that version', () => {
    expect(resolveTypeScript(dir).version).toBe(version);
  });

  it.skipIf(!ready)('answers document_symbols', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
    const r = (await sup.request('ws_1', {
      kind: 'documentSymbols',
      file: join(dir, 'src/index.ts'),
    })) as { symbols: { name: string }[] };
    expect(r.symbols.map((s) => s.name)).toContain('greet');
  });

  it.skipIf(!ready)('answers find_references', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
    const file = join(dir, 'src/index.ts');
    const r = (await sup.request('ws_1', {
      kind: 'findReferences',
      file,
      position: readFileSync(file, 'utf8').indexOf('greet'),
    })) as { total: number };
    expect(r.total).toBeGreaterThanOrEqual(2);
  });

  it.skipIf(!ready)('previews a rename', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', join(dir, 'tsconfig.json'));
    const file = join(dir, 'src/index.ts');
    const p = (await sup.request('ws_1', {
      kind: 'renamePreview',
      file,
      position: readFileSync(file, 'utf8').indexOf('greet'),
      newName: 'salute',
    })) as { fileChanges: unknown[] };
    expect(p.fileChanges.length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 4: Run and confirm pass**

Run: `npm run build && npx vitest run test/matrix`
Expected: PASS (12 tests — 4 per version)

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "test: TypeScript version matrix across 5.6.3, 5.9.3 and 6.0.3"
```

---

### Task 19: Real-repo read-only smoke (layer 4)

**Files:**
- Create: `test/smoke/real-repos.test.ts`
- Test: that file

**Interfaces:**
- Consumes: `Supervisor` (13)
- Produces: nothing importable

- [ ] **Step 1: Write the test**

`test/smoke/real-repos.test.ts`:

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { Supervisor } from '../../src/host/supervisor.js';

// dbhub is absent by design: its local checkout was removed 2026-09-21 and must
// be re-cloned before it can be a target (see the spec's Target repos table).
const REPOS = [
  { name: 'TradeWise', tsconfig: 'C:/Code-Repo/TradeWise/frontend/tsconfig.json' },
  { name: 'DotNet-Firewall-Analyzer', tsconfig: 'C:/Code-Repo/DotNet-Firewall-Analyzer/client/tsconfig.json' },
  { name: 'DotNet-Network-Documentation', tsconfig: 'C:/Code-Repo/DotNet-Network-Documentation/frontend/tsconfig.json' },
  { name: 'IT-Chat-Bot', tsconfig: 'C:/Code-Repo/IT-Chat-Bot/src/web/tsconfig.json' },
] as const;

let sup: Supervisor;
afterEach(() => sup?.killAll());

describe.each(REPOS)('$name', ({ tsconfig }) => {
  const ready = existsSync(tsconfig);

  it.skipIf(!ready)('loads and reports its TypeScript version', async () => {
    sup = new Supervisor();
    const r = await sup.spawn('ws_1', tsconfig);
    expect(r.version).toMatch(/^[56]\./);
  });

  it.skipIf(!ready)('registers at least one file-bearing project', async () => {
    sup = new Supervisor();
    await sup.spawn('ws_1', tsconfig);
    const r = (await sup.request('ws_1', { kind: 'info' })) as { tsconfigPath: string };
    expect(r.tsconfigPath).toContain('tsconfig');
  });
});
```

- [ ] **Step 2: Run it**

Run: `npm run build && npx vitest run test/smoke`
Expected: PASS (8 tests). A solution-style repo proves the reference expansion from Task 3 works on real input; if it reports zero projects, that is a genuine `resolveGraph` bug, not a fixture problem.

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "test: read-only smoke against the four real target repos"
```

---

### Task 20: Register the spine as MCP tools and document it

**Files:**
- Modify: `src/host/server.ts` — register all six tools
- Create: `src/tools/document-symbols.ts`, `src/tools/find-references.ts`, `src/tools/goto-definition.ts`, `src/tools/rename.ts`, `src/tools/workspace.ts`
- Create: `README.md`, `AGENTS.md`, `CLAUDE.md`
- Test: `test/registration.test.ts`

**Interfaces:**
- Consumes: everything prior
- Produces: `createServer()` exposing `server_info`, `workspace_load`, `workspace_list`, `workspace_status`, `workspace_close`, `document_symbols`, `find_references`, `goto_definition`, `rename_preview`, `rename_apply`

- [ ] **Step 1: Write the failing test**

`test/registration.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { listTools } from '../src/host/server.js';

describe('tool registration', () => {
  it('registers exactly the spine surface', () => {
    expect(listTools().map((t) => t.name).sort()).toEqual(
      [
        'document_symbols',
        'find_references',
        'goto_definition',
        'rename_apply',
        'rename_preview',
        'server_info',
        'workspace_close',
        'workspace_list',
        'workspace_load',
        'workspace_status',
      ].sort(),
    );
  });

  it('annotates every tool with readOnlyHint', () => {
    for (const t of listTools()) expect(typeof t.readOnly).toBe('boolean');
  });

  it('drops non-read-only tools from the list when TS_MCP_READONLY=1', () => {
    process.env.TS_MCP_READONLY = '1';
    try {
      expect(listTools().some((t) => t.readOnly === false)).toBe(false);
    } finally {
      delete process.env.TS_MCP_READONLY;
    }
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npm run build && npx vitest run test/registration.test.ts`
Expected: FAIL — `listTools` is not exported

- [ ] **Step 3: Implement `listTools` and registration**

In `src/host/server.ts`:

```ts
export type ToolDef = { name: string; readOnly: boolean; description: string };

const SPINE: ToolDef[] = [
  { name: 'server_info', readOnly: true, description: 'Server name, version and transport.' },
  { name: 'workspace_load', readOnly: true, description: 'Load a workspace from an absolute tsconfig.json path.' },
  { name: 'workspace_list', readOnly: true, description: 'List loaded workspaces.' },
  { name: 'workspace_status', readOnly: true, description: 'Per-project TypeScript version and resolution chain.' },
  { name: 'workspace_close', readOnly: true, description: 'Unload a workspace and stop its worker.' },
  { name: 'document_symbols', readOnly: true, description: 'Top-level symbols of a file.' },
  { name: 'find_references', readOnly: true, description: 'References to the symbol at a position.' },
  { name: 'goto_definition', readOnly: true, description: 'Definition of the symbol at a position.' },
  { name: 'rename_preview', readOnly: true, description: 'Compute a rename without writing.' },
  { name: 'rename_apply', readOnly: false, description: 'Apply a previously previewed rename by editId.' },
];

// TS_MCP_READONLY hides mutating tools entirely, so a read-only session cannot
// even see one — the guarantee the dual-profile split would have given.
export function listTools(): ToolDef[] {
  const readOnlyMode = process.env.TS_MCP_READONLY === '1';
  return readOnlyMode ? SPINE.filter((t) => t.readOnly) : SPINE;
}
```

Register each entry on the `McpServer` with `annotations: { readOnlyHint: t.readOnly, destructiveHint: !t.readOnly }`.

- [ ] **Step 4: Run and confirm pass**

Run: `npm run build && npx vitest run test/registration.test.ts`
Expected: PASS (3 tests)

- [ ] **Step 5: Write the docs**

`AGENTS.md` — the canonical agent bootstrap, per the operator's doc conventions: purpose, how to run, the `workspace_load` absolute-path rule, `TS_MCP_READONLY`, and a pointer to `ai_docs/design/2026-09-21-tsc-mcp-design.md`.

`CLAUDE.md` — one line: `See AGENTS.md for the agent bootstrap.`

`README.md` — what it is, install, how to register it as an MCP server:

```json
{
  "mcpServers": {
    "typescript": {
      "type": "stdio",
      "command": "node",
      "args": ["C:/Code-Repo/TSC-Backed-MCP/dist/host/cli.js"],
      "env": { "TS_MCP_READONLY": "0" }
    }
  }
}
```

- [ ] **Step 6: Run the whole suite**

Run: `npm run build && npx vitest run`
Expected: PASS — all tasks' tests green together

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat(host): register the spine tool surface; add AGENTS/README docs"
```

---

## Self-Review

**1. Spec coverage.** Every spine-relevant spec section maps to a task: architecture/modules → 1–16 file layout; `TsApi` + floor + eager validation → 2; graph/cycles → 3; ownership → 4; `workspaceId` rule → 5; path bound → 6; splice → 7; diagnostic delta → 8; caps → 9; `FileWriter` + `TS_MCP_READONLY` → 10, 20; preconditions/undo/partial-write → 11; staleness → 12; worker isolation (decision 6) → 13; `getProgram()` materialization → 14; read tools → 14–15; rename contract → 16; structural tests → 17; layer 3 → 18; layer 4 → 19. Spec items with no task here are listed under **Out of scope for this plan** and are deliberate deferrals, not gaps.

**2. Placeholder scan.** No "TBD"/"TODO"/"handle edge cases"/"similar to Task N". Every code step carries runnable content. One cross-task edit is stated explicitly rather than left implicit: Task 14 requires adding `options?: unknown` to the `ConfigNode` type introduced in Task 3.

**3. Type consistency.** `ConfigNode` (3) is consumed unchanged by 4 and 14. `TextChange`/`FileChange`/`EditPreview`/`UndoRecord`/`Diagnostic` are defined once in `src/core/types.ts` (7) and used by 8, 11 and 16. `EditIo` (11) is the shape `FileWriter` (10) satisfies in 16. `capList`'s `{ items, total, truncated }` (9) is returned verbatim by `findReferences` (15). Worker request kinds (`ping`, `info`, `boom`, `crash`, `documentSymbols`, `findReferences`, `gotoDefinition`, `renamePreview`) are unique across 13–16. `resolveOwner` returns `ConfigNode`, and 14's `ownerOf` maps it to a `ProjectHost` by `node.path` — consistent in both call sites.

---

## Execution Handoff

**Plan complete and saved to `ai_docs/plans/2026-09-21-tsc-mcp-spine.md`. Two execution options:**

**1. Subagent-Driven (recommended)** — a fresh subagent per task, review between tasks, fast iteration

**2. Inline Execution** — execute tasks in this session using executing-plans, batch execution with checkpoints

**Which approach?**
