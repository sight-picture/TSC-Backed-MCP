import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Shared scanning helpers for the structural guards. The rules are PURE functions of source
// text so each guard can be proven against synthetic violating sources (a guard that has never
// been seen to fail is not a guard).

export function walkTs(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walkTs(p, out);
    else if (p.endsWith('.ts') && !p.endsWith('.d.ts')) out.push(p.replace(/\\/g, '/'));
  }
  return out;
}

export function srcFiles(): { file: string; text: string; code: string }[] {
  return walkTs('src').map((file) => {
    const text = readFileSync(file, 'utf8');
    return { file, text, code: stripComments(text) };
  });
}

// Comments may legitimately mention forbidden names ("a failed writeFileSync ..."); the rules
// are about code. Not a full lexer — good enough for these guards, and biased toward over-stripping
// only inside comments.
export function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

// --- rule: the compiler is only ever loaded dynamically, from the workspace's own copy -------

const TS_SPECIFIER = String.raw`['"\`]typescript(?:/[^'"\`]*)?['"\`]`;
const STATIC_TS_IMPORT_PATTERNS = [
  new RegExp(String.raw`\bimport\b[^;]*?\bfrom\s+${TS_SPECIFIER}`), // import x / import type x / import * as x from
  new RegExp(String.raw`\bexport\b[^;]*?\bfrom\s+${TS_SPECIFIER}`), // export * from / export { x } from
  new RegExp(String.raw`\bimport\s+${TS_SPECIFIER}`), // bare side-effect import
  new RegExp(String.raw`\bimport\s+\w+\s*=\s*require\(\s*${TS_SPECIFIER}`), // import ts = require('typescript')
  new RegExp(String.raw`\brequire\(\s*${TS_SPECIFIER}\s*\)`), // require('typescript')
  new RegExp(String.raw`\bimport\(\s*${TS_SPECIFIER}\s*\)`), // import('typescript')
];
export function importsTypescriptStatically(code: string): boolean {
  return STATIC_TS_IMPORT_PATTERNS.some((re) => re.test(code));
}

// --- rule: no numeric SyntaxKind comparisons (kinds drift between TS versions) ---------------

