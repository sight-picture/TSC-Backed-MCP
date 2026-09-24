# 07 — C6 Parity

| item | verdict |
|---|---|
| advertised tools that fail to respond | none; all 24 respond |
| `capabilities.tools.listChanged: true` | advertised by the SDK default; the list never changes at runtime (the read-only filter is applied at startup). Harmless. Info |
| design promise: server `instructions` name ast-grep as the structural route | **not implemented**, finding P1 |
| docstring over-promise: `symbol_search` "substring" | finding P4 |
| docstring over-promise: `includeDeclarations` | tracked `symbol-search-library-declarations` (confirmed: `Array`/`Promise`/`useState` → 0) |
| backend version gaps | TS 7 refused cleanly (`TsResolution`); TS 5.9.3 and 6.0.3 exercised; no silent-empty caused by the backend version |
| implementation capability without a tool | none new; the catalog roadmap is tracked in `plan-wider-tool-catalog` |
| deployed build vs HEAD | **`dist/` stale**; the registered server lags HEAD by the #57/#58 changes. Operator action: `npm run build` |
