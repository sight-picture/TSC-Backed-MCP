// Lives in core so the apply orchestration can refuse read-only writes without importing
// FileWriter (the structural test forbids anything but *_apply / revert_* importing it).
export class ReadOnlyViolationError extends Error {
  constructor(what: string) {
    super(`TS_MCP_READONLY is set; refusing to write ${what}`);
    this.name = 'ReadOnlyViolationError';
  }
}
