// Lives in core so the apply orchestration can refuse read-only writes without importing
// FileWriter (the structural test forbids anything but *_apply / revert_* importing it).
export class ReadOnlyViolationError extends Error {
  constructor(what: string) {
    super(`TS_MCP_READONLY is set; refusing to write ${what}`);
    this.name = 'ReadOnlyViolationError';
  }
}

// Values that explicitly opt OUT of read-only mode. Everything else (including
// unset/empty, which is handled separately below) is read-only: fail closed so an
// unrecognized truthy spelling (`'true'`, `'TRUE'`, `'yes'`, `'on'`, garbage) can no
// longer silently leave writing enabled.
const EXPLICIT_OFF = new Set(['0', 'false', 'no', 'off']);

/**
 * The single shared predicate for every write-gating site (FileWriter, the tool
 * catalog's listTools() filter, and anything else that decides read-only-ness from
 * TS_MCP_READONLY). Unset or empty => not read-only. Any other value that is not a
 * case-insensitive match of `0`/`false`/`no`/`off` => read-only.
 */
export function isReadOnlyEnv(): boolean {
  const raw = process.env.TS_MCP_READONLY;
  if (raw === undefined || raw === '') return false;
  return !EXPLICIT_OFF.has(raw.toLowerCase());
}
