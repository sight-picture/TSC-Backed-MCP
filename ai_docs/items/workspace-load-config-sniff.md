# workspace-load-config-sniff — Report read failures and keep string contents intact in workspace_load's config check

**row:** `workspace-load-config-sniff` · **pri:** `Low` · **size:** `S`

## Anchors

- `src/host/runtime.ts`
- `test/runtime.test.ts`

## Acceptance

- [ ] An unreadable config file surfaces as an I/O error naming the path, not as "is not a TypeScript/JavaScript project config" (read outside the try; catch only the parse)
- [ ] `stripJsonc` drops trailing commas inside its string-aware scanner instead of a whole-text regex
- [ ] A directory whose config candidate exists but is not a regular file gets an accurate message (not "does not exist")

## Evidence

- `src/host/runtime.ts` at HEAD 372b20b, `resolveConfigPath`: `try { parsed = JSON.parse(stripJsonc(readFileSync(path, 'utf8'))); } catch { parsed = undefined; }` — the catch also swallows readFileSync failures (EACCES/EISDIR).
- `stripJsonc` ends `return out.replace(/,(\s*[}\]])/g, '$1');`, which runs over string literals too.
- Directory branch: `if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;` then throws "`${candidate} does not exist`" even when it exists as a directory. — implementation-reviewer on PR #48, backlog-remediate run 20260924T034007Z
