# ADR 0005 — Maxima for `cap` and `diffLimit`

**Status** Accepted for the next minor release (operator-approved, including the `tools/list` byte increase).

## Context

`cap` had no upper bound on nine read tools and on `rename_preview`, `rename_preview.diffLimit` had none, and `get_syntax_tree` allowed 5000 nodes. One call could request an answer far larger than an agent can use. Measured: `symbol_search` `cap:1000` returned 44845 B; `get_syntax_tree` at 5000 nodes returned 326 KB.

## Decision

| Argument | Maximum | Reason |
|---|---|---|
| `cap` (hits) on the nine read tools | 500 | About 45 B per symbol hit, so about 23 KB at the maximum. Equals the earlier core default. |
| `rename_preview` `cap` (files) | 500 | Same bound as hit lists. |
| `get_syntax_tree` `cap` (nodes) | 1000 (was 5000) | About 65 B per node: about 65 KB instead of 326 KB. |
| `rename_preview` `diffLimit` (characters) | 100000 | Five times the default of 20000. |

The maxima are constants in `src/core/caps.ts` and are declared in each input schema. A larger value is refused with an input validation error; it is not clamped. The syntax-tree worker handler enforces the same node maximum. Worker hit handlers add no bound of their own: the tool schema is the agent-facing boundary.

These bounds limit counts, not total bytes. Each hit's echoed source line was already cut at 160 characters and is unchanged.

## Consequences

There is no paging, so results past a maximum are not returned by a larger request. The result totals still count what was left out. What a caller can do depends on the tool:

| Tool | Inputs that narrow the answer |
|---|---|
| `symbol_search` | a more specific `query`, `kinds` |
| `find_references` | `only` |
| `project_diagnostics` | `files`, `project`, `severity` |
| `get_syntax_tree` | `line`/`endLine`, `depth` |
| `document_symbols`, `find_implementations`, `goto_definition`, `goto_type_definition`, `type_hierarchy`, `callers_callees`, `rename_preview` | none: results past 500 are not retrievable |

`callers_callees` caps each side separately, so `direction` does not reach further into a side. A `rename_preview` diff past 100000 characters is not retrievable either. `rename_apply` still writes every file, whatever the preview listed.

## Migration

Callers that pass a value above a maximum must lower it, and narrow the query where the tool allows it. Values at or below the maxima behave as before.
