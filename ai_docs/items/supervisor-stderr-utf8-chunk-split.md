# supervisor-stderr-utf8-chunk-split — Decode worker stderr across chunk boundaries

**row:** `supervisor-stderr-utf8-chunk-split` · **pri:** `Low` · **size:** `S` · **verified:** `fc5f8cd8e007abfa24db7e06fd1d05095f2590cd`

## Anchors

- `src/host/supervisor.ts`

## Acceptance

- [ ] A UTF-8 sequence split across two stderr chunks is decoded intact.

## Evidence

- Pre-existing, I5, P2, L3. Each chunk is decoded separately with toString, so a split sequence becomes U+FFFD; StringDecoder fixes it.
