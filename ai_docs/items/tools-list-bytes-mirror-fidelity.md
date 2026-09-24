# tools-list-bytes-mirror-fidelity — Measure tools/list as the SDK actually serializes it

**row:** `tools-list-bytes-mirror-fidelity` · **pri:** `Low` · **size:** `S`

## Anchors

- `test/structural/read-surface.test.ts`

## Acceptance

- [ ] `toolsListBytes()` measures the real wire payload (e.g. an in-memory SDK client `listTools()` against `createServer()`), not a hand-built mirror.
- [ ] `TOOLS_LIST_BYTES_CEILING` is re-baselined to the measured wire size with operator sign-off recorded in the test comment.

## Evidence

- HEAD `d072491` `test/structural/read-surface.test.ts:14-22`: the mirror calls `z.toJSONSchema(z.object(t.inputSchema))` with zod defaults (draft-2020-12, `io: output`, emitting `additionalProperties:false` per tool) and hard-codes a two-hint `annotations` object, while the SDK serializes draft-7 / `io: input` with no `additionalProperties` and adds `execution` per tool. So the guard does not measure the wire and could not detect a `.strict()` or annotation change. Found by the plan-deepener of `tool-input-unknown-keys` (backlog-remediate 20260924T150322Z).
