# cap-upper-bound — Bound the `cap` argument

**row:** `cap-upper-bound` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/tools/schema.ts`

## Acceptance

- [ ] `capField` has a maximum (decided value, stated in the description budget or the schema), so no read tool can return an unbounded payload.
- [ ] A test pins that a cap above the maximum is rejected or clamped, per the decision.

## Evidence

- `src/tools/schema.ts:11` `capField` has no upper bound; only `get_syntax_tree` clamps (5000). An agent can request an arbitrarily large result. — S1 final whole-branch review (2026-09-23), minor 3.
Field test 2026-09-24: find_references cap:1000000 accepted; symbol_search {query:'Response', cap:1000} on TradeWise returned 44845 B in one answer.
MCP surface audit 2026-09-24: get_syntax_tree does bound cap (max 5000) but that max still yields a 326 KB response on a 1496-line file at depth 20; pick bounds by bytes, not node count. See ai_docs/audits/20260924-0812/02_mcp_tools.md.
## Deepener notes (plan 20260924T201124Z_backlog-remediate)

Full stanza fields moved here to keep the plan stanza under the 5120-byte bound. Authoritative for the executor alongside the stanza.

### Diagnosis

Confirmed. `src/tools/schema.ts:23` `capField = z.number().int().min(1).optional()` has no `.max`. zod `.int()` emits safe-integer bounds, and `toWireInputSchema` drops them (`schema.ts:38-49`), so nothing caps `cap` on the wire or at `tools/call` beyond 2^53. The handlers pass `req.cap` straight into `capList`/`capHits` (`src/core/caps.ts:20`, `src/core/results.ts:86-88`, `src/worker/handlers/symbols.ts:155`, `navigation.ts:46`, `diagnostics.ts:209`, `queries.ts:85,110`, `hierarchy.ts:118,164`), and none of them clamps. Field evidence: `find_references cap:1000000` was accepted, and `symbol_search cap:1000` returned 44845 B (about 45 B per hit). `get_syntax_tree` is bounded, but at 5000 nodes (`src/tools/get-syntax-tree.ts:18` `.max(5000)`, duplicated as `src/worker/handlers/structure.ts:19` `MAX_NODE_CAP = 5000`), and a max-cap answer measured 326 KB (about 65 B per node). Root cause: the maxima were never derived from response size. One was omitted, and the other was set by node count. `rename_preview`'s own `cap` (`src/tools/rename.ts:116`) is also unbounded.

### Risks

Fanout probe, shape A: Grep for `capField` found 9 consumer files (`src/tools/callers-callees.ts`, `document-symbols.ts`, `find-implementations.ts`, `find-references.ts`, `goto-definition.ts`, `goto-type-definition.ts`, `project-diagnostics.ts`, `symbol-search.ts`, `type-hierarchy.ts`) plus the definition. None needs an edit, because the bound flows through the shared zod fragment. Production ripple equals the 4 edited files, so fanoutEstimate is 4. Behavior change: agents passing `cap` above 500 (or `get_syntax_tree` above 1000) now get a validation error instead of a huge payload. `total`/`omitted` still report the true count, so no information is lost. `test/smoke/real-repos.test.ts:130,143` sends `cap: 1000` straight to the worker (`sup.request`, which bypasses zod). Those handlers do not clamp, so the smoke stays green. Verify it does not hit `syntaxTree`. The byte ceiling is tight (21548): measure after the edit and raise it by exactly the delta. Never round. Adjacent defects to flag, out of scope: the worker handlers trust `req.cap` with no own bound (defense in depth), and the node maximum is duplicated as a literal in `get-syntax-tree.ts:18` and `structure.ts:19` (two sources of truth; this change keeps them equal, and the test pins both). Conflict edges: `structure.ts` with `get-syntax-tree-followups` (order 11), and `rename.ts` with `writer-results-agent-shape` (order 22). Both are file overlaps only, with no compile dependency. No bundle peers. The one anchor (`src/tools/schema.ts`) is live, and the cited line moved from 11 to 23.
backlog-remediate 20260924T201124Z (deferred, operator decision): every Acceptance-compliant bound adds bytes to tools/list, and TOOLS_LIST_BYTES_CEILING (21548, the exact measured size) may only rise with operator sign-off (AGENTS.md, test/structural/read-surface.test.ts). The cold-deepened approach (schema maximum 500 for capField and rename_preview cap; get_syntax_tree 5000 -> 1000 nodes; ceiling +~140 B) is in plan 20260924T201124Z_backlog-remediate. Deepener follow-ons: each hit's echoed source-line text is unbounded; worker handlers trust req.cap with no own bound; the syntax-tree node maximum is duplicated in src/tools/get-syntax-tree.ts and src/worker/handlers/structure.ts.
