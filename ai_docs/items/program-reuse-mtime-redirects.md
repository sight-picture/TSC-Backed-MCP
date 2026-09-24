# program-reuse-mtime-redirects — Version scripts by content so deduped packages reuse the program

**row:** `program-reuse-mtime-redirects` · **pri:** `High` · **size:** `S`

## Anchors

- `src/compiler/snapshot-host.ts`

## Acceptance

- [ ] `ScriptVersions.version()` returns a version that is equal for byte-identical files at different paths (e.g. a content hash cached by path + mtime + size, still combined with the forced `bump()` counter), so TypeScript's deduplicated package "redirect" source files no longer fail `isProgramUptoDate`.
- [ ] Regression test: a fixture with two identical copies of one package (same name+version, different mtimes) under nested `node_modules`; two consecutive `getProgram()` calls return the SAME program object.
- [ ] Same-tick blind spot unchanged: `bump()` still forces a new version after an apply.
- [ ] Re-measure on DotNet-Network-Documentation/frontend: `workspace_diagnostics` completes well inside the 60 s MCP default timeout (tsc baseline 5.3 s); a warm `symbol_info` is < 100 ms.

## Evidence

- Repo: DotNet-Network-Documentation/frontend (TS 6.0.3, tsconfig.app.json, 357 roots / 1392 program files). `workspace_diagnostics` = 134 s cold, 102 s WARM (client 60 s timeout hit first); `tsc --noEmit -p tsconfig.app.json` = 5.3 s. Warm `symbol_info` 746 ms vs 50 ms on the Firewall-Analyzer client.
- Root cause (measured with dist/compiler/project.js directly): `getProgram()` returns a NEW program on every call (`a === b` false). Two SourceFiles have `sf.version !== getScriptVersion()`: `node_modules/@radix-ui/react-focus-scope/node_modules/@radix-ui/react-primitive/dist/index.d.mts` and the `react-dialog` copy — TS dedupes identical packages into one redirect SourceFile, but the version is `mtimeMs:size:forced` and the copies' mtimes differ, so every LanguageService call re-runs createProgram (CPU profile: createProgram → tryReuseStructureFromOldProgram → readFileSync). 30 x getProgram(): ND 3411 ms vs TradeWise 493 ms / Firewall 418 ms.
- Fix validated in a scratch experiment: overriding `versions.version` with a sha1-of-content cached by mtime+size makes ND reuse the program (same object) and 30 syncs drop to 357 ms.
- Source: field test 2026-09-24 (scratch bench-why2.mjs / bench-fix.mjs).
