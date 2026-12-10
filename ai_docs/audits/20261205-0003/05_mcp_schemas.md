# 05 — C4 Schemas

| check | result |
|---|---|
| valid JSON Schema | all 24 `inputSchema` compile under Ajv 2020, `type:object` (`ai_docs/audits/20261205-0003/raw/c7.json` `schemaCheck`) |
| `outputSchema` / `structuredContent` | none declared, none returned; every result is one JSON text block. The `tools/list` byte budget makes `outputSchema` a net loss (prior note unchanged) |
| required fields enforced | yes (`Input validation error … at <field>`) |
| unknown arguments | rejected with the valid key list (`src/host/server.ts:101`) |
| fixed-choice params carry `enum` | yes (`only`, `direction`, `severity`, `kinds`); bad value → named refusal |
| no-arg tools | `server_info`, `workspace_list` lack `additionalProperties:false` (BP-T-04; row `no-arg-tools-additional-properties`) |
| naming | consistent camelCase params, snake_case tools |
| `tools/list` size | 21556 B vs ceiling 23800 (prior breach 23938 B fixed; the guard still measures the shipped wire list) |
| annotations vs behavior | writers `readOnlyHint:false, destructiveHint:true`; every tool `openWorldHint:false` (prior `tool-annotation-hints-incomplete` fixed). **`workspace_close` is `readOnlyHint:true` yet stops the worker and discards staged editIds** (`src/tools/workspace.ts:35`, its own description says "Not a writer, but it discards staged previews"); `workspace_load` is also `readOnlyHint:true` while spawning a process (acceptable: it only reads the workspace). Row `workspace-close-readonly-hint` |
