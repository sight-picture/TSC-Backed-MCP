# 07 — C6 Parity

| check | result |
|---|---|
| tools advertised but not responding | none: all 24 answer (`ai_docs/audits/20261205-0003/raw/battery.txt`) |
| `AGENTS.md` tool list vs live | 24/24 match by name; read-only profile hides exactly the 4 documented writers |
| docstring over-promise | `symbol_search` "substring" (open row `symbol-search-substring-claim`); no other found |
| backend features the server relies on but the backend lacks | TypeScript >= 7 has no JS API: refused up front with a named error (rows `ts7-*`, `publish-ts7-strategy`) — not silent |
| capability with no tool | structural search is documented out of scope; S2-S5 roadmap in `ai_docs/design/2026-09-23-s1-read-surface-design.md` (row `plan-wider-tool-catalog`) |
| declared capability vs behavior | `listChanged:true` is the SDK default; the set never changes at runtime, so it is inert (BP-T-12 pass) |
| protocol surface vs spec | server is legacy-handshake only; the 2026-07-28 revision is current and a stable SDK for it exists (BP-P-11, row `mcp-sdk-v2-modern-era`) |
| lifecycle parity | no cancellation and no stdin-EOF exit (BP-T-16, BP-X-03) |
