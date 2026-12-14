# symbol-info-type-truncation — Stop symbol_info truncating long types

**row:** `symbol-info-type-truncation` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/worker/handlers/symbols.ts`
- `test/navigation-tools.test.ts`

## Acceptance

- [ ] A long return type (e.g. a Promise of a large object) is rendered without `...` up to a stated byte bound, and truncated with a marker beyond it.

## Evidence

- HEAD `src/worker/handlers/symbols.ts:67` `checker.signatureToString(s, undefined, undefined, kind)` and `:93` `checker.typeToString(type)` pass no `TypeFormatFlags.NoTruncation`; field test showed `tradewiseFetch` as `=> Promise<...>` (symbol-info-followups deepener).

## Notes

2026-12-14: NoTruncation renders recursive types as `any` (5.6.3, 5.9.3, 6.0.3) and replaces typeToString default flags. Working option: checker.writeType(type, undefined, undefined, undefined, 8000) and writeSignature(sig, undefined, undefined, kind, undefined, 8000), then cutUnits(s, 4000) plus a marker when longer. Both methods are INTERNAL compiler API (absent from typescript.d.ts). Verified on 5.9.3 and 6.0.3; 5.6.3 ignores the limit; 5.7 and 5.8 untested. Tests must be version-gated. Operator choice: accept that and file 5.6 as a remainder, or keep parked.
