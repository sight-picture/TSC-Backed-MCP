# missing-file-reported-as-noowner — Report a nonexistent file as FileNotFound, not NoOwner/unchecked

**row:** `missing-file-reported-as-noowner` · **pri:** `Medium` · **size:** `M`

## Anchors

- `src/worker/context.ts`
- `src/worker/handlers/diagnostics.ts`
- `src/core/request-errors.ts`
- `src/core/error-codes.ts`
- `test/request-errors.test.ts`

## Acceptance

- [ ] Any position/file tool given a path that does not exist returns a coded FileNotFound error naming the resolved path (and not NoOwner).
- [ ] `project_diagnostics {files:[<missing>]}` reports the missing file distinctly from a real unowned file (not only in `unchecked`).
- [ ] A directory path (`file:"src"`, `file:""`) is refused as not-a-file.

## Evidence

- `find_references {file:"src/nope.ts"}` → `NoOwnerError … No registered project owns …/src/nope.ts`; `file:""` → NoOwner on the root dir; `project_diagnostics {files:["src/nope.ts"]}` → success `{total:0, unchecked:["src/nope.ts"]}` (raw/battery.txt lines 57-58, 72, 86) — see `ai_docs/audits/20260924-0812/report.md`
