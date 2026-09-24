# symbol-info-followups — symbol-info-followups

**row:** `symbol-info-followups` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/worker/handlers/symbols.ts`

## Acceptance

- [ ] Overloaded function `type` does not repeat all signatures.
- [ ] Default-export names and constructor rendering are decided and tested; overload and generic tests exist.

## Evidence

- Code review of S1 Task 11: `type: checker.typeToString(type)` plus `signatures` duplicate for overloads. — cold code review of S1 Tasks 1-22 (2026-09-23).
Field test 2026-09-24 (TradeWise): symbol_info {file:'src/lib/api/client/core.ts', line:45, text:'function'} is NOT a NoSymbol error as the description says — it answers the function's info with name:'function'. Types are truncated by the compiler's default typeToString: tradewiseFetch shows '=> Promise<...>' (NoTruncation flag not set).
## Deepener notes (plan 20260924T201124Z_backlog-remediate)

Full stanza fields moved here to keep the plan stanza under the 5120-byte bound. Authoritative for the executor alongside the stanza.

### Diagnosis

All three row symptoms come from the `symbolInfo` handler, `src/worker/handlers/symbols.ts:35-80`. (1) Overloads: `type` is `checker.typeToString(type)` at `symbols.ts:74`. For a function with 2 or more call signatures the compiler prints the object form `{ (a: string): void; (a: number): void; }`, which repeats every entry of `signatures` (`symbols.ts:65,75`). (2) Constructors: `sig()` at `symbols.ts:63-64` calls `checker.signatureToString(s)` without the `kind` argument, so construct signatures print as bare call signatures (`(): Base`; pinned at `test/navigation-tools.test.ts:85` and `test/tool-contracts.ts:270`). The call and construct forms therefore look the same. (3) Default exports: `name` at `symbols.ts:72` is `asked?.name ?? sym?.name`. At the declared identifier of `export default function main` / `export default class W`, the checker's symbol is named `default`, so the agent gets `default` back instead of the identifier it asked about. No overload or generic test exists: the `symbolInfo` suites at `test/navigation-tools.test.ts:78-160` cover only a method, a class, a const, an interface and a type alias. Field-test item 1 (`text:'function'` answered as `name:'function'`) is already fixed. `ec7874b` (#74) made `resolveToken` refuse `RESERVED_WORDS` (`src/core/position.ts:62-68,194-197`), and `test/locate.test.ts:46-58` pins `symbolInfo` on `function` as `SymbolNotOnLine`. The TradeWise field test predates that build. One stale piece remains: the tool description at `src/tools/symbol-info.ts:9` still says 'A keyword or non-symbol is a NoSymbol error', but a reserved word is actually SymbolNotOnLine. Field-test item 2 (`typeToString` truncation, no `TypeFormatFlags.NoTruncation`) is not in the Acceptance bullets and is out of scope (see Risks).

### Risks

Rejected bundle peer `symbol-info-alias-kind` (Rule 1 split). Same function (`symbols.ts:35-80`), but its fix is the `kind` source at `symbols.ts:73` (quick-info `alias` at an import use site), which none of this row's edits touch. One change does not resolve both, and no single regression test exercises both (its test is an import-use-site contract row). It keeps its own initiative. The two share `src/worker/handlers/symbols.ts` and `test/tool-contracts.ts`, so the file-overlap conflict graph serializes them. No `dependsOn` is needed because neither needs the other to compile. Fanout probe (Grep `symbolInfoResult`/`RawSymbolInfo` across `src` and `test`): the only production consumers are `src/tools/shape.ts` and `src/tools/symbol-info.ts`, so fanoutEstimate 3, equal to productionFilesTouched. `signatureToString(signature, enclosingDeclaration?, flags?, kind?)` is confirmed in the TS API (`typescript.d.ts:6258`). Verify at runtime that `kind = SignatureKind.Construct` emits the `new ` prefix on every supported TS version (>=5.6 <7). If a version does not, prefix `new ` manually for construct signatures. Out of scope, recommend a new row: `typeToString` / `signatureToString` truncate long types (`Promise<...>`) because `TypeFormatFlags.NoTruncation` is not set (`symbols.ts:64,74`). Fixing it needs an output-size bound decision (unbounded types can be huge), so it is its own row. Behavior change: `signatures` for classes gains a `new ` prefix and overloaded functions lose `type`. The repo is private (Directive #4) and has no external contract.
