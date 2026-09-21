# caps-hardening — Harden capList

**row:** `caps-hardening` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/core/caps.ts`
- `test/caps.test.ts`

## Acceptance

- [ ] Invalid caps throw; both paths return copies; result includes cap and omitted count

## Evidence

- Only cap=0 is exercised today. — whole-branch review 2026-09-21; the SDD ledger is gitignored, so this line is the durable record.
