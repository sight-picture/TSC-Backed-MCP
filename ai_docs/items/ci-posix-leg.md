# ci-posix-leg — Make the suite POSIX-portable and add an ubuntu CI leg

**row:** `ci-posix-leg` · **pri:** `Low` · **size:** `S`

## Anchors

- `.github/workflows/ci.yml`

## Acceptance

- [ ] The 4 tests that fail on ubuntu-latest (apply-failure read-only write x2, diagnostics-summary case-insensitive dedup, resolve-typescript mkdtemp EACCES) pass on POSIX or are platform-gated with a stated reason
- [ ] `ci.yml`'s `gate` job runs on a `windows-latest` + `ubuntu-latest` matrix

## Evidence

- `.github/workflows/ci.yml:22-25` at HEAD 372b20b: "# Windows only: the suite asserts win32 semantics (case-insensitive paths, read-only file writes failing, tmpdir resolution) and 4 tests fail on ubuntu-latest. Add a POSIX leg once the suite is portable." then `runs-on: windows-latest`. PR #42 body records the first matrix run failing those 4 tests on ubuntu. — implementation-reviewer on PR #42, backlog-remediate run 20260924T034007Z
