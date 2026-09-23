// Named request/argument failures. Worker errors cross the IPC as (name, code, message)
// (core/error-codes.ts): a bare `Error` always resolves to 'Unknown', so every handler-local
// failure gets a class here and a code in error-codes.ts.

/** A caller-supplied value is malformed or out of range. */
export class InvalidArgumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidArgumentError';
  }
}

/** The worker was sent a request kind it does not serve. */
export class UnknownRequestKindError extends Error {
  constructor(readonly kind: string) {
    super(`unknown request kind: ${kind}`);
    this.name = 'UnknownRequestKindError';
  }
}

/** A project lists a file but no source text is available for it. */
export class SourceUnreadableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SourceUnreadableError';
  }
}

/** A tsconfig cannot be read or parsed. `message` names the path; `detail` is the compiler's own text. */
export class InvalidTsconfigError extends Error {
  constructor(
    readonly configPath: string,
    readonly detail: string,
  ) {
    super(`Invalid tsconfig ${configPath}: ${detail}`);
    this.name = 'InvalidTsconfigError';
  }
}
