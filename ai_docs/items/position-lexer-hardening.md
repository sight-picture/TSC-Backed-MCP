# position-lexer-hardening — position-lexer-hardening

**row:** `position-lexer-hardening` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/core/position.ts`
- `test/position.test.ts`

## Acceptance

- [ ] Each listed shape tokenizes correctly with a test.
- [ ] The DOCUMENTED LIMIT comment and AGENTS.md Known limits no longer claim regex literals are unsupported.

## Evidence

- Code review of S1 Task 4: the lexer is a hand-written scanner with no regex-vs-division disambiguation. — cold code review of S1 Tasks 1-22 (2026-09-23).
## Deepener notes (plan 20260924T201124Z_backlog-remediate)

Full stanza fields moved here to keep the plan stanza under the 5120-byte bound. Authoritative for the executor alongside the stanza.

### Diagnosis

All four shapes are confirmed in the hand-written scanner `codeIdentifiers` (`src/core/position.ts:79-164`, main loop `code()` at `:105-160`). (1) Regex: a `/` that is not `//` or `/*` (`:109-117`) falls through to `i++` (`:158`), so the body is lexed as code. Letters become tokens, and a quote, backtick or `//` inside the regex opens a string, template or line comment that swallows the following real code. The current test pins this as `DOCUMENTED LIMIT` (`test/position.test.ts:81-83`). (2) `\r\n` continuation: the string loop (`:120-123`) steps over `\` plus one char (the `\r`), then stops at `\n`. The string ends early, and the continued line's text is read as code. Templates (`:88-90`) are unaffected. (3) Shebang: the scan starts at `code(false)` (`:162`) with no `#!` handling. `#` followed by `!` fails the `#private` test at `:142`, so `/usr/bin/env node` produces tokens `usr`, `bin`, `env`, `node`. (4) NBSP/U+FEFF: `isIdStart`/`isIdPart` (`:51-52`) accept the whole `\u0080-\uffff` range, which includes the Unicode whitespace chars (U+00A0, U+FEFF, U+1680, U+2000-U+200A, U+2028/U+2029, U+202F, U+205F, U+3000). So `a\u00A0b` lexes as one token. `isIdentifierText` (`:231-233`) duplicates the same class. The documented limit also appears in the doc comment at `:76-77`, in `AGENTS.md:113` (Known limits) and in `ai_docs/architecture.md:63`.

### Risks

Rejected bundle peer `enclosing-symbol-followups`: its code path is `lineAnchor` in `src/core/enclosing.ts:51-58` and the whole-file `codeIdentifiers` call site in `src/worker/handlers/symbols.ts:101`, not the scanner body. Its fix (stepping over `using`/`await using`, bounding tokenization) neither shares this regression test nor resolves these symptoms, so Rule 1 fails and it keeps its own initiative. File overlap: `find-implementations-non-identifier-names` (order 9) lists `src/core/position.ts` as an anchor because of `isIdentifierText`, and this Approach (d) also edits `isIdentifierText`. That is a shared-file conflict-graph edge, not a compile-order dependency, so `dependsOn` stays `[]`. Whichever lands second must rebase onto the shared id-char class. The `codeIdentifiers` signature is unchanged, so no caller needs an edit. Behaviour change for callers: files with regex literals will now yield fewer (correct) tokens, and a `SymbolNotOnLine` candidate list on such a line changes. Check any fixture or matrix expectations that relied on regex letters being tokens. The heuristic residue (regex after `)` or `}`) must be documented, not silently kept. Fanout probe: not refactor-shaped (no signature, enum or contract change), so `fanoutEstimate` is null.
