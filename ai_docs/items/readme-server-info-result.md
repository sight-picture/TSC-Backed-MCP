# readme-server-info-result — Align the README server_info summary

**row:** `readme-server-info-result` · **pri:** `Low` · **size:** `S` · **verified:** `ea7710ebd417484bc45a2e83adf376b979ba2522`

## Anchors

- `README.md`

## Acceptance

- [ ] Describe the actual `server_info` result and remove the unsupported tool count claim.
- [ ] Check the description against the result in `src/tools/server-info.ts` and a normal stdio request.

## Evidence

- Pre-existing, L0, P2, I5. A reader following the current README expects a tool count in the result and will find no such field.
- The TS range planner and its independent reviewer reproduced the wire result through the normal stdio client and verified the README claim.
