# post-merge-build-validation-admission — Admit post-merge rebuilds through the machine gate

**row:** `post-merge-build-validation-admission` · **pri:** `Medium` · **size:** `S` · **verified:** `18003b6ae63eb1283034584a7753eef30b2c781d`

## Anchors

- `.githooks/post-merge`
- `test/post-merge-hook.test.ts`

## Acceptance

- [ ] On the shared Windows host, the post-merge build runs inside the documented validation admission and preserves the real build exit; non-Windows behavior remains valid.
- [ ] A focused regression distinguishes the faulty old hook from the corrected behavior without weakening existing build-failure assertions.

## Evidence

- L0 / pre-existing / P1 / I5. .githooks/post-merge:10 invokes npm run build directly, so an ordinary source merge runs a local build outside mandatory machine-wide admission. Observed this session merging origin/main into rem/junction-path (3252583); build attempted without validation-gate. Source .githooks/post-merge:7-14 proves path. Subsequent session merges/ship are wrapped until fixed.
