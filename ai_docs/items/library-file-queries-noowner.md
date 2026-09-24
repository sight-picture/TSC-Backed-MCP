# library-file-queries-noowner — Answer reads on library files a project's program contains

**row:** `library-file-queries-noowner` · **pri:** `Medium` · **size:** `M`

## Anchors

- `src/worker/context.ts`
- `src/core/ownership.ts`

## Acceptance

- [ ] A read-only position/file tool whose `file` is not a config root of any project, but IS in a healthy project's program (a node_modules declaration file, a default-lib declaration file, a file pulled in only by import), is answered by the first such project (graph order) instead of `NoOwner`, and flags the file as external when outside `rootDir`.
- [ ] Every hit the server returns from goto_definition / goto_type_definition / type_hierarchy supers / callers_callees callees re-addresses in symbol_info, find_references and document_symbols (chain test on a library definition, e.g. React `useState` or the DOM lib's `writeText`).
- [ ] Writers and `project_diagnostics` keep the owner-only rule (no renames or ownership of library files).
- [ ] The `file` field description ("owned by a loaded project") matches the new rule.

## Evidence

- TradeWise/frontend: `goto_definition {file:"src/lib/actions/runScoring.ts", line:3, text:"revalidatePath"}` → hit `node_modules/next/dist/server/web/spec-extension/revalidate.d.ts` line 32. Chaining it: `symbol_info`, `find_references` and `document_symbols` on that file all fail `NoOwnerError: No registered project owns .../revalidate.d.ts`.
- Same for callers_callees callees (`lib.dom.d.ts` `writeText`, `lib.es5.d.ts` `trim`) and type_hierarchy supers (`Error` in `lib.es5.d.ts`, React `Component` in `@types/react/index.d.ts`) — every library hit is a dead end for the next call, contradicting the result contract "each hit re-addresses as the next call's line+text".
- `ownerOf` (context.ts) → `resolveOwner` (ownership.ts) only consider config roots (`node.fileNames`); `projectsSeeing` already knows program membership.
- Source: field test 2026-09-24 (p2d.mjs, p6.mjs).