export function hasNumericSyntaxKind(code: string): boolean {
  return (
    /\.kind\s*[!=]==?\s*\d/.test(code) ||
    /\d\s*[!=]==?\s*[\w.]*\.kind\b/.test(code) ||
    /\bSyntaxKind\s*\[\s*\d/.test(code) ||
    /\bcase\s+\d+\s*:\s*\/\/.*kind/i.test(code)
  );
}

// --- rule: FileWriter is the only thing that touches the disk for writing --------------------

const FILE_WRITER_SPECIFIER = String.raw`['"][^'"]*file-writer(?:\.[cm]?[jt]s)?['"]`;

// A re-export turns an allow-listed importer into a barrel: `export { FileWriter } from
// '../host/file-writer.js'` added to tools/apply-io.ts (an allowed importer) would let every
// module in src reach the writer through the `./apply-io.js` specifier, which no rule here keys
// on. importsFileWriter cannot tell that apart — it asks WHICH module, never import vs re-export
// — so the barrel shape needs its own predicate. Mirrors the `export ... from` arm of the
// typescript rule above.
const RE_EXPORT_PATTERNS = [
  new RegExp(String.raw`\bexport\b[^;]*?\bfrom\s+${FILE_WRITER_SPECIFIER}`), // export * from / export { x } from
  new RegExp(String.raw`\bexport\s+import\s+[\w$]+\s*=\s*require\(\s*${FILE_WRITER_SPECIFIER}`), // export import fw = require(...)
];
export function reExportsFileWriter(code: string): boolean {
  return RE_EXPORT_PATTERNS.some((re) => re.test(code));
}

export function importsFileWriter(code: string): boolean {
  return (
    /\bfrom\s+['"][^'"]*file-writer(?:\.[cm]?[jt]s)?['"]/.test(code) ||
    /\b(?:import|require)\(\s*['"][^'"]*file-writer/.test(code) ||
    /\bimport\s+[\w$]+\s*=\s*require\(\s*['"][^'"]*file-writer/.test(code) ||
    reExportsFileWriter(code)
  );
}

// Binding names come from source text, so a name may contain `$` — which is an anchor inside the
// alternations built below. Escape it before splicing an identifier into a pattern.
function idAlternation(ids: string[]): string {
  return ids.map((i) => i.replace(/\$/g, String.raw`\$`)).join('|');
}

const FS_SPECIFIER = /['"](?:node:)?fs(?:\/promises)?['"]/;
const FS_MODULE = String.raw`['"](?:node:)?fs(?:/promises)?['"]`;
// `open`/`openSync` are included although a read-only open is legitimate: whether the flags write
// is not decidable here, so the ONE module allowed to touch the disk (file-writer.ts, which opens
// read-only to sniff a BOM) is the documented exemption.
const WRITE_MEMBERS = [
  'writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'createWriteStream', 'unlink', 'unlinkSync',
  'rm', 'rmSync', 'rmdir', 'rmdirSync', 'rename', 'renameSync', 'mkdir', 'mkdirSync', 'copyFile', 'copyFileSync',
  'cp', 'cpSync', 'truncate', 'truncateSync', 'ftruncate', 'ftruncateSync', 'symlink', 'symlinkSync', 'link',
  'linkSync', 'chmod', 'chmodSync', 'utimes', 'utimesSync', 'writeSync', 'write', 'open', 'openSync',
];

// Every identifier the file binds to the fs module or its `promises` namespace, whatever the
// spelling: `import * as nodeFs`, `import fs`, `import { promises as p }`, `const x = require(...)`,
// `import x = require(...)`, `const x = await import(...)`. fs/fsp/promises are always assumed.
function fsBindings(code: string): string[] {
  const out = new Set(['fs', 'fsp', 'promises']);
  const add = (re: RegExp) => {
    for (const m of code.matchAll(re)) out.add(m[1]!);
  };
  add(new RegExp(String.raw`\bimport\s*\*\s*as\s+([\w$]+)\s+from\s*${FS_MODULE}`, 'g'));
  add(new RegExp(String.raw`\bimport\s+([\w$]+)\s*(?:,\s*\{[^}]*\})?\s*from\s*${FS_MODULE}`, 'g'));
  add(new RegExp(String.raw`\bimport\s*\{[^}]*\b(?:promises|default)\s+as\s+([\w$]+)[^}]*\}\s*from\s*${FS_MODULE}`, 'g'));
  add(new RegExp(String.raw`\bimport\s+([\w$]+)\s*=\s*require\(\s*${FS_MODULE}`, 'g'));
  add(new RegExp(String.raw`\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?:await\s+)?(?:require|import)\(\s*${FS_MODULE}`, 'g'));
  return [...out];
}

export function usesFsWriteApi(code: string): boolean {
  if (!(FS_SPECIFIER.test(code) || /\brequire\(\s*['"](?:node:)?fs/.test(code))) return false;
  const names = WRITE_MEMBERS.join('|');
  const ids = idAlternation(fsBindings(code));
  const test = (re: string) => new RegExp(re).test(code);
  return (
    // `fs.writeFileSync(...)` / `nodeFs.promises.writeFile(...)` through any bound name
    test(String.raw`\b(?:${ids})\s*(?:\.\s*promises\s*)?\.\s*(?:${names})\b`) ||
    // `require('node:fs').writeFileSync(...)` / `(await import('fs/promises')).writeFile(...)` used inline
    test(String.raw`\b(?:require|import)\(\s*${FS_MODULE}\s*\)\s*\)?\s*(?:\.\s*promises\s*)?\.\s*(?:${names})\b`) ||
    // a named import of a write member
    test(String.raw`\bimport\s*\{[^}]*\b(?:${names})\b[^}]*\}\s*from\s*${FS_MODULE}`) ||
    // destructuring one out of the module (`const { writeFile } = require('fs')`) or out of a bound name
    test(String.raw`\{[^}]*\b(?:${names})\b[^}]*\}\s*=\s*(?:await\s+)?(?:(?:require|import)\(\s*${FS_MODULE}\s*\)|(?:${ids})\b)`)
  );
}

// --- rule: no module shells out ---------------------------------------------------------------
// The fs rules cannot see a write performed by a spawned process (`execSync('echo x > f')`), and
// test/structural carried no child_process token at all, so shelling out was the cheapest way
// around the sole-writer invariant. Same binding-discovery shape as fsBindings/usesFsWriteApi.

const CP_SPECIFIER = /['"](?:node:)?child_process['"]/;
const CP_MODULE = String.raw`['"](?:node:)?child_process['"]`;
// `fork` is in the list even though it starts a Node child rather than a shell command: what that
// child does to the disk is not decidable here, so it is an exemption to document, not to assume.
const CP_MEMBERS = ['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync', 'fork'];

function cpBindings(code: string): string[] {
  const out = new Set(['cp', 'childProcess', 'child_process']);
  const add = (re: RegExp) => {
    for (const m of code.matchAll(re)) out.add(m[1]!);
  };
  add(new RegExp(String.raw`\bimport\s*\*\s*as\s+([\w$]+)\s+from\s*${CP_MODULE}`, 'g'));
  add(new RegExp(String.raw`\bimport\s+([\w$]+)\s*(?:,\s*\{[^}]*\})?\s*from\s*${CP_MODULE}`, 'g'));
  add(new RegExp(String.raw`\bimport\s*\{[^}]*\bdefault\s+as\s+([\w$]+)[^}]*\}\s*from\s*${CP_MODULE}`, 'g'));
  add(new RegExp(String.raw`\bimport\s+([\w$]+)\s*=\s*require\(\s*${CP_MODULE}`, 'g'));
  add(new RegExp(String.raw`\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?:await\s+)?(?:require|import)\(\s*${CP_MODULE}`, 'g'));
  return [...out];
}

export function usesChildProcessApi(code: string): boolean {
  if (!(CP_SPECIFIER.test(code) || /\brequire\(\s*['"](?:node:)?child_process/.test(code))) return false;
  const names = CP_MEMBERS.join('|');
  const ids = idAlternation(cpBindings(code));
  const test = (re: string) => new RegExp(re).test(code);
  return (
    // `cp.execSync(...)` through any bound name
    test(String.raw`\b(?:${ids})\s*\.\s*(?:${names})\b`) ||
    // `require('node:child_process').execSync(...)` used inline
    test(String.raw`\b(?:require|import)\(\s*${CP_MODULE}\s*\)\s*\)?\s*\.\s*(?:${names})\b`) ||
    // a named import of a spawn member
    test(String.raw`\bimport\s*\{[^}]*\b(?:${names})\b[^}]*\}\s*from\s*${CP_MODULE}`) ||
    // destructuring one out of the module or out of a bound name
    test(String.raw`\{[^}]*\b(?:${names})\b[^}]*\}\s*=\s*(?:await\s+)?(?:(?:require|import)\(\s*${CP_MODULE}\s*\)|(?:${ids})\b)`)
  );
}

// --- rule: an injected write target is still a write -------------------------------------------
// usesFsWriteApi short-circuits unless the module names an `fs` specifier, so a FileHandle or a
// WriteStream handed in by a caller is invisible to it. That is not a hypothetical shape here:
// injection is exactly how this repo passes disk access around (host/apply.ts and
// host/edit-store.ts receive an EditIo). Bind by TYPE NAME instead of by module specifier — src
// currently contains zero FileHandle and zero WriteStream tokens, so the rule is decidable.

//
// Coverage (what the rule does and does not see):
//  - a local alias resolves to a handle type: `type Sink = FileHandle`, a union alias whose
//    continuation lines start with `|`/`&`, `interface Sink extends WriteStream {}`, and an alias
//    of an alias (the alias pass iterates to a fixpoint).
//  - a generic annotation binds the container: `m: Map<string, FileHandle>` (commas inside `<>`
//    no longer end the annotation; a top-level comma still does).
//  - a write reached through a lookup chain on a bound name: `m.get(k)!.write(`, `m.at(0)?.write(`,
//    `m[k].write(`.
//  - NOT covered: iteration (`for (const h of m.values()) h.write(`), destructuring out of a
//    container, an alias imported from another module, or a handle returned by an unannotated
//    call. Each needs flow analysis a text scan cannot do; add a synthetic case here if one of
//    those shapes ever shows up in src.

const HANDLE_TYPE_NAMES = ['FileHandle', 'WriteStream'];
const HANDLE_WRITE_MEMBERS = ['write', 'writeFile', 'writev', 'truncate', 'createWriteStream'];

// `\b` does not bound a name that starts or ends with `$`, so use explicit identifier edges.
function typeAlternation(names: string[]): string {
  return String.raw`(?<![\w$])(?:${idAlternation(names)})(?![\w$])`;
}

// Every local type name that resolves to a write-capable handle: the built-in names plus any
// `type X = …` / `interface X extends …` whose right-hand side names one, iterated to a fixpoint
// so `type A = FileHandle; type B = A;` resolves B.
function handleTypeNames(code: string): string[] {
  const decls: { name: string; rhs: string }[] = [];
  // RHS runs to `;` or end of line, continuing across lines that start a union/intersection arm.
  for (const m of code.matchAll(/\btype\s+([\w$]+)\s*(?:<[^=]*>)?\s*=\s*((?:[^;\n]|\n\s*[|&])*)/g)) {
    decls.push({ name: m[1]!, rhs: m[2]! });
  }
  for (const m of code.matchAll(/\binterface\s+([\w$]+)\s*(?:<[^{]*>)?\s*extends\s+([^{]*)\{/g)) {
    decls.push({ name: m[1]!, rhs: m[2]! });
  }
  const names = new Set(HANDLE_TYPE_NAMES);
  for (let grew = true; grew; ) {
    grew = false;
    const re = new RegExp(typeAlternation([...names]));
    for (const d of decls) {
      if (!names.has(d.name) && re.test(d.rhs)) {
        names.add(d.name);
        grew = true;
      }
    }
  }
  return [...names];
}

// The annotation text that belongs to one binding: it ends at the first `,` or `)` outside any
// `<…>` generic brackets (the next parameter / the end of the parameter list). The caller has
// already stopped it at `;={}` and end of line.
function annotationText(tail: string): string {
  let angle = 0;
  let paren = 0;
  for (let i = 0; i < tail.length; i++) {
    const c = tail[i];
    if (c === '<') angle++;
    else if (c === '>' && angle > 0) angle--;
    else if (c === '(') paren++;
    else if (c === ')') {
      if (paren === 0 && angle === 0) return tail.slice(0, i);
      if (paren > 0) paren--;
    } else if (c === ',' && angle === 0 && paren === 0) return tail.slice(0, i);
  }
  return tail;
}

// Every identifier whose declaration or type annotation names a write-capable handle (directly,
// through a local alias, or as a generic argument): a parameter, a class property, an annotated
// variable, or an `as` assertion.
function handleBindings(code: string, types: string): string[] {
  const out = new Set<string>();
  // The annotation may be qualified and may itself contain parentheses (`import('node:fs/
  // promises').FileHandle`). The lookahead does not consume, so the next parameter on the same
  // line is still matched on its own.
  const typeRe = new RegExp(types);
  for (const m of code.matchAll(/\b([\w$]+)\s*[?!]?\s*:(?=\s*([^;={}\n]*))/g)) {
    if (typeRe.test(annotationText(m[2]!))) out.add(m[1]!);
  }
  for (const m of code.matchAll(new RegExp(String.raw`\b(?:const|let|var)\s+([\w$]+)\s*=\s*[^;\n]*\bas\s+[\w.$]*${types}`, 'g'))) {
    out.add(m[1]!);
  }
  return [...out];
}

export function usesInjectedWriteHandle(code: string): boolean {
  const ids = handleBindings(code, typeAlternation(handleTypeNames(code)));
  if (ids.length === 0) return false;
  const names = HANDLE_WRITE_MEMBERS.join('|');
  // Zero or more lookup steps (`.get(k)`, `.at(i)`, `[k]`, each optionally `?.`/`!`) between the
  // bound name and the write call.
  const step = String.raw`(?:\s*(?:\?\.|\.)\s*(?:get|at)\s*\([^()]*\)|\s*(?:\?\.)?\s*\[[^\]]*\])\s*!?`;
  return new RegExp(String.raw`(?<![\w$])(?:${idAlternation(ids)})(?:${step})*\s*(?:\?\.|\.)\s*(?:${names})\s*\(`).test(code);
}

// --- rule: every tool declares readOnly explicitly -------------------------------------------

export type ToolDecl = { file: string; name: string; readOnly: boolean };
export function discoverTools(file: string, code: string): ToolDecl[] {
  const out: ToolDecl[] = [];
  for (const m of code.matchAll(/\bname:\s*['"]([a-z0-9_]+)['"]\s*,\s*readOnly:\s*(true|false)\b/g)) {
    out.push({ file, name: m[1]!, readOnly: m[2] === 'true' });
  }
  return out;
}

// --- rule: a request-path module never throws or rejects with a bare Error ------------------------

/**
 * `throw [new] Error(...)` or `reject(new Error(...))` in comment-stripped code. A bare Error
 * reaches the client with no code ('Unknown' across the worker IPC); throw a named class that
 * core/error-codes.ts maps instead.
 */
export function throwsBareError(code: string): boolean {
  return /\bthrow\s+(?:new\s+)?Error\s*\(|\breject\s*\(\s*new\s+Error\s*\(/.test(code);
}

// The modules whose failures reach a client by name and code: every handler group, plus these.
export const NAMED_ERROR_MODULES: readonly string[] = [
  'src/compiler/edits.ts',
  'src/core/splice.ts',
  'src/tools/rename.ts',
  'src/worker/context.ts',
  'src/worker/entry.ts',
];

/** The in-scope files (forward-slash paths) that throw or reject with a bare Error. */
export function bareThrowViolations(files: readonly { file: string; code: string }[]): string[] {
  return files
    .filter((f) => f.file.startsWith('src/worker/handlers/') || NAMED_ERROR_MODULES.includes(f.file))
    .filter((f) => throwsBareError(f.code))
    .map((f) => f.file);
}

// --- rule: tool descriptors and the worker registry name the same kinds ------------------------
export function registryParityViolations(declared: readonly string[], registered: readonly string[]): string[] {
  const duplicated = new Set(declared.filter((k, i) => declared.indexOf(k) !== i));
  return [
    ...[...duplicated].map((k) => `two tools declare workerKind ${k}`),
    ...[...new Set(declared)].filter((k) => !registered.includes(k)).map((k) => `no handler for declared workerKind ${k}`),
    ...registered.filter((k) => !declared.includes(k)).map((k) => `no tool declares handler kind ${k}`),
  ];
}
