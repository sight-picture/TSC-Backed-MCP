# workspace-close-annotation — Decide workspace_close's annotation

**row:** `workspace-close-annotation` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/tools/workspace.ts`
- `test/mcp-e2e.test.ts`

## Acceptance

- [ ] Annotation and description state the truth; read-only sessions can still close a workspace or the reason they cannot is documented

## Evidence

- mcp-e2e pins the current annotation. — inline-phase review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.
