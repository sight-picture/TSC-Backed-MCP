# ADR 0007 — A bound on `symbol_info` types and signatures

**Status** Accepted for the next minor release.

## Context

`symbol_info` rendered `type` with `typeToString` and each `signatures` entry with `signatureToString`. A long `type` was elided at the compiler's short default (`... 22 more ...`), so a large return type could not be read. Other strings had no bound: without `noErrorTruncation`, TS 5.6.3, 5.9.3 and 6.0.3 returned a signature with a long literal (10006 characters measured) or a long parameter list (9096) whole, and with it they returned long `type` strings whole.

## Decision

- `type` and each `signatures` entry are returned up to 4000 UTF-16 units. A longer string is cut, never inside a surrogate pair, and ends `… (truncated)` (the marker is outside the 4000).
- The cap applies on every supported TypeScript version.
- Rendering passes a length limit of 8000 to `checker.writeType` and `checker.writeSignature`, with flags left at the compiler's defaults. Both methods are internal compiler API, absent from `typescript.d.ts` (operator-approved).
- The public `NoTruncation` flag is not used: it prints recursive shapes as `any`.
- TS 5.6 ignores the length limit, so its member elision is unchanged (operator-approved). With `noErrorTruncation` it also still prints recursive shapes as `any`.

## Consequences

- Strings that were previously returned whole can now be shortened.
- The full text of a cut string is not retrievable through the tool: no argument raises the cap. `declaredAt` still points at the declaration.
- On TS 5.9 and 6.0, strings up to 4000 units that were elided before are now returned in full. TS 5.7 and 5.8 are untested.
- A compiler release can change or remove the internal methods. `test/matrix/symbol-info-types.test.ts` covers TS 5.6.3, 5.9.3 and 6.0.3.

## Migration

A client that parses `type` or `signatures` must treat a value ending `… (truncated)` as incomplete.
