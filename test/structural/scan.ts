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

export function importsFileWriter(code: string): boolean {
  return /\bfrom\s+['"][^'"]*file-writer(?:\.js)?['"]/.test(code) || /\bimport\(\s*['"][^'"]*file-writer/.test(code);
}

const FS_SPECIFIER = /['"](?:node:)?fs(?:\/promises)?['"]/;
const WRITE_MEMBERS = [
  'writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'createWriteStream', 'unlink', 'unlinkSync',
  'rm', 'rmSync', 'rmdir', 'rmdirSync', 'rename', 'renameSync', 'mkdir', 'mkdirSync', 'copyFile', 'copyFileSync',
  'cp', 'cpSync', 'truncate', 'truncateSync', 'ftruncate', 'ftruncateSync', 'symlink', 'symlinkSync', 'link',
  'linkSync', 'chmod', 'chmodSync', 'utimes', 'utimesSync', 'writeSync', 'write',
];
export function usesFsWriteApi(code: string): boolean {
  if (!(FS_SPECIFIER.test(code) || /\brequire\(\s*['"](?:node:)?fs/.test(code))) return false;
  const names = WRITE_MEMBERS.join('|');
  // Either `fs.writeFileSync(...)` style, or a named import of one of the write members.
  return (
    new RegExp(String.raw`\b(?:fs|fsp|promises)\s*\.\s*(?:${names})\b`).test(code) ||
    new RegExp(String.raw`\bimport\s*\{[^}]*\b(?:${names})\b[^}]*\}\s*from\s*['"](?:node:)?fs`).test(code)
  );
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
