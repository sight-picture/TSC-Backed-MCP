# tsc-backed-mcp

An MCP server that answers TypeScript questions — symbols, references, definitions — and performs safe refactors, using the TypeScript compiler **your project already has installed**. It never bundles its own compiler, so its answers match what `tsc` says in your repo, on the TypeScript version your repo actually uses.

This is the first cut: twenty-four tools — workspace loading, compiler-backed reads (navigation, hierarchy, diagnostics, syntax trees), and a preview → apply → undo rename that refuses to touch files that changed underneath it. The wider tool catalog builds on it.

## What it does

| Tool | What you get |
|---|---|
| `workspace_load` | Load a project from the absolute path of its root `tsconfig.json`. Solution-style roots (`files: []` plus `references`) expand into their referenced projects |
| `workspace_list`, `workspace_status`, `workspace_close` | See what is loaded, whether each worker is alive and how busy it is, which TypeScript each workspace resolved to, which projects failed to parse, and unload it |
| `document_symbols` | Top-level declarations of a file as `{name, kind, line, text}`; imports are left out and counted in `importsOmitted` |
| `find_references`, `find_implementations` | Compiler-accurate references (`only`: writes or type usages) and implementations (subclasses, overrides, implementers), searched across every project that sees the file, grouped by file |
| `goto_definition`, `goto_type_definition`, `symbol_info` | Where a symbol or its type is declared, and one-call "what is this" (kind, type, signatures, docs) |
| `type_hierarchy`, `callers_callees`, `enclosing_symbol` | Ancestors/descendants, callers/callees, and which declaration a line is in |
| `symbol_search` | Find declarations by name across all projects, compiler-ranked |
| `project_diagnostics`, `workspace_diagnostics`, `diagnostic_details` | Errors per file with counts, a one-screen workspace health summary, and the code fixes available for a diagnostic |
| `get_syntax_tree` | Compact, bounded syntax tree of a file or line region with canonical kind names |
| `rename_preview` | Compute a rename without writing anything. Returns an `editId` and a bounded summary: true totals, a capped list of affected files with their change counts, and a capped diff (with truncation flags). The complete edit stays staged in the server; `rename_apply` applies all of it whatever the summary was capped to. Only the 25 most recent previews per workspace are kept |
| `rename_apply` | Apply exactly what was previewed — or refuse cleanly if any guarded file has changed since. The result includes a `diagnosticsDelta`: compiler errors the rename added or removed, each file checked by the project that owns it |
| `apply_with_verify` | Apply a previewed rename by `editId`, then verify it: if it introduces a new compiler diagnostic, the edit is automatically reverted and reported as a no-op instead of left applied |
| `revert_last_apply`, `revert_apply_by_sequence` | Undo an apply, refusing if a file has changed since it |

Positions are given as `file` + `line` + `text` (the identifier on that line), not a character offset; every result hit carries the line and text needed to chain into the next call.

## Safety properties

- **Exactly what you previewed.** Applying never recomputes the edit. Each affected file is guarded by a hash taken at preview time; if any file differs at apply time, nothing is written and the drifted files are named.
- **No half-edited trees.** If a write fails partway, every file is restored and the call reports a failure, not a partial success.
- **Undo does not clobber.** A revert refuses if a file has changed since the apply it would undo.
- **Read-only mode.** With `TS_MCP_READONLY=1` the writing tools are not even listed, and any attempt to write is refused before a file is touched.
- **One worker per workspace.** Each workspace runs in its own process, so a compiler crash or out-of-memory in one project cannot take down the server or the other projects. A crashed workspace is reloaded by calling `workspace_load` again.
- **Its own compiler.** Supported TypeScript is `>=5.6.0 <7.0.0` (tested on 5.6.3, 5.9.3 and 6.0.3). TypeScript 7 is a different, native implementation with no JavaScript API and is refused with a clear message.

## Install and run

Developed and tested on Node 24; the compiled output targets ES2023.

```bash
npm install
npm run build
node dist/host/cli.js   # speaks MCP over stdio
```

Register it with an MCP client:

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

Then ask the client to call `workspace_load` with the absolute path of a `tsconfig.json`. The project you load must have `typescript` installed (`npm install` in that project).

## Limits of this first cut

- `goto_definition`, `goto_type_definition`, `symbol_info`, `enclosing_symbol`, `get_syntax_tree` and a rename's renameability check are answered by the single project that owns the file; usage-style tools (`find_references`, `find_implementations`, `callers_callees`, type subtypes) cross every project that sees it.
- The file list of a project is re-read from its tsconfig before each references or rename request, so files created after `workspace_load` are seen. A change to which projects a workspace references needs another `workspace_load` with the same path.
- `apply_with_verify` auto-reverts a rename that introduces a new diagnostic; plain `rename_apply` reports `diagnosticsDelta` without acting on it.
- Undo history persists across a server restart and is capped (50 records / 20 MB of before+after text, oldest evicted first).
- No file operations (move, create, delete) yet.

## Development

```bash
npm run typecheck   # source and tests
npx vitest run      # builds dist/, installs the TypeScript matrix on first run, runs everything
```

The suite includes a real end-to-end run of the built server over stdio, a version matrix against real compilers, and a read-only smoke test against local real-world repositories. See `AGENTS.md` for the architecture map and contributor rules, and `ai_docs/design/` for the design.
