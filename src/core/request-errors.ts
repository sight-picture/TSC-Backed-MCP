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

/** The requested file does not exist on disk (checked only when no project owns the path). */
export class FileNotFoundError extends Error {
  constructor(readonly file: string) {
    super(`file not found: ${file}`);
    this.name = 'FileNotFoundError';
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

/**
 * `text` does not occur (that many times) as a code token on the line, or (`reserved`) it is a
 * reserved word, which never names a symbol. `candidates` are the addressable tokens on the line.
 */
export class SymbolNotOnLineError extends Error {
  constructor(
    readonly line: number,
    readonly text: string,
    readonly candidates: string[],
    readonly found: number,
    occurrence: number,
    readonly reserved = false,
  ) {
    super(
      reserved
        ? `"${text}" is a reserved word, not a symbol; identifiers on line ${line}: ${candidates.join(', ') || '(none)'}`
        : found > 0
          ? `only ${found} occurrence(s) of "${text}" on line ${line}, but occurrence ${occurrence} was requested`
          : `"${text}" is not a code token on line ${line}; tokens on that line: ${candidates.join(', ') || '(none)'}`,
    );
    this.name = 'SymbolNotOnLineError';
  }
}

/** `line` is not a line of the file. */
export class LineOutOfRangeError extends Error {
  constructor(
    readonly line: number,
    readonly lineCount: number,
  ) {
    super(`line ${String(line)} is outside the file (it has ${lineCount} line(s); lines are 1-based)`);
    this.name = 'LineOutOfRangeError';
  }
}

/** The compiler has nothing to say about the position (a keyword, punctuation, whitespace). */
export class NoSymbolError extends Error {
  constructor(file: string, line: number, text: string) {
    super(`no symbol at ${file}:${line} "${text}": it is a keyword or has no declaration; address an identifier`);
    this.name = 'NoSymbolError';
  }
}

/** The position is not a function, method or class, so it has no call hierarchy. */
export class NotCallableError extends Error {
  constructor(file: string, line: number, text: string) {
    super(`"${text}" at ${file}:${line} is not a function, method or class, so it has no callers or callees`);
    this.name = 'NotCallableError';
  }
}

/**
 * No diagnostic with that code starts on that line (`onLine` lists the codes that do), or none of
 * them has the requested span `text`.
 */
export class NoDiagnosticError extends Error {
  constructor(file: string, line: number, code: number, onLine: number[], text?: string) {
    super(
      text !== undefined
        ? `no diagnostic ${code} on ${file}:${line} whose span text is ${JSON.stringify(text)}`
        : `no diagnostic ${code} on ${file}:${line}` +
            (onLine.length > 0 ? `; diagnostics on that line: ${onLine.join(', ')}` : '; that line has no diagnostics'),
    );
    this.name = 'NoDiagnosticError';
  }
}
