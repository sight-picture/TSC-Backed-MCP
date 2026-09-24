# 05 — C4 Schemas

| check | result |
|---|---|
| valid JSON Schema | yes (SDK `z.toJSONSchema`, draft 2020-12) |
| required enforced | yes (`-32602` naming the field) |
| fixed-choice params carry `enum` | yes: `only`, `direction`, `severity` |
| naming | consistent camelCase; `cap` / `workspaceId` / `file` / `line` / `text` / `occurrence` shared via `tools/schema.ts` |
| `outputSchema` / `structuredContent` | none; JSON is carried in `content[0].text`. Info: adding output schemas would breach the `tools/list` budget (see below), so no row |
| **unknown arguments** | **silently stripped** (zod default `strip`; no `additionalProperties:false`). `filter:'writes'` / `limit:1` → unfiltered success. Medium, finding T2 |
| annotations | `readOnlyHint`/`destructiveHint` match behaviour (writers destructive; `workspace_load`/`close` read-only by the documented definition in `tools/types.ts`). `openWorldHint` unset → tracked `tool-annotation-hints-incomplete`; `idempotentHint` also unset (noted on that row) |
| `tools/list` budget | Wire size **23938 B > `TOOLS_LIST_BYTES_CEILING` 23800**. The structural test measures a proxy (`test/structural/read-surface.test.ts:14`) and still passes. The field test measured 23898 B; it has grown 40 B since. Noted on tracked `tools-list-schema-dedup` |

T2 fix constraint: `.strict()` emits `additionalProperties:false`, about 28 B × 24 tools ≈ +670 B on the wire. That deepens the ceiling breach, and raising the ceiling is an operator decision. The alternative is a server-side unknown-key check in the `createServer` wrapper, which costs nothing on the wire. The SDK passes only parsed (already stripped) args to the handler, so that check needs the raw `request.params.arguments`.
