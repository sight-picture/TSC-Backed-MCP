| Field | Content |
|---|---|
| Route | direct |
| Diagnosis | `src/host/runtime.ts:46-77` `Runtime.load()`: the spawn/reload call (lines 58-68) is wrapped in a `try { ... } catch (e) { if (isNew) this.registry.remove(id); throw e; }` (lines 69-72) that unregisters a brand-new workspace on failure. The `projects` request (line 75, `this.supervisor.request<{projects}>(id, {kind:'projects'})`) runs AFTER that try/catch, unguarded — if the worker spawned successfully but its first project listing throws (e.g. a referenced child tsconfig is broken), the workspace stays registered in `this.registry` with a live worker still running in `this.supervisor`, and the caller only sees the thrown error. |
| Approach | Acceptance bullet from `ai_docs/items/load-cleanup-on-projects-failure.md`: a first `workspace_load` whose reference graph has a broken child config throws, leaves nothing registered and no worker running. Implementation: move the `projects` request (line 75) inside the existing try, or wrap it in its own try/catch with the same `isNew` cleanup — but additionally kill the worker: unlike the spawn/reload failure case (where a failed spawn leaves no worker to kill), a projects-request failure happens AFTER a successful spawn, so cleanup here must call `this.supervisor.kill(id)` (in addition to `this.registry.remove(id)`) when `isNew`. A re-load of an EXISTING workspace (`isNew === false`) whose projects request fails must NOT kill or remove it — mirror the existing asymmetry between new and existing workspaces that the current catch block already establishes. |
| Scope | Production (1): `src/host/runtime.ts`. Test (1): `test/runtime.test.ts` (extend with: a new workspace whose projects request throws leaves `registry.list()` empty and `supervisor.has(id)` false; a repeat `load()` on an already-registered workspace whose projects request throws does NOT remove or kill it). |
| Tool policy | edit-only |
| Estimated context cost | 25000 |
| Risks | None beyond the two branches above (new vs. existing workspace) — no production caller signature changes, no fanout (Rule 5b not triggered). |
| Validation | `npm run typecheck`; `npx vitest run test/runtime.test.ts`; full `npx vitest run` before landing. |
| Performance review | N/A — correctness fix, no hot-path changes. |
| CHANGELOG category | Fixed |
| CHANGELOG entry (draft) | Fixed: a `workspace_load` whose first project listing fails now unregisters the workspace and stops its worker instead of leaving an orphaned live worker behind. |
| Backlog sync | Close rows: [load-cleanup-on-projects-failure]. |
