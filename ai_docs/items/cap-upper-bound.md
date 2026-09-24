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
