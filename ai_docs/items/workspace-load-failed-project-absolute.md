# workspace-load-failed-project-absolute — Return failed projects as workspace-relative paths

**row:** `workspace-load-failed-project-absolute` · **pri:** `Low` · **size:** `S` · **verified:** `02d18a332b7cfff9182c40050af42cfb96697571`

## Anchors

- `src/host/runtime.ts`

## Acceptance

- [ ] `workspace_load` and `workspace_status` return `failed[].project` relative, like the fan-out tools.

## Evidence

- Pre-existing, I5, P2. src/host/runtime.ts:178 and :207 pass it through absolute. Was an evidence claim in locate-relativizer-followups that PR #191 did not cover. Related, intended and not part of this row: a node_modules junction inside the root that points outside stays external per assertWithinRoot.
