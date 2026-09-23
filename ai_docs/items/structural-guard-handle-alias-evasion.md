# structural-guard-handle-alias-evasion — Close the injected-handle guard alias and generic evasions

**row:** `structural-guard-handle-alias-evasion` · **pri:** `Low` · **size:** `S`

## Anchors

- `test/structural/scan.ts`
- `test/structural/guards.test.ts`

## Acceptance

- [ ] `usesInjectedWriteHandle` flags a write through an identifier annotated via a local alias (`type Sink = FileHandle; function f(s: Sink) { s.write(b); }`) and via a generic argument (`const m: Map<string, FileHandle>`), each with a matching negative case
- [ ] The structural suite still runs inside its ~3s budget with the added pass

## Evidence

- `test/structural/scan.ts:196` binds handles with `\b([\w$]+)\s*[?!]?\s*:\s*[^,;={}\n]*\b${HANDLE_TYPES}\b`, where `HANDLE_TYPES` (`:183`) is the literal `(?:FileHandle|WriteStream)`. The `,`-excluding character class stops the match before a generic argument, and a `type` alias introduces a name the literal alternation never sees — so neither an aliased nor a generic annotation reaches `handleBindings`. A residual evasion route in a guard whose whole purpose is closing evasion routes. — implementation-reviewer on PR #28, backlog-remediate run 20260923T032216Z
