import { LineIndex } from '../../core/position.js';
import { normalizePath } from '../../core/paths.js';
import { InvalidArgumentError, LineOutOfRangeError } from '../../core/request-errors.js';
import { buildKindNamer, type KindNamer } from '../../core/syntax-kind-names.js';
import { readerOf, sourceOf, type Handler } from '../context.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ts = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

// `more` = direct children of this node that overlap the region but are NOT shown (depth limit or
// node cap), so an omission is always visible on the node that owns it.
export type TreeNode = { kind: string; line: number; endLine: number; text?: string; more?: number; children?: TreeNode[] };

const MAX_DEPTH = 20;
const DEFAULT_DEPTH = 3;
const DEFAULT_NODE_CAP = 300;
const MAX_NODE_CAP = 5000;

const NAMERS = new WeakMap<object, KindNamer>();
function namerFor(ts: Ts): KindNamer {
  let namer = NAMERS.get(ts);
  if (!namer) {
    namer = buildKindNamer(ts.SyntaxKind);
    NAMERS.set(ts, namer);
  }
  return namer;
}

function intArg(name: string, raw: unknown, fallback: number, min: number, max: number): number {
  const v = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(v) || v < min || v > max) {
    throw new InvalidArgumentError(`${name} must be an integer in [${min}, ${max}]; got ${String(raw)}`);
  }
  return v;
}

export const STRUCTURE_HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  [
    'syntaxTree',
    (state, req) => {
      const ts = state.ts as Ts;
      const file = normalizePath(String(req.file));
      const owner = readerOf(state, file);
      const text = sourceOf(owner, file);
      const index = new LineIndex(text);
      const depth = intArg('depth', req.depth, DEFAULT_DEPTH, 0, MAX_DEPTH);
      const cap = intArg('cap', req.cap, DEFAULT_NODE_CAP, 1, MAX_NODE_CAP);

      let regionStart = 0;
      let regionEnd = text.length;
      if (req.line !== undefined) {
        const first = Number(req.line);
        const last = req.endLine === undefined ? first : Number(req.endLine);
        for (const l of [first, last]) if (!Number.isInteger(l) || l < 1 || l > index.lineCount) throw new LineOutOfRangeError(l, index.lineCount);
        if (last < first) throw new InvalidArgumentError('endLine must not be before line');
        regionStart = index.lineStart(first);
        regionEnd = index.lineEnd(last);
      } else if (req.endLine !== undefined) {
        throw new InvalidArgumentError('endLine requires line');
      }

      const sf = owner.getProgram().getSourceFile(file) as Node;
      const name = namerFor(ts);
      let count = 0;
      let truncated = false;

      // A node is in the region when its (trivia-free) span meets it. A blank or comment-only line
      // is an empty/trivia region: only nodes that genuinely span it qualify.
      const inRegion = (n: Node): boolean => !(n.end <= regionStart || n.getStart(sf) >= regionEnd);

      // The caller has already checked `inRegion` (and, except for the root, the cap).
      const emit = (n: Node, d: number): TreeNode => {
        count++;
        const start = n.getStart(sf) as number;
        const out: TreeNode = {
          kind: name(n.kind),
          line: index.positionAt(start).line,
          endLine: index.positionAt(Math.max(start, n.end - 1)).line,
        };
        if (ts.isIdentifier(n) || ts.isPrivateIdentifier(n)) out.text = n.text as string;
        const kids: TreeNode[] = [];
        let more = 0;
        // braced bodies: forEachChild stops the moment its callback returns a truthy value
        ts.forEachChild(n, (c: Node) => {
          if (!inRegion(c)) return;
          if (d >= depth) {
            more++;
          } else if (count >= cap) {
            more++;
            truncated = true;
          } else {
            kids.push(emit(c, d + 1));
          }
        });
        if (kids.length > 0) out.children = kids;
        if (more > 0) out.more = more;
        return out;
      };

      // The root is always answered (even for a region with no statements), so `nodes` is never 0.
      const tree = emit(sf, 0);
      return { tree, nodes: count, ...(truncated ? { truncated: true as const } : {}) };
    },
  ],
]);
