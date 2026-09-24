import type { LineIndex } from './position.js';

// Pure: takes a navigation-tree-shaped value (the compiler's `getNavigationTree` output), so the
// span logic is testable without a compiler.

export type NavNode = {
  text: string;
  kind: string;
  spans: { start: number; length: number }[];
  childItems?: NavNode[];
};

export type ChainLink = { name: string; kind: string; line: number; endLine: number };

// Span ends are exclusive; a node with no spans contains nothing.
const contains = (n: NavNode, offset: number): boolean => n.spans.some((s) => s.start <= offset && offset < s.start + s.length);

/** Declarations containing `offset`, outermost first. The tree's file-level root is not part of the chain. */
export function enclosingChain(tree: NavNode, offset: number, index: LineIndex): ChainLink[] {
  const chain: ChainLink[] = [];
  let node: NavNode = tree;
  for (;;) {
    const child = (node.childItems ?? []).find((c) => contains(c, offset));
    // `contains` is false for a node without spans, so a chosen child always has a first and last span.
    const first = child?.spans[0];
    const last = child?.spans[child.spans.length - 1];
    if (!child || !first || !last) break;
    chain.push({
      name: child.text,
      kind: child.kind,
      line: index.positionAt(first.start).line,
      endLine: index.positionAt(Math.max(last.start, last.start + last.length - 1)).line,
    });
    node = child;
  }
  return chain;
}

// Leading keywords after which a declaration's name follows but which the navigation tree does NOT
// count into the declaration's span (a variable's span starts at its name). Modifiers that the span
// DOES include (`abstract`, `static`, `async`, ...) and declaration keywords (`class`, `function`) are
// deliberately absent.
const SPAN_EXCLUDED_PREFIX: ReadonlySet<string> = new Set(['export', 'declare', 'const', 'let', 'var']);

type AnchorToken = { start: number; text: string };

// `using` and `await` are contextual: `using(x)` is a call and `await f()` an expression. They are
// declaration prefixes only as `using <name>` and `await using <name>`, with nothing but whitespace
// between the words (a line break there is not allowed by the grammar either).
function isPrefix(onLine: readonly AnchorToken[], k: number, text: string): boolean {
  const t = onLine[k]!;
  if (SPAN_EXCLUDED_PREFIX.has(t.text)) return true;
  const next = onLine[k + 1];
  const adjacent = next !== undefined && text.slice(t.start + t.text.length, next.start).trim() === '';
  if (t.text === 'using') return adjacent;
  if (t.text === 'await') return adjacent && next.text === 'using' && isPrefix(onLine, k + 1, text);
  return false;
}

/**
 * The offset the chain is taken at for a whole line: its first non-whitespace column, except that
 * leading `export`/`declare`/`const`/`let`/`var`/`using`/`await using` are stepped over to the declared
 * name, so that `export const f = ...` is reported as inside `f` rather than as outside every
 * declaration. A destructuring line anchors on its first binding name (`const {a, b} = o` -> `a`,
 * whose own span the navigation tree reports); when no name follows on the line (a multi-line
 * `const {`) it anchors at the line start, since no binding's span begins there. A blank line anchors
 * at its own end. `tokens` are code identifiers (`codeIdentifiers`) of the file text up to at least
 * the line's end; tokens past it are ignored.
 */
export function lineAnchor(index: LineIndex, line: number, tokens: readonly AnchorToken[]): number {
  const text = index.lineText(line);
  const first = index.lineStart(line) + (text.length - text.trimStart().length);
  const end = index.lineEnd(line);
  const onLine = tokens.filter((t) => t.start >= first && t.start < end);
  if (onLine[0]?.start !== first) return first;
  let k = 0;
  while (k < onLine.length && isPrefix(onLine, k, index.text)) k++;
  return k === 0 ? first : (onLine[k]?.start ?? first);
}
