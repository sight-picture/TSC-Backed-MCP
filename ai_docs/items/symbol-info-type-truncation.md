# symbol-info-type-truncation — Stop symbol_info truncating long types

**row:** `symbol-info-type-truncation` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/worker/handlers/symbols.ts`
- `test/navigation-tools.test.ts`

## Acceptance

- [ ] A long return type (e.g. a Promise of a large object) is rendered without `...` up to a stated byte bound, and truncated with a marker beyond it.

## Evidence

- HEAD `src/worker/handlers/symbols.ts:67` `checker.signatureToString(s, undefined, undefined, kind)` and `:93` `checker.typeToString(type)` pass no `TypeFormatFlags.NoTruncation`; field test showed `tradewiseFetch` as `=> Promise<...>` (symbol-info-followups deepener).
