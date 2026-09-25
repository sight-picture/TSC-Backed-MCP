# smoke-suite-separate-lane — Move the real-repo smoke suite out of the default test run

**row:** `smoke-suite-separate-lane` · **pri:** `Low` · **size:** `M`

## Anchors

- `test/smoke/real-repos.test.ts`
- `vitest.config.ts`
- `package.json`

## Acceptance

- [ ] `npm test` excludes the real-repo smoke suite; a separate script (e.g. `npm run test:smoke`) runs it.
- [ ] AGENTS.md Validation names both commands.

## Evidence

- PR #102 gate attempt 1: `FAIL test/smoke/real-repos.test.ts > TradeWise > answers document_symbols and find_references on real source (read-only)` and the DotNet-Firewall-Analyzer equivalent, `Error: Test timed out in 120000ms.`, plus a cascaded assertion; passed on re-run. `vitest.config.ts` includes `test/**/*.test.ts`.
