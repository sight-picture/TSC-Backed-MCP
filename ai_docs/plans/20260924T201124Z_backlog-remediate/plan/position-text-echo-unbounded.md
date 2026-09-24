| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | At HEAD `243a118` `src/core/request-errors.ts:61-66` `SymbolNotOnLineError` interpolates the agent's `text` verbatim in all three message branches (reserved / occurrence / not-a-token), and `positionFields.text` has only `min(1)`. Field test: a 100000-char `text` produced a 100153-byte error. Tests: `test/request-errors.test.ts`. |
| Approach | Acceptance (verbatim): `SymbolNotOnLineError` (and any other error that echoes agent input) truncates the echoed `text` to a small bound (e.g. 80 chars + ellipsis) so an error is never larger than its candidate list; test: a 100 000-char `text` yields an error message under 1 KB. Implementation: add an `echo(s, max = 80)` helper in `request-errors.ts` and use it in every branch that interpolates agent input; grep the file for other interpolated agent strings (e.g. `JSON.stringify(raw)` of args) and apply it. Keep the `text` property itself intact (structured field) — only the message is bounded; if the property is serialized into the MCP error payload, bound it too. |
| Scope | Production 1 (`src/core/request-errors.ts`). Tests 1 (`test/request-errors.test.ts`). |
| Tool policy | edit-only |
| Estimated context cost | 12000 |
| Risks | Check how errors cross IPC (`src/core/error-codes.ts` payload) — if the full `text` property is serialized, the 100 KB echo survives through the property; bound it there as well. No shared files with other initiatives. |
| Validation | `npx vitest run test/request-errors.test.ts`; `npx tsc --noEmit -p tsconfig.json`; fast gates `npx vitest run test/structural test/registration.test.ts`; full `npm run typecheck && npm test` (ci_equivalent, at landing). |
| Performance review | N/A — correctness fix, no hot-path changes. |
| CHANGELOG category | Fixed |
| CHANGELOG entry (draft) | Errors that echo agent input (SymbolNotOnLine and others) now truncate it, so one bad `text` no longer produces a 100 KB error. |
| Backlog sync | Close rows: [position-text-echo-unbounded]. |
