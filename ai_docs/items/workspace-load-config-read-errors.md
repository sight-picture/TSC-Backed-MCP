# workspace-load-config-read-errors — Distinguish config I/O failure from content refusal

**row:** `workspace-load-config-read-errors` · **pri:** `Low` · **size:** `S` · **verified:** `d7f2748afbdd53fbcd55c42186960c6016b5cbeb` · **deps:** `workspace-load-config-sniff`

## Anchors

- `src/host/runtime.ts`
- `test/runtime.test.ts`

## Acceptance

- [ ] A custom-named config read failure reports the read operation, bounded path and useful bounded OS reason/code while retaining WorkspaceLoadError; malformed JSON continues to receive the content-refusal diagnostic.

Supporting conditions: separate read and parse handling; reuse existing echo for caller-controlled paths and new OS detail. Introduce no error class/code/schema, parser or public interface. Refusal leaves the registry empty and starts no worker. Parameterize one narrow readFileSync fixture for EACCES plus every implemented fallback (Error without code or non-Error throw); delegate all other reads and restore spies before teardown. Keep existing malformed-content and custom-JSONC success coverage. No ACL or system changes.

## Evidence

- Decomposed from workspace-load-config-sniff after cold source diagnosis and independent plan review, 2026-12-10, base d7f2748afbdd53fbcd55c42186960c6016b5cbeb. Dependency on workspace-load-config-sniff sequences overlapping runtime.ts changes; plan implementation against its merged head.
- src/host/runtime.ts:61-66 includes readFileSync in the parse catch, converting an I/O exception into parsed=undefined and then a not-a-config response at :70. Named configs at :60 bypass host sniffing; their independent worker path is not changed.
- Impact/reach/origin: L2, pre-existing, P2, selected I5 work. Trigger -> harm: an unreadable custom-named config is misreported as invalid project content, hiding the actionable I/O reason. Call path: Runtime.load -> resolveConfigPath -> readFileSync -> broad catch -> content refusal. No dynamic regression run claimed.
- Original parent acceptance: an unreadable config file surfaces as an I/O error naming the path, not as is not a TypeScript/JavaScript project config (read outside the try; catch only the parse). Revised interpretation: retain WorkspaceLoadError and provide a distinct accurate I/O diagnostic through separate read/parse handling. The implementation prescription is superseded, not the diagnostic objective. server.ts:16-25 emits e.name on the wire, so preserving the class avoids unnecessary public identity change. No new API or code mapping is proposed.
