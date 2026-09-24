# tool-input-unknown-keys — Reject unknown tool arguments instead of stripping them

**row:** `tool-input-unknown-keys` · **pri:** `Medium` · **size:** `S`

## Anchors

- `src/host/server.ts`
- `test/mcp-e2e.test.ts`

## Acceptance

- [ ] A tools/call with an argument key the tool does not declare returns isError naming the unknown key(s) and the valid parameter names.
- [ ] The check costs no tools/list bytes (server-side, on the raw `arguments`), or the ceiling impact of `.strict()` (~+670 B) is taken to the operator first.
- [ ] An e2e test pins the refusal for one read tool and one writer.

## Evidence

- `find_references {file, line:3, text:"use", filter:"writes"}` and `{…, limit:1}` → success, unfiltered, uncapped (raw/battery.txt lines 49-50); inputSchema carries no additionalProperties (raw/inventory.json) — see `ai_docs/audits/20260924-0812/report.md`

## Context

server.ts:27 passes each descriptor's zod raw shape; the SDK wraps it in a default (strip) z.object and hands the handler already-stripped args, so the check must read request.params.arguments or use a strict object schema.
