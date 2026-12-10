# workspace-load-config-sniff — Distinguish non-file config candidates from missing paths

**row:** `workspace-load-config-sniff` · **pri:** `Low` · **size:** `S` · **deps:** `none`

## Anchors

- `src/host/runtime.ts`
- `test/runtime.test.ts`

## Acceptance

- [ ] Existing non-regular-file inputs and directory config candidates receive an accurate non-file diagnostic, not a missing-file diagnostic; absent candidates retain their missing-path diagnosis.

Supporting conditions: preserve WorkspaceLoadError identity, name the relevant path (using the existing echo bound when that row lands), leave the registry empty and never spawn a worker on refusal. Cover an ordinary nested tsconfig.json directory and the direct non-file stat branch; preserve successful config/directory loads. Use a narrowly scoped metadata mock for the direct branch, not devices, FIFOs or ACL changes.

## Evidence

- Cold source diagnosis and independent plan review, 2026-12-10, base d7f2748afbdd53fbcd55c42186960c6016b5cbeb: src/host/runtime.ts:54-56 conflates absent candidates and existing non-file candidates; :59 reports a direct non-file as No tsconfig file. Existing test/runtime.test.ts:77 covers absence only.
- Impact/reach/origin: L2, pre-existing, P2, selected I5 work. Trigger -> harm: a directory containing a tsconfig.json directory, or another existing non-file input, receives a false missing-file diagnosis. Call path: Runtime.load -> resolveConfigPath -> candidate/direct stat branches. No dynamic regression run claimed.
- Row decomposition: original three Acceptance bullets were distinct regression mechanisms despite size S. This row retains candidate classification. Read-error acceptance moved to workspace-load-config-read-errors, dependent on this row; serialize shared runtime.ts work.
- Original scanner acceptance: stripJsonc drops trailing commas inside its string-aware scanner instead of a whole-text regex. Revised disposition: retire this product-defect premise; do not add a scanner/parser/export or private-helper-only regression. Internal quoted strings can change at runtime.ts:98, but :63-74 uses only top-level recognized-key presence. The retained brace/bracket prevents this rewrite from creating any recognized key. Parsed values are discarded; Runtime.load -> Supervisor.spawn -> worker init passes only the config path, and compiler/config-inputs.ts:96-115 re-reads original bytes via ts.readConfigFile. No observable config corruption demonstrated. Internal cleanup is pre-existing P3/I6 named once; claimed product harm has no demonstrated reach (I7). This does not claim the entire handwritten JSONC parser matches TypeScript. Operator-requested cleanup would be a separate decision.
- Original read acceptance: unreadable config surfaces as an I/O error naming path, not not-a-config (read outside try; catch only parse). Revised companion acceptance preserves the diagnostic objective while retaining WorkspaceLoadError public identity through separate read/parse handling; no native-error identity or new code introduced.
